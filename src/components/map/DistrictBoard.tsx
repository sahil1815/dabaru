"use client";

import React, { useMemo, useState } from "react";
import { type PieceSymbol } from "chess.js";
import { StauntonPiece } from "@/components/board/StauntonPieces";
import { useDabaru } from "@/lib/leaderboardStore";

// The top eight districts hold the back rank, strongest piece first
const PIECE_BY_RANK: PieceSymbol[] = ["k", "q", "r", "r", "b", "b", "n", "n"];

/** ৬৪ ঘর, ৬৪ জেলা: the live standings drawn as a chessboard, one square per district. */
export const DistrictBoard = React.memo(function DistrictBoard({
  onOpenMap,
}: {
  onOpenMap: () => void;
}) {
  const { rankedZillas, profile, setSelectedMapZillaId } = useDabaru();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = useMemo(
    () =>
      rankedZillas.find((z) => z.id === (pickedId ?? profile.zillaId)) ?? rankedZillas[0],
    [rankedZillas, pickedId, profile.zillaId]
  );

  return (
    <div className="w-full">
      <div className="district-board" role="group" aria-label="All 64 districts, best rank first">
        {rankedZillas.map((z, i) => {
          const isHome = z.id === profile.zillaId;
          const isLight = (Math.floor(i / 8) + (i % 8)) % 2 === 0;
          const piece = PIECE_BY_RANK[i];
          return (
            <button
              key={z.id}
              type="button"
              onClick={() => setPickedId(z.id)}
              aria-pressed={picked?.id === z.id}
              aria-label={`Rank ${z.rank}, ${z.name}, rating ${z.elo}${isHome ? ", your district" : ""}`}
              className={`district-square ${isLight ? "is-light" : "is-dark"} ${isHome ? "is-home" : ""}`}
            >
              <span className="district-rank">{z.rank}</span>
              {piece && <StauntonPiece color="w" type={piece} className="district-piece" />}
              <span className="district-code">{z.code}</span>
              <span className={`district-name font-bangla ${z.bnName.length > 9 ? "is-long" : ""}`}>{z.bnName}</span>
            </button>
          );
        })}
      </div>

      {picked && (
        <div className="district-caption" aria-live="polite">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="font-bangla font-extrabold text-xl leading-normal pt-1 text-white truncate">
                {picked.bnName}
              </span>
              <span className="text-sm font-semibold text-[#A9C2B4] truncate">{picked.name}</span>
            </div>
            <p className="text-sm text-[#E3E9D8] tabular-nums">
              Rank {picked.rank}, rating {picked.elo}
              {picked.totalGames > 0 ? `, ${picked.wins} wins` : ", no games yet"}
              {picked.activePlayers > 0 ? `, ${picked.activePlayers} online` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedMapZillaId(picked.id);
              onOpenMap();
            }}
            className="btn-chess-secondary shrink-0 px-3.5 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
          >
            Show on map
          </button>
        </div>
      )}
    </div>
  );
});
