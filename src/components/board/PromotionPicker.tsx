"use client";

import React, { useEffect, useRef } from "react";
import { type Color, type PieceSymbol } from "chess.js";
import { X } from "lucide-react";
import { StauntonPiece } from "./StauntonPieces";

interface PromotionPickerProps {
  color: Color;
  /** 0..7 visual column index from left */
  colIndex: number;
  /** true if promotion happens on the top edge of the board */
  atTop: boolean;
  onSelect: (piece: Exclude<PieceSymbol, "k" | "p">) => void;
  onCancel: () => void;
}

const PROMO_PIECES: Array<Exclude<PieceSymbol, "k" | "p">> = ["q", "n", "r", "b"];

export function PromotionPicker({
  color,
  colIndex,
  atTop,
  onSelect,
  onCancel,
}: PromotionPickerProps) {
  const leftPercent = colIndex * 12.5;
  const orderedPieces = atTop ? PROMO_PIECES : [...PROMO_PIECES].reverse();
  const mountedAtRef = useRef<number>(0);
  const pressedActionRef = useRef<Exclude<PieceSymbol, "k" | "p"> | "cancel" | null>(null);

  useEffect(() => {
    mountedAtRef.current = Date.now();
    pressedActionRef.current = null;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const handleBackdropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (Date.now() - mountedAtRef.current > 120) {
      onCancel();
    }
  };

  return (
    <>
      {/* Full-screen click-outside backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/25"
        onPointerDown={handleBackdropPointerDown}
        aria-hidden="true"
      />
      {/* Promotion column anchored directly to the chessboard container */}
      <div
        role="dialog"
        aria-label="Choose promotion piece"
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          left: `${leftPercent}%`,
          width: "12.5%",
          ...(atTop ? { top: 0 } : { bottom: 0 }),
        }}
        className="absolute z-50 flex flex-col bg-white rounded-md shadow-[0_12px_32px_rgba(0,0,0,0.65)] ring-2 ring-[#81B64C] overflow-hidden"
      >
        {!atTop && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              pressedActionRef.current = "cancel";
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (
                pressedActionRef.current === "cancel" ||
                e.detail === 0 ||
                (pressedActionRef.current === null && Date.now() - mountedAtRef.current > 120)
              ) {
                pressedActionRef.current = null;
                onCancel();
              }
            }}
            aria-label="Cancel promotion"
            className="h-7 flex items-center justify-center bg-[#262421] text-[#BABABA] hover:text-white hover:bg-[#383531] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        {orderedPieces.map((piece) => (
          <button
            key={piece}
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              pressedActionRef.current = piece;
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (
                pressedActionRef.current === piece ||
                e.detail === 0 ||
                (pressedActionRef.current === null && Date.now() - mountedAtRef.current > 120)
              ) {
                pressedActionRef.current = null;
                onSelect(piece);
              }
            }}
            aria-label={`Promote to ${piece === "q" ? "Queen" : piece === "n" ? "Knight" : piece === "r" ? "Rook" : "Bishop"}`}
            className="aspect-square w-full flex items-center justify-center p-1 hover:bg-[#EEEED2] active:bg-[#BACA2B]/60 transition-colors cursor-pointer"
          >
            <StauntonPiece color={color} type={piece} className="w-full h-full drop-shadow-sm" />
          </button>
        ))}
        {atTop && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              pressedActionRef.current = "cancel";
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (
                pressedActionRef.current === "cancel" ||
                e.detail === 0 ||
                (pressedActionRef.current === null && Date.now() - mountedAtRef.current > 120)
              ) {
                pressedActionRef.current = null;
                onCancel();
              }
            }}
            aria-label="Cancel promotion"
            className="h-7 flex items-center justify-center bg-[#262421] text-[#BABABA] hover:text-white hover:bg-[#383531] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </>
  );
}
