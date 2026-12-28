"use client";

import React, { useEffect, useRef, useState } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import { type Color, type Square } from "chess.js";
import { Download, Check, X, Trophy, Shield, Swords } from "lucide-react";
import { toPng } from "html-to-image";
import { StaticMiniBoard } from "@/components/board/ChessBoard";
import { MiniBangladeshMap } from "@/components/map/BangladeshMap";
import { type MatchImpact, type RankedZilla, type TimeControlId } from "@/lib/leaderboardStore";

interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  finalFen: string;
  playerColor: Color;
  lastMove: { from: Square; to: Square } | null;
  playerName: string;
  playerZilla: RankedZilla;
  opponentName: string;
  opponentZillaName: string;
  timeControl: TimeControlId;
  reasonLabel: string;
  impact: MatchImpact;
}

function dataUrlToFile(dataUrl: string, filename: string): File | null {
  try {
    const [header, base64] = dataUrl.split(",");
    if (!header || !base64) return null;
    const mimeMatch = header.match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : "image/png";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mime });
  } catch {
    return null;
  }
}

export function ShareCardModal({
  open,
  onClose,
  finalFen,
  playerColor,
  lastMove,
  playerName,
  playerZilla,
  opponentName,
  opponentZillaName,
  timeControl,
  reasonLabel,
  impact,
}: ShareCardModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [format, setFormat] = useState<"square" | "story">("square");
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportedDataUrl, setExportedDataUrl] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      safeShowModal(dialog);
    } else {
      setExportedDataUrl(null);
      safeCloseDialog(dialog);
    }
  }, [open]);

  useEffect(() => {
    setExportedDataUrl(null);
  }, [format]);

  const isWin = impact.outcome === "win";
  const isDraw = impact.outcome === "draw";
  const verdict = isWin ? "VICTORY" : isDraw ? "HARD-FOUGHT DRAW" : "DEFEAT";
  const zillaDeltaText = `${impact.zillaDelta >= 0 ? "+" : ""}${impact.zillaDelta} ELO`;

  const handleDownload = async () => {
    const node = cardRef.current;
    if (!node) return;
    setDownloading(true);
    setErrorMsg(null);
    setDownloaded(false);
    try {
      const dataUrl = await toPng(node, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: "#111215",
      });
      setExportedDataUrl(dataUrl);
      const filename = `dabaru-${playerZilla.id}-${format}-${Date.now()}.png`;
      const file = dataUrlToFile(dataUrl, filename);
      if (
        file &&
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({
            files: [file],
            title: "Dabaru Chess Victory Card",
          });
          setDownloaded(true);
          window.setTimeout(() => setDownloaded(false), 2600);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            return;
          }
          // fall through to <a download>
        }
      }
      const link = document.createElement("a");
      link.download = filename;
      link.href = dataUrl;
      link.click();
      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 2600);
    } catch {
      setErrorMsg("Could not export image in this browser. Try taking a screenshot!");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="share-card-title"
      onCancel={onClose}
      onClose={() => {
        if (open) onClose();
      }}
      className="w-[min(560px,calc(100vw-1rem))] rounded-2xl bg-[#191B1F] text-white border border-white/[0.08] shadow-[0_24px_64px_rgba(0,0,0,0.75)] overflow-hidden"
    >
      <div className="flex flex-col max-h-[calc(100dvh-2rem)]">
        {/* Top bar */}
        <div className="px-4 py-3 border-b border-white/[0.08] bg-[#131518] flex items-center justify-between gap-2">
          <div>
            <h2 id="share-card-title" className="text-base font-bold text-white">
              Share Your Zilla Victory Card
            </h2>
            <p className="text-[11px] text-[#9096A2]">Ready for Facebook Feed &amp; Messenger Story</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share card modal"
            className="p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-[#22252B] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Format switcher */}
        <div className="px-4 pt-3 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setFormat("square")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              format === "square"
                ? "bg-[#22C55E]/15 border-[#22C55E] text-white"
                : "bg-[#22252B] border-white/[0.08] text-[#9096A2] hover:text-white"
            }`}
          >
            1:1 Facebook Post
          </button>
          <button
            type="button"
            onClick={() => setFormat("story")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              format === "story"
                ? "bg-[#22C55E]/15 border-[#22C55E] text-white"
                : "bg-[#22252B] border-white/[0.08] text-[#9096A2] hover:text-white"
            }`}
          >
            9:16 Story
          </button>
        </div>

        {/* Preview Stage */}
        <div className="p-4 overflow-y-auto dabaru-scroll flex justify-center">
          <div
            ref={cardRef}
            className={`relative overflow-hidden rounded-xl border border-white/[0.1] text-white flex flex-col justify-between ${
              format === "square"
                ? "w-[360px] h-[360px] sm:w-[400px] sm:h-[400px] p-4"
                : "w-[270px] h-[480px] sm:w-[292px] sm:h-[520px] p-4"
            }`}
            style={{
              background:
                "radial-gradient(circle at top right, rgba(34,197,94,0.22) 0%, #191B1F 50%, #111215 100%)",
            }}
          >
            {/* Brand header */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#22C55E] text-[#062010] flex items-center justify-center">
                  <Swords className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-display font-extrabold text-sm leading-none tracking-wide">
                    DABARU <span className="font-bangla text-[#F5B731] font-bold">দাবারু</span>
                  </div>
                  <div className="font-bangla text-[9px] text-[#9096A2] leading-tight mt-0.5">
                    ৬৪ ঘর, ৬৪ জেলা
                  </div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#22252B] border border-white/[0.1] font-mono text-[10px] font-bold text-[#F5B731]">
                {timeControl}
              </span>
            </div>

            {/* Verdict + ELO banner */}
            <div className="text-center my-1">
              <div
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold tracking-widest uppercase mb-1 ${
                  isWin
                    ? "bg-[#22C55E] text-[#062010]"
                    : isDraw
                      ? "bg-[#F5B731] text-[#111215]"
                      : "bg-[#EF4444] text-white"
                }`}
              >
                <Trophy className="w-3 h-3" /> {verdict} · {reasonLabel}
              </div>
              <div className="font-display text-lg sm:text-xl font-black tracking-tight leading-tight">
                <span className={impact.zillaDelta >= 0 ? "text-[#4ADE80]" : "text-[#FCA5A5]"}>
                  {zillaDeltaText}
                </span>{" "}
                for <span className="text-[#F5B731]">{playerZilla.name}</span>
              </div>
              <div className="text-[11px] text-[#D1D5DB] mt-0.5">
                {playerName} vs {opponentName} ({opponentZillaName})
              </div>
            </div>

            {/* Middle visual: Final Board + Gold-Highlighted Bangladesh Map */}
            {format === "square" ? (
              <div className="grid grid-cols-[1.15fr_0.85fr] gap-3 items-center my-1">
                <div className="aspect-square w-full shadow-lg">
                  <StaticMiniBoard fen={finalFen} orientation={playerColor} lastMove={lastMove} />
                </div>
                <div className="flex flex-col items-center justify-center bg-[#111215]/80 rounded-lg border border-white/[0.08] p-2 h-full">
                  <MiniBangladeshMap highlightZillaId={playerZilla.id} className="w-full max-h-[145px]" />
                  <div className="mt-1 text-center">
                    <div className="text-[10px] font-bold text-[#F5B731]">
                      Rank #{impact.newRank}
                      {impact.rankDelta > 0 && (
                        <span className="text-[#4ADE80] ml-1">▲{impact.rankDelta}</span>
                      )}
                    </div>
                    <div className="font-mono text-[10px] text-[#9096A2]">
                      {impact.newZillaElo} Zilla ELO
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2.5 my-1">
                <div className="w-[186px] h-[186px] shadow-xl">
                  <StaticMiniBoard fen={finalFen} orientation={playerColor} lastMove={lastMove} />
                </div>
                <div className="flex items-center justify-center gap-3 w-full bg-[#111215]/80 rounded-lg border border-white/[0.08] px-3 py-2">
                  <MiniBangladeshMap highlightZillaId={playerZilla.id} className="w-16 h-20 shrink-0" />
                  <div className="text-left">
                    <div className="text-[10px] uppercase tracking-wider text-[#9096A2]">
                      64-Zilla Standing
                    </div>
                    <div className="text-base font-black text-[#F5B731] leading-tight">
                      #{impact.newRank} {playerZilla.name}
                    </div>
                    <div className="font-bangla text-xs text-[#D1D5DB]">{playerZilla.bnName}</div>
                    <div className="font-mono text-[11px] font-bold text-[#4ADE80]">
                      {impact.newZillaElo} ELO{" "}
                      {impact.rankDelta > 0 ? `(▲${impact.rankDelta})` : ""}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Footer CTA */}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
              <div className="flex items-center gap-1 text-[10px] font-bold text-[#E5E7EB]">
                <Shield className="w-3.5 h-3.5 text-[#22C55E]" />
                Defend Your Zilla on Dabaru
              </div>
              <div className="font-bangla text-[10px] font-bold text-[#F5B731]">
                তোমার জেলার মান বাঁচাও!
              </div>
            </div>
          </div>
        </div>

        {exportedDataUrl && (
          <div className="px-4 pb-2 flex flex-col items-center gap-1.5">
            <p className="text-[11px] font-semibold text-[#F5B731]">
              Long-press image to save
            </p>
            <img
              src={exportedDataUrl}
              alt="Dabaru Share Card"
              className="max-h-40 rounded-lg border border-white/[0.12]"
            />
          </div>
        )}

        {errorMsg && (
          <p className="px-4 pb-2 text-center text-xs text-[#FCA5A5]">{errorMsg}</p>
        )}

        {/* Download CTA */}
        <div className="p-4 bg-[#131518] border-t border-white/[0.08] flex items-center gap-2">
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownload}
            className="btn-chess-primary flex-1 py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            {downloaded ? (
              <>
                <Check className="w-4 h-4" /> Saved PNG!
              </>
            ) : (
              <>
                <Download className="w-4 h-4" /> {downloading ? "Rendering..." : "Download Share Card"}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-chess-secondary px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
