"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import { Crown, Flag, Clock, BookOpen } from "lucide-react";
import { StauntonPiece } from "./StauntonPieces";
import { PromotionPicker } from "./PromotionPicker";
import {
  applyPremovesToBoard,
  getPremoveTargetsFromBoard,
  type PremoveItem,
} from "./premove";
import { CLASSIFICATION_META, type MoveClassification } from "@/engine/gameReviewer";
import { BOARD_THEMES, useBoardTheme, type BoardThemeId } from "@/lib/boardThemes";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"] as const;

interface PendingPromotion {
  from: Square;
  to: Square;
  color: Color;
  colIndex: number;
  atTop: boolean;
  isPremove?: boolean;
}

interface DragSession {
  from: Square;
  color: Color;
  type: PieceSymbol;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  active: boolean;
  pointerId: number;
  piecePx: number;
}

interface ActiveDragVisual {
  from: Square;
  color: Color;
  type: PieceSymbol;
  initialX: number;
  initialY: number;
  piecePx: number;
}

export interface MoveMeta {
  from: Square;
  to: Square;
  san?: string;
  captured?: boolean;
}

export interface KingOutcomeBadges {
  white: "win" | "loss" | "draw";
  black: "win" | "loss" | "draw";
  reason: "checkmate" | "timeout" | "resign" | "draw";
}

interface ChessBoardProps {
  fen: string;
  orientation: Color;
  playerColor: Color;
  lastMove: { from: Square; to: Square } | null;
  lastMoveMeta?: MoveMeta | null;
  moveSeq?: number;
  kingBadges?: KingOutcomeBadges | null;
  reviewBadge?: { square: Square; classification: MoveClassification } | null;
  bestMoveArrow?: { from: Square; to: Square } | null;
  interactive: boolean;
  canPremove?: boolean;
  premoves?: PremoveItem[];
  onEnqueuePremove?: (move: PremoveItem) => void;
  onClearPremoves?: () => void;
  onMove: (from: Square, to: Square, promotion?: Exclude<PieceSymbol, "k" | "p">) => boolean;
  boardRef?: React.RefObject<HTMLDivElement | null>;
  themeId?: BoardThemeId;
}

const PREMOVE_LIGHT = "rgba(244, 67, 54, 0.52)";
const PREMOVE_DARK = "rgba(211, 47, 47, 0.58)";
const PREMOVE_NEXT_LIGHT = "rgba(244, 67, 54, 0.36)";
const PREMOVE_NEXT_DARK = "rgba(211, 47, 47, 0.42)";

function createSafeChess(fen: string): Chess {
  try {
    return new Chess(fen);
  } catch {
    return new Chess();
  }
}

function squareToIndices(sq: Square): { rankIdx: number; fileIdx: number } {
  const fileIdx = sq.charCodeAt(0) - 97; // a=0..h=7
  const rankIdx = 8 - parseInt(sq[1], 10); // 8=0..1=7
  return { rankIdx, fileIdx };
}

function getCastlingRookSlide(lastMoveMeta?: MoveMeta | null): { from: Square; to: Square } | null {
  if (!lastMoveMeta?.san) return null;
  const clean = lastMoveMeta.san.replace(/[+#]/g, "");
  if (clean === "O-O") {
    return lastMoveMeta.to === "g1" ? { from: "h1", to: "f1" } : { from: "h8", to: "f8" };
  }
  if (clean === "O-O-O") {
    return lastMoveMeta.to === "c1" ? { from: "a1", to: "d1" } : { from: "a8", to: "d8" };
  }
  return null;
}

function getSlideOffset(
  from: Square,
  to: Square,
  orientation: Color
): { xPct: string; yPct: string } {
  const f = squareToIndices(from);
  const t = squareToIndices(to);
  const visColDiff = orientation === "w" ? f.fileIdx - t.fileIdx : t.fileIdx - f.fileIdx;
  const visRowDiff = orientation === "w" ? f.rankIdx - t.rankIdx : t.rankIdx - f.rankIdx;
  return {
    xPct: `${visColDiff * 100}%`,
    yPct: `${visRowDiff * 100}%`,
  };
}

function squareToVisualCenter(sq: Square, orientation: Color): { x: number; y: number } {
  const { rankIdx, fileIdx } = squareToIndices(sq);
  const visCol = orientation === "w" ? fileIdx : 7 - fileIdx;
  const visRow = orientation === "w" ? rankIdx : 7 - rankIdx;
  return { x: visCol * 100 + 50, y: visRow * 100 + 50 };
}

type AnnotationColor = "orange" | "green" | "blue" | "red";

interface UserArrow {
  from: Square;
  to: Square;
  color: AnnotationColor;
}

interface ArrowDragSession {
  from: Square;
  to: Square;
  color: AnnotationColor;
  pointerId: number;
  hadPremoves: boolean;
}

const ARROW_COLORS: Record<AnnotationColor, string> = {
  orange: "#F59E0B",
  green: "#35B57C",
  blue: "#38BDF8",
  red: "#E8503A",
};

const HIGHLIGHT_COLORS: Record<AnnotationColor, string> = {
  orange: "rgba(235, 97, 80, 0.72)",
  green: "rgba(34, 197, 94, 0.56)",
  blue: "rgba(56, 189, 248, 0.58)",
  red: "rgba(239, 68, 68, 0.72)",
};

function getAnnotationColor(e: React.PointerEvent<HTMLDivElement>): AnnotationColor {
  if (e.shiftKey) return "green";
  if (e.altKey) return "blue";
  if (e.ctrlKey || e.metaKey) return "red";
  return "orange";
}

function buildArrowGeometry(
  from: Square,
  to: Square,
  orientation: Color
): { pathD: string; headPoints: string } | null {
  if (from === to) return null;
  const f = squareToIndices(from);
  const t = squareToIndices(to);
  const df = Math.abs(f.fileIdx - t.fileIdx);
  const dr = Math.abs(f.rankIdx - t.rankIdx);
  const isKnight = (df === 1 && dr === 2) || (df === 2 && dr === 1);

  const start = squareToVisualCenter(from, orientation);
  const end = squareToVisualCenter(to, orientation);

  const headLen = 34;
  const wing = 22;

  if (isKnight) {
    const adx = Math.abs(end.x - start.x);
    const ady = Math.abs(end.y - start.y);
    // Bend 90° along the longer axis first
    const corner = ady > adx ? { x: start.x, y: end.y } : { x: end.x, y: start.y };

    const sDx = corner.x - start.x;
    const sDy = corner.y - start.y;
    const sLen = Math.hypot(sDx, sDy) || 1;
    const sx = start.x + (sDx / sLen) * 18;
    const sy = start.y + (sDy / sLen) * 18;

    const eDx = end.x - corner.x;
    const eDy = end.y - corner.y;
    const eLen = Math.hypot(eDx, eDy) || 1;
    const ux = eDx / eLen;
    const uy = eDy / eLen;
    const px = -uy;
    const py = ux;

    const tipX = end.x - ux * 10;
    const tipY = end.y - uy * 10;
    const baseX = tipX - ux * headLen;
    const baseY = tipY - uy * headLen;

    const headPoints = [
      `${tipX.toFixed(1)},${tipY.toFixed(1)}`,
      `${(baseX + px * wing).toFixed(1)},${(baseY + py * wing).toFixed(1)}`,
      `${(baseX - px * wing).toFixed(1)},${(baseY - py * wing).toFixed(1)}`,
    ].join(" ");

    const endX = baseX + ux * 3;
    const endY = baseY + uy * 3;
    return {
      pathD: `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${corner.x.toFixed(1)} ${corner.y.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)}`,
      headPoints,
    };
  }

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 10) return null;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  // Start slightly off-center and end cleanly before target square center
  const x1 = start.x + ux * 18;
  const y1 = start.y + uy * 18;
  const tipX = end.x - ux * 10;
  const tipY = end.y - uy * 10;
  const baseX = tipX - ux * headLen;
  const baseY = tipY - uy * headLen;

  const headPoints = [
    `${tipX.toFixed(1)},${tipY.toFixed(1)}`,
    `${(baseX + px * wing).toFixed(1)},${(baseY + py * wing).toFixed(1)}`,
    `${(baseX - px * wing).toFixed(1)},${(baseY - py * wing).toFixed(1)}`,
  ].join(" ");

  const endX = baseX + ux * 3;
  const endY = baseY + uy * 3;
  return {
    pathD: `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)}`,
    headPoints,
  };
}

export const ChessBoard = React.memo(function ChessBoard({
  fen,
  orientation,
  playerColor,
  lastMove,
  lastMoveMeta = null,
  moveSeq = 0,
  kingBadges = null,
  reviewBadge = null,
  bestMoveArrow = null,
  interactive,
  canPremove = false,
  premoves = [],
  onEnqueuePremove,
  onClearPremoves,
  onMove,
  boardRef,
  themeId,
}: ChessBoardProps) {
  const [storedTheme] = useBoardTheme();
  const theme = BOARD_THEMES[themeId ?? storedTheme];
  const internalRef = useRef<HTMLDivElement | null>(null);
  const containerRef = boardRef ?? internalRef;
  const boardRectRef = useRef<DOMRect | null>(null);
  // Track last move completed via drag-and-drop so we don't double-animate it
  const draggedMoveKeyRef = useRef<string | null>(null);

  const chess = useMemo(() => createSafeChess(fen), [fen]);
  const board = useMemo(() => chess.board(), [chess]);
  const displayBoard = useMemo(
    () => (canPremove && premoves.length > 0 ? applyPremovesToBoard(board, premoves) : board),
    [canPremove, premoves, board]
  );

  // Preserve click-selection and mid-air drag across opponent moves (like Chess.com / Lichess)
  // as long as the same piece is still on its origin square and the board remains playable.
  const [selectedState, setSelectedState] = useState<{
    sq: Square;
    pieceType: PieceSymbol;
    pieceColor: Color;
  } | null>(null);
  const [activeDragState, setActiveDragState] = useState<ActiveDragVisual | null>(null);
  const [hoverSq, setHoverSq] = useState<Square | null>(null);
  const [promotionState, setPromotionState] = useState<{ fen: string; promo: PendingPromotion } | null>(null);

  const selectedSquare: Square | null = useMemo(() => {
    if (!selectedState || (!interactive && !canPremove)) return null;
    const { rankIdx, fileIdx } = squareToIndices(selectedState.sq);
    const p = displayBoard[rankIdx]?.[fileIdx];
    if (
      p &&
      p.color === playerColor &&
      p.color === selectedState.pieceColor &&
      p.type === selectedState.pieceType
    ) {
      return selectedState.sq;
    }
    return null;
  }, [selectedState, interactive, canPremove, displayBoard, playerColor]);

  const activeDrag: ActiveDragVisual | null = useMemo(() => {
    if (!activeDragState || (!interactive && !canPremove)) return null;
    const { rankIdx, fileIdx } = squareToIndices(activeDragState.from);
    const p = displayBoard[rankIdx]?.[fileIdx];
    if (p && p.color === playerColor && p.type === activeDragState.type) {
      return activeDragState;
    }
    return null;
  }, [activeDragState, interactive, canPremove, displayBoard, playerColor]);

  const hoverSquare = activeDrag ? hoverSq : null;
  const promotion = promotionState?.fen === fen ? promotionState.promo : null;

  const setSelectedSquare = useCallback(
    (sq: Square | null, piece?: { type: PieceSymbol; color: Color } | null) => {
      if (!sq) {
        setSelectedState(null);
        return;
      }
      if (piece) {
        setSelectedState({ sq, pieceType: piece.type, pieceColor: piece.color });
        return;
      }
      const { rankIdx, fileIdx } = squareToIndices(sq);
      const boardPiece = displayBoard[rankIdx]?.[fileIdx];
      if (boardPiece) {
        setSelectedState({ sq, pieceType: boardPiece.type, pieceColor: boardPiece.color });
      } else {
        setSelectedState(null);
      }
    },
    [displayBoard]
  );
  const setActiveDrag = useCallback(
    (visual: ActiveDragVisual | null) => setActiveDragState(visual),
    []
  );
  const setHoverSquare = useCallback(
    (sq: Square | null) => setHoverSq(sq),
    []
  );
  const setPromotion = useCallback(
    (promo: PendingPromotion | null) => setPromotionState(promo ? { fen, promo } : null),
    [fen]
  );

  const dragRef = useRef<DragSession | null>(null);
  const dragGhostRef = useRef<HTMLDivElement | null>(null);
  const hoverSquareRef = useRef<Square | null>(null);

  // Desktop right-click calculation arrows (straight + L-shaped knight) & square highlights
  const [userArrows, setUserArrows] = useState<UserArrow[]>([]);
  const [highlightedSquares, setHighlightedSquares] = useState<
    Partial<Record<Square, AnnotationColor>>
  >({});
  const [previewArrow, setPreviewArrow] = useState<UserArrow | null>(null);
  const arrowDragRef = useRef<ArrowDragSession | null>(null);

  const clearAnnotations = useCallback(() => {
    setUserArrows((prev) => (prev.length > 0 ? [] : prev));
    setHighlightedSquares((prev) => (Object.keys(prev).length > 0 ? {} : prev));
    setPreviewArrow((prev) => (prev ? null : prev));
  }, []);

  // Auto-clear user annotations when position changes
  useEffect(() => {
    arrowDragRef.current = null;
    clearAnnotations();
  }, [fen, clearAnnotations]);

  // Clear cached board rect & orphaned drags on window resize, scroll, or blur
  useEffect(() => {
    const clearRect = () => {
      boardRectRef.current = null;
    };
    const clearOnBlur = () => {
      boardRectRef.current = null;
      dragRef.current = null;
      arrowDragRef.current = null;
      hoverSquareRef.current = null;
      setActiveDragState((prev) => (prev ? null : prev));
      setHoverSq((prev) => (prev ? null : prev));
      setPreviewArrow((prev) => (prev ? null : prev));
    };
    window.addEventListener("resize", clearRect, { passive: true });
    window.addEventListener("scroll", clearRect, { passive: true });
    window.addEventListener("blur", clearOnBlur);
    return () => {
      window.removeEventListener("resize", clearRect);
      window.removeEventListener("scroll", clearRect);
      window.removeEventListener("blur", clearOnBlur);
    };
  }, []);

  // Only drop an in-progress drag if the board is locked or that piece was captured/moved
  useEffect(() => {
    if (!interactive && !canPremove) {
      dragRef.current = null;
      hoverSquareRef.current = null;
      boardRectRef.current = null;
      setActiveDragState((prev) => (prev ? null : prev));
      setHoverSq((prev) => (prev ? null : prev));
      setSelectedState((prev) => (prev ? null : prev));
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    const { rankIdx, fileIdx } = squareToIndices(d.from);
    const p = displayBoard[rankIdx]?.[fileIdx];
    if (!p || p.color !== playerColor || p.type !== d.type) {
      dragRef.current = null;
      hoverSquareRef.current = null;
      boardRectRef.current = null;
      setActiveDragState((prev) => (prev ? null : prev));
      setHoverSq((prev) => (prev ? null : prev));
    }
  }, [fen, interactive, canPremove, displayBoard, playerColor]);

  const premoveSquareState = useMemo(() => {
    const map = new Map<Square, { isFirst: boolean; stepBadge: number | null }>();
    if (!canPremove || premoves.length === 0) return map;
    premoves.forEach((pm, idx) => {
      const prevFrom = map.get(pm.from);
      map.set(pm.from, {
        isFirst: prevFrom?.isFirst || idx === 0,
        stepBadge: prevFrom?.stepBadge ?? null,
      });
      const prevTo = map.get(pm.to);
      map.set(pm.to, {
        isFirst: prevTo?.isFirst || idx === 0,
        stepBadge: idx + 1,
      });
    });
    return map;
  }, [canPremove, premoves]);

  const kingSquares = useMemo<Record<Color, Square | null>>(() => {
    const out: Record<Color, Square | null> = { w: null, b: null };
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (piece && piece.type === "k") {
          out[piece.color] = `${FILES[c]}${RANKS[r]}` as Square;
        }
      }
    }
    return out;
  }, [board]);

  const checkedKingSquare = useMemo<Square | null>(() => {
    if (!chess.inCheck()) return null;
    return kingSquares[chess.turn()];
  }, [chess, kingSquares]);

  const slideSources = useMemo(() => {
    const map = new Map<Square, { xPct: string; yPct: string }>();
    if (!lastMove || moveSeq <= 0) return map;
    const key = `${moveSeq}:${lastMove.from}-${lastMove.to}`;
    if (draggedMoveKeyRef.current === key) return map;
    map.set(lastMove.to, getSlideOffset(lastMove.from, lastMove.to, orientation));
    const rook = getCastlingRookSlide(lastMoveMeta);
    if (rook) {
      map.set(rook.to, getSlideOffset(rook.from, rook.to, orientation));
    }
    return map;
  }, [lastMove, lastMoveMeta, moveSeq, orientation]);

  const activeSourceSquare = activeDrag ? activeDrag.from : selectedSquare;

  const legalMovesForSource = useMemo<Move[]>(() => {
    if (!interactive || !activeSourceSquare) return [];
    if (chess.turn() !== playerColor) return [];
    try {
      return chess.moves({ square: activeSourceSquare, verbose: true });
    } catch {
      return [];
    }
  }, [chess, activeSourceSquare, interactive, playerColor]);

  const legalTargetMap = useMemo(() => {
    const map = new Map<Square, Move[]>();
    for (const m of legalMovesForSource) {
      const list = map.get(m.to) ?? [];
      list.push(m);
      map.set(m.to, list);
    }
    return map;
  }, [legalMovesForSource]);

  const premoveTargets = useMemo<Set<Square>>(() => {
    if (interactive || !canPremove || !activeSourceSquare) return new Set();
    return new Set(getPremoveTargetsFromBoard(displayBoard, activeSourceSquare, playerColor, fen));
  }, [interactive, canPremove, activeSourceSquare, displayBoard, playerColor, fen]);

  const displayRanks = useMemo(
    () => (orientation === "w" ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0]),
    [orientation]
  );
  const displayFiles = useMemo(
    () => (orientation === "w" ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0]),
    [orientation]
  );

  const clientToSquare = useCallback(
    (clientX: number, clientY: number): Square | null => {
      const el = containerRef.current;
      if (!el) return null;
      const rect = boardRectRef.current ?? el.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }
      const col = Math.min(7, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)));
      const row = Math.min(7, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)));
      const fIdx = displayFiles[col];
      const rIdx = displayRanks[row];
      return `${FILES[fIdx]}${RANKS[rIdx]}` as Square;
    },
    [containerRef, displayFiles, displayRanks]
  );

  const enqueuePremoveOrPickPromotion = useCallback(
    (from: Square, to: Square) => {
      const { rankIdx: fromRank, fileIdx: fromFile } = squareToIndices(from);
      const piece = displayBoard[fromRank]?.[fromFile];
      const isPawnPromo =
        piece?.type === "p" &&
        piece.color === playerColor &&
        ((playerColor === "w" && to[1] === "8") || (playerColor === "b" && to[1] === "1"));

      if (isPawnPromo) {
        const { fileIdx, rankIdx } = squareToIndices(to);
        const colIndex = orientation === "w" ? fileIdx : 7 - fileIdx;
        const atTop = orientation === "w" ? rankIdx === 0 : rankIdx === 7;
        setPromotion({
          from,
          to,
          color: playerColor,
          colIndex,
          atTop,
          isPremove: true,
        });
        setSelectedSquare(null);
        return;
      }

      onEnqueuePremove?.({ from, to });
      setSelectedSquare(null);
    },
    [displayBoard, playerColor, orientation, setPromotion, setSelectedSquare, onEnqueuePremove]
  );

  const attemptMove = useCallback(
    (from: Square, to: Square, viaDrag = false) => {
      const moves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
      if (moves.length === 0) return false;

      const isPromo = moves.some((m) => Boolean(m.promotion));
      if (isPromo) {
        draggedMoveKeyRef.current = null;
        const { fileIdx, rankIdx } = squareToIndices(to);
        const colIndex = orientation === "w" ? fileIdx : 7 - fileIdx;
        const atTop = orientation === "w" ? rankIdx === 0 : rankIdx === 7;
        setPromotion({
          from,
          to,
          color: chess.turn(),
          colIndex,
          atTop,
        });
        setSelectedSquare(null);
        return true;
      }

      draggedMoveKeyRef.current = viaDrag ? `${moveSeq + 1}:${from}-${to}` : null;
      const ok = onMove(from, to);
      if (ok) {
        setSelectedSquare(null);
      } else {
        draggedMoveKeyRef.current = null;
      }
      return ok;
    },
    [chess, onMove, orientation, moveSeq, setPromotion, setSelectedSquare]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Always measure fresh board bounds on pointerdown (mobile address-bar / layout shifts)
      const freshRect = containerRef.current?.getBoundingClientRect() ?? null;
      boardRectRef.current = freshRect;

      // Desktop right-click: draw calculation arrows or highlight squares (Option A)
      if (e.button === 2 && !promotion) {
        const sq = clientToSquare(e.clientX, e.clientY);
        if (!sq) {
          boardRectRef.current = null;
          return;
        }
        e.preventDefault();
        try {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        } catch {
          // ignore stale/synthetic pointer
        }
        arrowDragRef.current = {
          from: sq,
          to: sq,
          color: getAnnotationColor(e),
          pointerId: e.pointerId,
          hadPremoves: premoves.length > 0,
        };
        return;
      }

      if (e.button !== 0) {
        boardRectRef.current = null;
        return;
      }

      // Any left-click on the board clears drawn arrows & square highlights
      if (userArrows.length > 0 || Object.keys(highlightedSquares).length > 0) {
        clearAnnotations();
      }

      if ((!interactive && !canPremove) || promotion) {
        boardRectRef.current = null;
        return;
      }
      const sq = clientToSquare(e.clientX, e.clientY);
      if (!sq) {
        boardRectRef.current = null;
        return;
      }

      const { rankIdx, fileIdx } = squareToIndices(sq);
      const piece = board[rankIdx][fileIdx];

      if (interactive) {
        // If user clicks a legal destination for currently selected piece
        if (selectedSquare && legalTargetMap.has(sq)) {
          e.preventDefault();
          boardRectRef.current = null;
          attemptMove(selectedSquare, sq);
          return;
        }

        // Start drag or select if it's player's own piece on player's turn
        if (piece && piece.color === playerColor && chess.turn() === playerColor) {
          e.preventDefault();
          try {
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          } catch {
            // ignore stale/synthetic mobile pointer
          }
          setSelectedSquare(sq, piece);
          dragRef.current = {
            from: sq,
            color: piece.color,
            type: piece.type,
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            active: false,
            pointerId: e.pointerId,
            piecePx: (freshRect?.width ?? 400) / 8,
          };
        } else {
          boardRectRef.current = null;
          setSelectedSquare(null);
        }
        return;
      }

      // Opponent's turn: Chess.com-style Multi-Premove selection / drag / cancel
      if (selectedSquare && premoveTargets.has(sq)) {
        e.preventDefault();
        boardRectRef.current = null;
        enqueuePremoveOrPickPromotion(selectedSquare, sq);
        return;
      }

      const virtualPiece = displayBoard[rankIdx][fileIdx];
      if (virtualPiece && virtualPiece.color === playerColor) {
        e.preventDefault();
        try {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        } catch {
          // ignore stale/synthetic mobile pointer
        }
        setSelectedSquare(sq, virtualPiece);
        dragRef.current = {
          from: sq,
          color: virtualPiece.color,
          type: virtualPiece.type,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          active: false,
          pointerId: e.pointerId,
          piecePx: (freshRect?.width ?? 400) / 8,
        };
      } else {
        boardRectRef.current = null;
        setSelectedSquare(null);
        onClearPremoves?.();
      }
    },
    [
      interactive,
      canPremove,
      promotion,
      containerRef,
      clientToSquare,
      board,
      displayBoard,
      selectedSquare,
      legalTargetMap,
      premoveTargets,
      attemptMove,
      enqueuePremoveOrPickPromotion,
      onClearPremoves,
      playerColor,
      chess,
      setSelectedSquare,
      setActiveDrag,
      premoves.length,
      userArrows.length,
      highlightedSquares,
      clearAnnotations,
    ]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const a = arrowDragRef.current;
      if (a && e.pointerId === a.pointerId) {
        const sq = clientToSquare(e.clientX, e.clientY);
        if (sq && sq !== a.to) {
          a.to = sq;
          setPreviewArrow(sq !== a.from ? { from: a.from, to: sq, color: a.color } : null);
        }
        return;
      }

      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      d.lastX = e.clientX;
      d.lastY = e.clientY;

      if (!d.active) {
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return;
        d.active = true;
        setActiveDrag({
          from: d.from,
          color: d.color,
          type: d.type,
          initialX: e.clientX,
          initialY: e.clientY,
          piecePx: d.piecePx,
        });
      } else if (dragGhostRef.current) {
        dragGhostRef.current.style.transform = `translate3d(${e.clientX - d.piecePx * 0.58}px, ${e.clientY - d.piecePx * 0.66}px, 0)`;
      }

      const nextHover = clientToSquare(e.clientX, e.clientY);
      if (nextHover !== hoverSquareRef.current) {
        hoverSquareRef.current = nextHover;
        setHoverSquare(nextHover);
      }
    },
    [clientToSquare, setActiveDrag, setHoverSquare]
  );

  const finishPointer = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const a = arrowDragRef.current;
      if (a && e.pointerId === a.pointerId) {
        arrowDragRef.current = null;
        setPreviewArrow(null);
        const dropSq = clientToSquare(e.clientX, e.clientY) ?? a.to;
        boardRectRef.current = null;

        if (dropSq && dropSq !== a.from) {
          setUserArrows((prev) => {
            const idx = prev.findIndex((item) => item.from === a.from && item.to === dropSq);
            if (idx >= 0) {
              if (prev[idx].color === a.color) {
                return prev.filter((_, i) => i !== idx);
              }
              return prev.map((item, i) => (i === idx ? { ...item, color: a.color } : item));
            }
            return [...prev, { from: a.from, to: dropSq, color: a.color }];
          });
        } else if (a.hadPremoves || premoves.length > 0) {
          setSelectedSquare(null);
          onClearPremoves?.();
        } else {
          setHighlightedSquares((prev) => {
            if (prev[a.from] === a.color) {
              const next = { ...prev };
              delete next[a.from];
              return next;
            }
            return { ...prev, [a.from]: a.color };
          });
        }
        return;
      }

      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const wasActive = d.active;
      const from = d.from;
      dragRef.current = null;
      hoverSquareRef.current = null;
      setActiveDrag(null);
      setHoverSquare(null);

      if (wasActive) {
        const dropSq = clientToSquare(e.clientX, e.clientY);
        boardRectRef.current = null;
        if (dropSq && dropSq !== from) {
          if (interactive) {
            const moved = attemptMove(from, dropSq, true);
            if (!moved) {
              setSelectedSquare(null);
            }
          } else if (canPremove) {
            const validTargets = getPremoveTargetsFromBoard(displayBoard, from, playerColor, fen);
            if (validTargets.includes(dropSq)) {
              enqueuePremoveOrPickPromotion(from, dropSq);
            } else {
              onClearPremoves?.();
              setSelectedSquare(null);
            }
          }
        }
      } else {
        boardRectRef.current = null;
      }
    },
    [
      clientToSquare,
      interactive,
      canPremove,
      displayBoard,
      playerColor,
      fen,
      attemptMove,
      enqueuePremoveOrPickPromotion,
      onClearPremoves,
      setActiveDrag,
      setHoverSquare,
      setSelectedSquare,
      premoves.length,
    ]
  );

  return (
    <div className="relative w-full aspect-square select-none">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={() => {
          dragRef.current = null;
          arrowDragRef.current = null;
          hoverSquareRef.current = null;
          boardRectRef.current = null;
          setActiveDrag(null);
          setHoverSquare(null);
          setPreviewArrow(null);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
        }}
        className={`chess-board-surface relative w-full h-full grid grid-cols-8 grid-rows-8 rounded-none sm:rounded-[6px] overflow-hidden shadow-[0_14px_40px_rgba(0,0,0,0.55)] ring-1 ring-black/35 ${
          activeDrag
            ? "cursor-grabbing"
            : interactive || canPremove
              ? "cursor-pointer"
              : "cursor-default"
        }`}
        role="grid"
        aria-label="Chessboard"
      >
        {displayRanks.map((rIdx, visRow) =>
          displayFiles.map((fIdx, visCol) => {
            const sq = `${FILES[fIdx]}${RANKS[rIdx]}` as Square;
            const isLight = (rIdx + fIdx) % 2 === 0;
            const baseBg = isLight ? theme.light : theme.dark;
            const isLast = lastMove?.from === sq || lastMove?.to === sq;
            const isSelected = selectedSquare === sq;
            const pmInfo = premoveSquareState.get(sq);
            const isPremoveSq = Boolean(pmInfo);
            const highlightColor = highlightedSquares[sq];
            const isChecked = checkedKingSquare === sq;
            const isHover = Boolean(activeDrag) && hoverSquare === sq;
            const piece = board[rIdx][fIdx];
            const displayPiece = displayBoard[rIdx][fIdx];
            const isLegal = legalTargetMap.has(sq);
            const isPremoveTarget = !interactive && canPremove && premoveTargets.has(sq);
            const isCapture = isLegal && (Boolean(piece) || legalTargetMap.get(sq)?.some((m) => m.flags.includes("e")));
            const isBeingDragged = activeDrag?.from === sq;
            const isDraggablePiece = Boolean(
              !activeDrag &&
                displayPiece &&
                displayPiece.color === playerColor &&
                ((interactive && chess.turn() === playerColor) || canPremove)
            );

            const showRankCoord = visCol === 0;
            const showFileCoord = visRow === 7;
            const coordColor = isLight ? theme.dark : theme.light;
            const disableSlideForPremove =
              canPremove && premoves.length > 0 && premoveSquareState.has(sq);
            const activeSlide =
              displayPiece && !disableSlideForPremove ? slideSources.get(sq) : undefined;

            return (
              <div
                key={sq}
                data-square={sq}
                role="gridcell"
                aria-label={`${sq}${piece ? ` ${piece.color === "w" ? "white" : "black"} ${piece.type}` : ""}`}
                className={`relative w-full h-full flex items-center justify-center${activeSlide ? " z-20" : ""}${
                  isDraggablePiece ? " cursor-grab" : ""
                }`}
                style={{ backgroundColor: baseBg }}
              >
                {/* Last move / selected highlight */}
                {(isLast || isSelected) && !isPremoveSq && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: isLight ? theme.hlLight : theme.hlDark }}
                  />
                )}

                {/* Chess.com-style red premove highlight */}
                {isPremoveSq && pmInfo && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      backgroundColor: pmInfo.isFirst
                        ? isLight
                          ? PREMOVE_LIGHT
                          : PREMOVE_DARK
                        : isLight
                          ? PREMOVE_NEXT_LIGHT
                          : PREMOVE_NEXT_DARK,
                    }}
                  />
                )}

                {/* Desktop right-click square highlight */}
                {highlightColor && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    data-highlight-color={highlightColor}
                    style={{ backgroundColor: HIGHLIGHT_COLORS[highlightColor] }}
                  />
                )}

                {/* King in check radial red glow */}
                {isChecked && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        "radial-gradient(circle at center, rgba(224,40,40,0.95) 0%, rgba(224,40,40,0.72) 48%, rgba(224,40,40,0.18) 78%, transparent 100%)",
                    }}
                  />
                )}

                {/* Drag hover target ring */}
                {isHover && (
                  <div
                    className="absolute inset-0 pointer-events-none border-[4px] border-white/75"
                  />
                )}

                {/* Embedded Chess.com-style coordinates */}
                {showRankCoord && (
                  <span
                    className="pointer-events-none absolute top-[3px] left-[4px] text-[11px] sm:text-xs font-bold leading-none opacity-90"
                    style={{ color: coordColor }}
                  >
                    {RANKS[rIdx]}
                  </span>
                )}
                {showFileCoord && (
                  <span
                    className="pointer-events-none absolute bottom-[2px] right-[4px] text-[11px] sm:text-xs font-bold leading-none opacity-90"
                    style={{ color: coordColor }}
                  >
                    {FILES[fIdx]}
                  </span>
                )}

                {/* Capture impact burst ring */}
                {lastMoveMeta?.captured && lastMoveMeta.to === sq && moveSeq > 0 && (
                  <div
                    key={`cap-${moveSeq}`}
                    className="capture-ring-anim absolute inset-[8%] rounded-full border-[4px] border-white/75 pointer-events-none z-10"
                  />
                )}

                {/* Staunton SVG Piece (smooth GPU slide over all squares, zero filter thrash) */}
                {displayPiece && (
                  <div
                    key={`${displayPiece.color}-${displayPiece.type}`}
                    style={
                      activeSlide
                        ? ({
                            "--slide-x": activeSlide.xPct,
                            "--slide-y": activeSlide.yPct,
                          } as React.CSSProperties)
                        : undefined
                    }
                    className={`relative z-10 w-[86%] h-[86%] flex items-center justify-center pointer-events-none ${
                      isBeingDragged
                        ? "opacity-0"
                        : activeSlide
                          ? "piece-slide-anim"
                          : "opacity-100"
                    }`}
                  >
                    <StauntonPiece color={displayPiece.color} type={displayPiece.type} className="w-full h-full" />
                  </div>
                )}

                {/* Numbered step badge for queued multi-premoves */}
                {canPremove && premoves.length >= 2 && pmInfo?.stepBadge && (
                  <div
                    className="absolute top-[3px] right-[3px] z-30 w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-full bg-[#DC2626] text-white font-mono text-[11px] sm:text-[11px] font-extrabold leading-none flex items-center justify-center shadow ring-1 ring-[#0C2A24] pointer-events-none"
                    aria-label={`Premove step ${pmInfo.stepBadge}`}
                  >
                    {pmInfo.stepBadge}
                  </div>
                )}

                {/* Chess.com-style On-Board King Outcome Badges */}
                {kingBadges && piece && piece.type === "k" && (() => {
                  const outcome = piece.color === "w" ? kingBadges.white : kingBadges.black;
                  const isWinBadge = outcome === "win";
                  const isDrawBadge = outcome === "draw";
                  return (
                    <div
                      key={`kb-${piece.color}-${kingBadges.reason}`}
                      className={`king-badge-anim absolute ${visRow === 0 ? "top-[4%]" : "-top-[8%]"} ${visCol === 7 ? "right-[4%]" : "-right-[8%]"} z-30 w-[40%] h-[40%] min-w-[18px] min-h-[18px] rounded-full flex items-center justify-center shadow-[0_3px_10px_rgba(0,0,0,0.55)] ring-2 ring-[#123A31] pointer-events-none ${
                        isWinBadge
                          ? "bg-[#35B57C] text-white"
                          : isDrawBadge
                            ? "bg-[#6E6B66] text-white"
                            : "bg-[#E8503A] text-white"
                      }`}
                    >
                      {isWinBadge ? (
                        <Crown className="w-[62%] h-[62%] fill-white" />
                      ) : isDrawBadge ? (
                        <span className="font-black text-[11px] sm:text-[12px] leading-none">½</span>
                      ) : kingBadges.reason === "timeout" ? (
                        <Clock className="w-[60%] h-[60%]" />
                      ) : kingBadges.reason === "resign" ? (
                        <Flag className="w-[56%] h-[56%] fill-white" />
                      ) : (
                        <span className="font-black text-xs sm:text-[13px] leading-none">#</span>
                      )}
                    </div>
                  );
                })()}

                {/* On-board Review Classification Badge */}
                {reviewBadge &&
                  reviewBadge.square === sq &&
                  !(kingBadges && piece && piece.type === "k") && (() => {
                    const meta = CLASSIFICATION_META[reviewBadge.classification];
                    return (
                      <div
                        key={`rb-${sq}-${reviewBadge.classification}`}
                        title={meta.label}
                        className={`king-badge-anim absolute ${visRow === 0 ? "top-[3%]" : "-top-[7%]"} ${visCol === 7 ? "right-[3%]" : "-right-[7%]"} z-30 w-[38%] h-[38%] min-w-[18px] min-h-[18px] rounded-full flex items-center justify-center font-black text-[11px] sm:text-xs leading-none shadow-[0_3px_10px_rgba(0,0,0,0.62)] ring-2 ring-[#0C2A24] pointer-events-none`}
                        style={{
                          backgroundColor: meta.color,
                          color: meta.badgeTextColor,
                        }}
                      >
                        {reviewBadge.classification === "book" ? (
                          <BookOpen className="w-[56%] h-[56%]" />
                        ) : (
                          <span>{meta.shortSymbol}</span>
                        )}
                      </div>
                    );
                  })()}

                {/* Legal move indicator dots & hollow capture rings */}
                {isLegal && !isCapture && (
                  <div
                    className="absolute z-20 pointer-events-none rounded-full"
                    style={{
                      width: "31%",
                      height: "31%",
                      backgroundColor: "rgba(0, 0, 0, 0.14)",
                    }}
                  />
                )}
                {isLegal && isCapture && (
                  <div
                    className="absolute z-20 pointer-events-none rounded-full"
                    style={{
                      width: "90%",
                      height: "90%",
                      border: "clamp(3px, 0.7vw, 6px) solid rgba(0, 0, 0, 0.16)",
                    }}
                  />
                )}
                {/* Subtle red premove target dot */}
                {isPremoveTarget && (
                  <div
                    className="absolute z-20 pointer-events-none rounded-full"
                    style={{
                      width: "26%",
                      height: "26%",
                      backgroundColor: "rgba(220, 38, 38, 0.28)",
                    }}
                  />
                )}
              </div>
            );
          })
        )}

        {/* Unified Arrow Overlay: Stockfish Best-Move Arrow (underneath) + User Right-Click Arrows */}
        {(bestMoveArrow || userArrows.length > 0 || previewArrow) && (
          <svg
            viewBox="0 0 800 800"
            className="absolute inset-0 w-full h-full pointer-events-none z-20"
            data-arrow-layer="true"
            aria-hidden="true"
          >
            {bestMoveArrow && (() => {
              const arrow = buildArrowGeometry(bestMoveArrow.from, bestMoveArrow.to, orientation);
              if (!arrow) return null;
              return (
                <g opacity="0.86" data-arrow-kind="best-move">
                  <path
                    d={arrow.pathD}
                    fill="none"
                    stroke="#35B57C"
                    strokeWidth="16"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polygon points={arrow.headPoints} fill="#35B57C" />
                </g>
              );
            })()}

            {userArrows.map((ua) => {
              const arrow = buildArrowGeometry(ua.from, ua.to, orientation);
              if (!arrow) return null;
              const hex = ARROW_COLORS[ua.color];
              return (
                <g
                  key={`${ua.from}-${ua.to}`}
                  opacity="0.84"
                  data-arrow-kind="user"
                  data-arrow-from={ua.from}
                  data-arrow-to={ua.to}
                  data-arrow-color={ua.color}
                >
                  <path
                    d={arrow.pathD}
                    fill="none"
                    stroke={hex}
                    strokeWidth="17"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polygon points={arrow.headPoints} fill={hex} />
                </g>
              );
            })}

            {previewArrow && (() => {
              const arrow = buildArrowGeometry(previewArrow.from, previewArrow.to, orientation);
              if (!arrow) return null;
              const hex = ARROW_COLORS[previewArrow.color];
              return (
                <g opacity="0.52" data-arrow-kind="preview">
                  <path
                    d={arrow.pathD}
                    fill="none"
                    stroke={hex}
                    strokeWidth="17"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polygon points={arrow.headPoints} fill={hex} />
                </g>
              );
            })()}
          </svg>
        )}

      </div>

      {/* Inline Pawn Promotion Picker anchored outside overflow-hidden grid */}
      {promotion && (
        <PromotionPicker
          color={promotion.color}
          colIndex={promotion.colIndex}
          atTop={promotion.atTop}
          onSelect={(piece) => {
            if (promotion.isPremove) {
              onEnqueuePremove?.({ from: promotion.from, to: promotion.to, promotion: piece });
            } else {
              onMove(promotion.from, promotion.to, piece);
            }
            setPromotion(null);
          }}
          onCancel={() => setPromotion(null)}
        />
      )}

      {/* Floating GPU-accelerated drag ghost piece (updated directly via ref for zero re-renders) */}
      {activeDrag && (
        <div
          ref={dragGhostRef}
          className="fixed z-50 pointer-events-none"
          style={{
            left: 0,
            top: 0,
            width: `${activeDrag.piecePx * 1.16}px`,
            height: `${activeDrag.piecePx * 1.16}px`,
            transform: `translate3d(${(dragRef.current?.lastX ?? activeDrag.initialX) - activeDrag.piecePx * 0.58}px, ${(dragRef.current?.lastY ?? activeDrag.initialY) - activeDrag.piecePx * 0.66}px, 0)`,
            willChange: "transform",
            filter: "drop-shadow(0 12px 20px rgba(0,0,0,0.52))",
          }}
        >
          <StauntonPiece color={activeDrag.color} type={activeDrag.type} className="w-full h-full" />
        </div>
      )}
    </div>
  );
});

/**
 * Lightweight static board snapshot for the Post-Game Share Card (renders cleanly with html-to-image).
 */
export function StaticMiniBoard({
  fen,
  orientation,
  lastMove,
  themeId,
}: {
  fen: string;
  orientation: Color;
  lastMove: { from: Square; to: Square } | null;
  themeId?: BoardThemeId;
}) {
  const [storedTheme] = useBoardTheme();
  const theme = BOARD_THEMES[themeId ?? storedTheme];
  const chess = useMemo(() => createSafeChess(fen), [fen]);
  const board = useMemo(() => chess.board(), [chess]);
  const ranks = orientation === "w" ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const files = orientation === "w" ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  let checkedSq: Square | null = null;
  if (chess.inCheck()) {
    const turn = chess.turn();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p && p.type === "k" && p.color === turn) {
          checkedSq = `${FILES[c]}${RANKS[r]}` as Square;
        }
      }
    }
  }

  return (
    <div className="w-full h-full grid grid-cols-8 grid-rows-8 overflow-hidden rounded-[6px] border border-white/10">
      {ranks.map((rIdx) =>
        files.map((fIdx) => {
          const sq = `${FILES[fIdx]}${RANKS[rIdx]}` as Square;
          const isLight = (rIdx + fIdx) % 2 === 0;
          const isLast = lastMove?.from === sq || lastMove?.to === sq;
          const isCheck = checkedSq === sq;
          const piece = board[rIdx][fIdx];
          return (
            <div
              key={sq}
              className="relative flex items-center justify-center"
              style={{ backgroundColor: isLight ? theme.light : theme.dark }}
            >
              {isLast && (
                <div
                  className="absolute inset-0"
                  style={{ backgroundColor: isLight ? theme.hlLight : theme.hlDark }}
                />
              )}
              {isCheck && (
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      "radial-gradient(circle at center, rgba(224,40,40,0.92) 0%, rgba(224,40,40,0.3) 72%, transparent 100%)",
                  }}
                />
              )}
              {piece && (
                <div className="relative z-10 w-[92%] h-[92%]">
                  <StauntonPiece color={piece.color} type={piece.type} className="w-full h-full" />
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
