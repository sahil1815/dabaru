"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Cpu,
  Flag,
  Loader2,
  ShieldAlert,
  UserX,
  X,
} from "lucide-react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";

export type ReportReasonId = "engine" | "stalling" | "username" | "other";

const REPORT_REASONS: Array<{
  id: ReportReasonId;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  activeCls: string;
  iconCls: string;
}> = [
  {
    id: "engine",
    title: "Engine / Cheating",
    desc: "Stockfish or bot use",
    icon: Cpu,
    activeCls: "bg-[#EF4444]/14 border-[#EF4444]/60 text-white",
    iconCls: "text-[#F87171]",
  },
  {
    id: "stalling",
    title: "Stalling / Abandon",
    desc: "Deliberately wasting clock",
    icon: Clock,
    activeCls: "bg-[#F5B731]/14 border-[#F5B731]/60 text-white",
    iconCls: "text-[#F5B731]",
  },
  {
    id: "username",
    title: "Bad Username",
    desc: "Offensive or abusive handle",
    icon: UserX,
    activeCls: "bg-[#F97316]/14 border-[#F97316]/60 text-white",
    iconCls: "text-[#FB923C]",
  },
  {
    id: "other",
    title: "Other Issue",
    desc: "Anything else unfair",
    icon: ShieldAlert,
    activeCls: "bg-[#38BDF8]/14 border-[#38BDF8]/60 text-white",
    iconCls: "text-[#7DD3FC]",
  },
];

interface ReportPlayerModalProps {
  open: boolean;
  onClose: () => void;
  playerId: string;
  reporterName: string;
  roomId?: string | null;
  matchId?: number | null;
  opponentId?: string | null;
  opponentName: string;
  opponentZillaId?: string | null;
  opponentZillaName?: string | null;
  opponentColor?: "w" | "b" | null;
  timeControl?: string | null;
  movesSan?: string[] | string | null;
  onSubmitted?: () => void;
  /** Optional preview overrides (renders pre-filled state without network call) */
  previewInitialReason?: ReportReasonId;
  previewInitialNote?: string;
}

export function ReportPlayerModal({
  open,
  onClose,
  playerId,
  reporterName,
  roomId = null,
  matchId = null,
  opponentId = null,
  opponentName,
  opponentZillaId = null,
  opponentZillaName = null,
  opponentColor = null,
  timeControl = null,
  movesSan = null,
  onSubmitted,
  previewInitialReason = "engine",
  previewInitialNote = "",
}: ReportPlayerModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [reason, setReason] = useState<ReportReasonId>(previewInitialReason);
  const [note, setNote] = useState(previewInitialNote);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [alreadyReported, setAlreadyReported] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason(previewInitialReason);
      setNote(previewInitialNote);
      setSubmitting(false);
      setSubmitted(false);
      setAlreadyReported(false);
      setError(null);
    }
  }, [open, previewInitialReason, previewInitialNote]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      safeShowModal(dialog);
    } else {
      safeCloseDialog(dialog);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || submitted) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          reporterName,
          roomId,
          matchId,
          reportedPlayerId: opponentId,
          reportedName: opponentName,
          reportedZillaId: opponentZillaId,
          reportedColor: opponentColor,
          timeControl,
          reason,
          note: note.trim() || undefined,
          movesSan: Array.isArray(movesSan) ? movesSan.join(" ") : movesSan || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        alreadyReported?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        setError(data?.error || "Could not submit report right now. Please try again.");
        setSubmitting(false);
        return;
      }

      setAlreadyReported(Boolean(data.alreadyReported));
      setSubmitted(true);
      setSubmitting(false);
      onSubmitted?.();
    } catch {
      setError("Network error while submitting report. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby="report-player-title"
      onClose={() => {
        if (open) onClose();
      }}
      className="w-[min(450px,calc(100vw-1.25rem))] rounded-2xl bg-[#191B1F] text-white border border-white/[0.1] shadow-[0_28px_72px_rgba(0,0,0,0.85)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 pt-4.5 pb-3.5 bg-[#131518] border-b border-white/[0.08] flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#EF4444]/14 border border-[#EF4444]/35 flex items-center justify-center shrink-0 mt-0.5">
            <Flag className="w-4 h-4 text-[#F87171]" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#F87171]">
              Fair Play Report
            </div>
            <h2 id="report-player-title" className="text-lg font-bold text-white leading-tight mt-0.5">
              Report Opponent
            </h2>
            <p className="text-xs text-[#9096A2] mt-0.5 truncate">
              <span className="font-semibold text-[#E5E7EB]">{opponentName}</span>
              {opponentZillaName ? ` · ${opponentZillaName}` : ""}
              {timeControl ? ` · ${timeControl}` : ""}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close report modal"
          className="p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-[#22252B] transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {submitted ? (
        <div className="px-5 py-7 text-center flex flex-col items-center gap-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#22C55E]/15 border border-[#22C55E]/35 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-[#4ADE80]" />
          </div>
          <h3 className="text-base font-bold text-white">
            {alreadyReported ? "Already Reported" : "Report Received"}
          </h3>
          <p className="text-xs text-[#9096A2] max-w-[300px] leading-relaxed">
            {alreadyReported
              ? "You already flagged this match. Our fair-play team will review it carefully."
              : "Thanks for helping keep Dabaru fair. Our team reviews every report using Stockfish accuracy and match signals."}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-2 btn-chess-primary px-6 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 flex flex-col gap-3.5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9096A2] mb-2">
              What happened?
            </div>
            <div className="grid grid-cols-2 gap-2">
              {REPORT_REASONS.map((item) => {
                const active = reason === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setReason(item.id)}
                    className={`p-2.5 sm:p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                      active
                        ? item.activeCls
                        : "bg-[#22252B]/80 border-white/[0.08] text-[#D1D5DB] hover:border-white/[0.18] hover:bg-[#272B33]"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? item.iconCls : "text-[#9096A2]"}`} />
                      <span className="text-xs font-bold leading-tight truncate">{item.title}</span>
                    </div>
                    <span className="text-[10.5px] text-[#9096A2] leading-snug">{item.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="report-note-input"
                className="text-[11px] font-semibold uppercase tracking-wider text-[#9096A2]"
              >
                Details <span className="font-normal normal-case text-[#6B7280]">(optional)</span>
              </label>
              <span className="font-mono text-[10px] text-[#6B7280]">{note.length}/400</span>
            </div>
            <textarea
              id="report-note-input"
              rows={3}
              maxLength={400}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Played engine-level moves after switching tabs, or stalled clock..."
              className="w-full rounded-xl bg-[#131518] border border-white/[0.1] px-3 py-2.5 text-xs text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#F87171]/60 resize-none leading-relaxed"
            />
          </div>

          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#131518] border border-white/[0.06] text-[10.5px] text-[#9096A2]">
            <ShieldAlert className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" />
            <span>Moves &amp; match signals are attached automatically for fair-play review.</span>
          </div>

          {error && (
            <div className="px-3 py-2 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/35 text-[11px] font-medium text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={onClose}
              className="btn-chess-secondary px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Submitting...
                </>
              ) : (
                <>
                  <Flag className="w-3.5 h-3.5" /> Submit Fair-Play Report
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
