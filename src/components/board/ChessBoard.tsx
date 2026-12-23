"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import { StauntonPiece } from "./StauntonPieces";
import { PromotionPicker } from "./PromotionPicker";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"] as const;

interface PendingPromotion {
  from: Square;
  to: Square;
  color: Color;
  colIndex: number;
  atTop: boolean;
}

interface DragState {
  from: Square;
  color: Color;
  type: PieceSymbol;
  clientX: number;
  clientY: number;
  startX: number;
  startY: number;
  active: boolean;
  pointerId: number;
}

interface ChessBoardProps {
  fen: string;
  orientation: Color;
  playerColor: Color;
  lastMove: { from: Square; to: Square } | null;
  interactive: boolean;
  onMove: (from: Square, to: Square, promotion?: Exclude<PieceSymbol, "k" | "p">) => boolean;
  boardRef?: React.RefObject<HTMLDivElement | null>;
}

const LIGHT_SQ = "#EEEED2";
const DARK_SQ = "#769656";
const HL_LIGHT = "rgba(246, 246, 105, 0.72)";
const HL_DARK = "rgba(186, 202, 43, 0.78)";

function squareToIndices(sq: Square): { rankIdx: number; fileIdx: number } {
  const fileIdx = sq.charCodeAt(0) - 97; // a=0..h=7
  const rankIdx = 8 - parseInt(sq[1], 10); // 8=0..1=7
  return { rankIdx, fileIdx };
}

export function ChessBoard({
  fen,
  orientation,
  playerColor,
  lastMove,
  interactive,
  onMove,
  boardRef,
}: ChessBoardProps) {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const containerRef = boardRef ?? internalRef;

  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [hoverSquare, setHoverSquare] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<PendingPromotion | null>(null);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const board = useMemo(() => chess.board(), [chess]);

  const checkedKingSquare = useMemo<Square | null>(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (piece && piece.type === "k" && piece.color === turn) {
          return `${FILES[c]}${RANKS[r]}` as Square;
        }
      }
    }
    return null;
  }, [chess, board]);

  const activeSourceSquare = dragState?.active ? dragState.from : selectedSquare;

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
      const rect = el.getBoundingClientRect();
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

  const attemptMove = useCallback(
    (from: Square, to: Square) => {
      const moves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
      if (moves.length === 0) return false;

      const isPromo = moves.some((m) => Boolean(m.promotion));
      if (isPromo) {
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

      const ok = onMove(from, to);
      if (ok) {
        setSelectedSquare(null);
      }
      return ok;
    },
    [chess, onMove, orientation]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!interactive || e.button !== 0 || promotion) return;
      const sq = clientToSquare(e.clientX, e.clientY);
      if (!sq) return;

      const { rankIdx, fileIdx } = squareToIndices(sq);
      const piece = board[rankIdx][fileIdx];

      // If user clicks a legal destination for currently selected piece
      if (selectedSquare && legalTargetMap.has(sq)) {
        attemptMove(selectedSquare, sq);
        return;
      }

      // Start drag or select if it's player's own piece on player's turn
      if (piece && piece.color === playerColor && chess.turn() === playerColor) {
        e.preventDefault();
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        setSelectedSquare(sq);
        setDragState({
          from: sq,
          color: piece.color,
          type: piece.type,
          clientX: e.clientX,
          clientY: e.clientY,
          startX: e.clientX,
          startY: e.clientY,
          active: false,
          pointerId: e.pointerId,
        });
      } else {
        setSelectedSquare(null);
      }
    },
    [interactive, promotion, clientToSquare, board, selectedSquare, legalTargetMap, attemptMove, playerColor, chess]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      const moved = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      const isNowActive = dragState.active || moved >= 4;
      setDragState((prev) =>
        prev ? { ...prev, clientX: e.clientX, clientY: e.clientY, active: isNowActive } : null
      );
      if (isNowActive) {
        setHoverSquare(clientToSquare(e.clientX, e.clientY));
      }
    },
    [dragState, clientToSquare]
  );

  const finishPointer = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      const wasActive = dragState.active;
      const from = dragState.from;
      setDragState(null);
      setHoverSquare(null);

      if (wasActive) {
        const dropSq = clientToSquare(e.clientX, e.clientY);
        if (dropSq && dropSq !== from) {
          const moved = attemptMove(from, dropSq);
          if (!moved) {
            setSelectedSquare(null);
          }
        }
      }
    },
    [dragState, clientToSquare, attemptMove]
  );

  const boardWidth = containerRef.current?.getBoundingClientRect().width ?? 400;
  const piecePx = boardWidth / 8;

  return (
    <div className="relative w-full aspect-square select-none">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={() => {
          setDragState(null);
          setHoverSquare(null);
        }}
        className="chess-board-surface relative w-full h-full grid grid-cols-8 grid-rows-8 rounded-none sm:rounded-[6px] overflow-hidden shadow-[0_14px_40px_rgba(0,0,0,0.55)] ring-1 ring-black/35 cursor-pointer"
        role="grid"
        aria-label="Chessboard"
      >
        {displayRanks.map((rIdx, visRow) =>
          displayFiles.map((fIdx, visCol) => {
            const sq = `${FILES[fIdx]}${RANKS[rIdx]}` as Square;
            const isLight = (rIdx + fIdx) % 2 === 0;
            const baseBg = isLight ? LIGHT_SQ : DARK_SQ;
            const isLast = lastMove?.from === sq || lastMove?.to === sq;
            const isSelected = selectedSquare === sq;
            const isChecked = checkedKingSquare === sq;
            const isHover = dragState?.active && hoverSquare === sq;
            const piece = board[rIdx][fIdx];
            const isLegal = legalTargetMap.has(sq);
            const isCapture = isLegal && (Boolean(piece) || legalTargetMap.get(sq)?.some((m) => m.flags.includes("e")));
            const isBeingDragged = dragState?.active && dragState.from === sq;

            const showRankCoord = visCol === 0;
            const showFileCoord = visRow === 7;
            const coordColor = isLight ? DARK_SQ : LIGHT_SQ;

            return (
              <div
                key={sq}
                data-square={sq}
                role="gridcell"
                aria-label={`${sq}${piece ? ` ${piece.color === "w" ? "white" : "black"} ${piece.type}` : ""}`}
                className="relative w-full h-full flex items-center justify-center"
                style={{ backgroundColor: baseBg }}
              >
                {/* Last move / selected highlight */}
                {(isLast || isSelected) && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: isLight ? HL_LIGHT : HL_DARK }}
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
                    className="pointer-events-none absolute top-[3px] left-[4px] text-[10px] sm:text-[11px] font-bold leading-none opacity-90"
                    style={{ color: coordColor }}
                  >
                    {RANKS[rIdx]}
                  </span>
                )}
                {showFileCoord && (
                  <span
                    className="pointer-events-none absolute bottom-[2px] right-[4px] text-[10px] sm:text-[11px] font-bold leading-none opacity-90"
                    style={{ color: coordColor }}
                  >
                    {FILES[fIdx]}
                  </span>
                )}

                {/* Staunton SVG Piece */}
                {piece && (
                  <div
                    className={`relative z-10 w-[86%] h-[86%] flex items-center justify-center pointer-events-none transition-transform duration-100 drop-shadow-[0_2px_2px_rgba(0,0,0,0.28)] ${
                      isBeingDragged ? "opacity-30 scale-95" : "opacity-100"
                    }`}
                  >
                    <StauntonPiece color={piece.color} type={piece.type} className="w-full h-full" />
                  </div>
                )}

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
              </div>
            );
          })
        )}

        {/* Inline Pawn Promotion Picker anchored over target square */}
        {promotion && (
          <div className="absolute inset-0 z-30">
            <PromotionPicker
              color={promotion.color}
              colIndex={promotion.colIndex}
              atTop={promotion.atTop}
              onSelect={(piece) => {
                onMove(promotion.from, promotion.to, piece);
                setPromotion(null);
              }}
              onCancel={() => setPromotion(null)}
            />
          </div>
        )}
      </div>

      {/* Floating GPU-accelerated drag ghost piece */}
      {dragState?.active && (
        <div
          className="fixed z-50 pointer-events-none"
          style={{
            left: 0,
            top: 0,
            width: `${piecePx * 1.16}px`,
            height: `${piecePx * 1.16}px`,
            transform: `translate3d(${dragState.clientX - piecePx * 0.58}px, ${dragState.clientY - piecePx * 0.66}px, 0)`,
            filter: "drop-shadow(0 8px 14px rgba(0,0,0,0.45))",
          }}
        >
          <StauntonPiece color={dragState.color} type={dragState.type} className="w-full h-full" />
        </div>
      )}
    </div>
  );
}

/**
 * Lightweight static board snapshot for the Post-Game Share Card (renders cleanly with html-to-image).
 */
export function StaticMiniBoard({
  fen,
  orientation,
  lastMove,
}: {
  fen: string;
  orientation: Color;
  lastMove: { from: Square; to: Square } | null;
}) {
  const chess = useMemo(() => new Chess(fen), [fen]);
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
              style={{ backgroundColor: isLight ? LIGHT_SQ : DARK_SQ }}
            >
              {isLast && (
                <div
                  className="absolute inset-0"
                  style={{ backgroundColor: isLight ? HL_LIGHT : HL_DARK }}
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
