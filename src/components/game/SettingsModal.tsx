"use client";

import React, { useEffect, useRef } from "react";
import {
  CheckCircle2,
  MapPin,
  MessageSquareHeart,
  Settings,
  Users,
  Volume1,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { BOARD_THEMES, BOARD_THEME_IDS, useBoardTheme } from "@/lib/boardThemes";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import { soundEngine, useSoundSettings } from "@/lib/soundEngine";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  premovesEnabled: boolean;
  onTogglePremoves: (enabled: boolean) => void;
  humansOnly: boolean;
  onToggleHumansOnly: (enabled: boolean) => void;
  onOpenProfile?: () => void;
  onOpenFeedback?: () => void;
}

export function SettingsModal({
  open,
  onClose,
  premovesEnabled,
  onTogglePremoves,
  humansOnly,
  onToggleHumansOnly,
  onOpenProfile,
  onOpenFeedback,
}: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [boardTheme, setBoardTheme] = useBoardTheme();
  const {
    theme: soundTheme,
    muted: soundMuted,
    setTheme: setSoundTheme,
    setMuted: setSoundMuted,
  } = useSoundSettings();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      safeShowModal(dialog);
    } else {
      safeCloseDialog(dialog);
    }
  }, [open]);

  // Safari fallback for <dialog closedby="any"> light-dismiss
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof HTMLDialogElement === "undefined" || "closedBy" in HTMLDialogElement.prototype) {
      return;
    }

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        safeCloseDialog(dialog);
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby="settings-modal-title"
      onClose={() => {
        if (open) onClose();
      }}
      className="w-[min(440px,calc(100vw-1.25rem))] rounded-2xl bg-[#123A31] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 bg-[#092019] border-b border-white/[0.08] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#35B57C]/15 border border-[#35B57C]/35 flex items-center justify-center shrink-0">
            <Settings className="w-4 h-4 text-[#7BE0AE]" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#7BE0AE]">
              Preferences
            </div>
            <h1 id="settings-modal-title" className="text-lg font-bold text-white leading-tight">
              Game Settings
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close game settings"
          className="p-1.5 rounded-lg text-[#A9C2B4] hover:text-white hover:bg-[#1B4A3F] transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4.5 h-4.5" />
        </button>
      </div>

      {/* Scrollable Body — changes apply immediately */}
      <div className="p-4 sm:p-5 space-y-4 max-h-[72dvh] overflow-y-auto dabaru-scroll">
        {/* 1. Sound & Volume */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#A9C2B4]">
              Sound &amp; Volume
            </h2>
            <span className="text-[11px] font-medium text-[#7BE0AE]">
              {soundMuted ? "Muted" : soundTheme === "wood" ? "Real Wood" : "Soft Wood"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: "wood", label: "Real Wood", Icon: Volume2 },
                { id: "soft", label: "Soft Wood", Icon: Volume1 },
                { id: "muted", label: "Muted", Icon: VolumeX },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = id === "muted" ? soundMuted : !soundMuted && soundTheme === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (id === "muted") {
                      setSoundMuted(true);
                    } else {
                      setSoundTheme(id);
                      setSoundMuted(false);
                      soundEngine.unlock();
                      soundEngine.play("move");
                    }
                  }}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? "bg-[#35B57C]/14 border-[#35B57C] text-white"
                      : "bg-[#1B4A3F] border-white/[0.08] text-[#E3E9D8] hover:border-white/[0.18] hover:text-white"
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? "text-[#7BE0AE]" : id === "muted" ? "text-[#E8503A]/85" : "text-[#A9C2B4]"
                    }`}
                  />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Board Theme */}
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#A9C2B4]">
            Board Theme
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {BOARD_THEME_IDS.map((id) => {
              const t = BOARD_THEMES[id];
              const active = boardTheme === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBoardTheme(id)}
                  className={`relative flex items-center gap-2 px-2.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? "bg-[#35B57C]/14 border-[#35B57C] text-white"
                      : "bg-[#1B4A3F] border-white/[0.08] text-[#E3E9D8] hover:border-white/[0.18] hover:text-white"
                  }`}
                >
                  <span
                    className="relative w-7 h-7 rounded-md overflow-hidden grid grid-cols-2 grid-rows-2 border border-black/40 shrink-0 shadow-sm"
                    aria-hidden="true"
                  >
                    <span style={{ backgroundColor: t.light }} />
                    <span style={{ backgroundColor: t.dark }} />
                    <span style={{ backgroundColor: t.dark }} />
                    <span style={{ backgroundColor: t.light }} />
                  </span>
                  <span className="text-xs font-semibold leading-tight flex-1 whitespace-nowrap">
                    {t.name}
                  </span>
                  {active && (
                    <CheckCircle2 className="hidden sm:block w-3.5 h-3.5 text-[#7BE0AE] shrink-0" />
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="sm:hidden absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#35B57C] text-[#06251C] flex items-center justify-center shadow ring-2 ring-[#123A31]"
                    >
                      <CheckCircle2 className="w-3 h-3 stroke-[2.6]" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Gameplay */}
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#A9C2B4]">
            Gameplay
          </h2>
          <div className="rounded-xl bg-[#1B4A3F] border border-white/[0.08] divide-y divide-white/[0.08]">
            <div className="flex items-center justify-between gap-3 px-3.5 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                    premovesEnabled
                      ? "bg-[#35B57C]/14 border-[#35B57C]/35 text-[#7BE0AE]"
                      : "bg-white/[0.04] border-white/[0.1] text-[#8DAA9B]"
                  }`}
                >
                  <Zap className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white leading-tight">Premoves</div>
                  <div className="text-xs text-[#A9C2B4] leading-snug truncate">
                    Queue moves during opponent&apos;s turn
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={premovesEnabled}
                aria-label="Toggle premoves"
                onClick={() => onTogglePremoves(!premovesEnabled)}
                className={`relative w-12 h-6.5 rounded-full border transition-colors cursor-pointer shrink-0 ${
                  premovesEnabled
                    ? "bg-[#35B57C] border-[#7BE0AE]/60"
                    : "bg-[#092019] border-white/[0.16]"
                }`}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-150 ${
                    premovesEnabled ? "left-[24px]" : "left-0.5"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 px-3.5 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                    humansOnly
                      ? "bg-[#35B57C]/14 border-[#35B57C]/35 text-[#7BE0AE]"
                      : "bg-white/[0.04] border-white/[0.1] text-[#8DAA9B]"
                  }`}
                >
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white leading-tight">Wait for Human</div>
                  <div className="text-xs text-[#A9C2B4] leading-snug truncate">
                    {humansOnly ? "No auto-AI — wait for a real rival" : "Auto-AI if queue is empty"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={humansOnly}
                aria-label="Toggle wait for human matchmaking"
                onClick={() => onToggleHumansOnly(!humansOnly)}
                className={`relative w-12 h-6.5 rounded-full border transition-colors cursor-pointer shrink-0 ${
                  humansOnly
                    ? "bg-[#35B57C] border-[#7BE0AE]/60"
                    : "bg-[#092019] border-white/[0.16]"
                }`}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-150 ${
                    humansOnly ? "left-[24px]" : "left-0.5"
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* 4. Quick Links */}
        {(onOpenProfile || onOpenFeedback) && (
          <div
            className={`grid gap-2 pt-0.5 ${
              onOpenProfile && onOpenFeedback ? "grid-cols-2" : "grid-cols-1"
            }`}
          >
            {onOpenProfile && (
              <button
                type="button"
                onClick={onOpenProfile}
                className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#092019] hover:bg-[#0D2B22] border border-white/[0.1] text-xs font-semibold text-[#E3E9D8] hover:text-white transition-colors cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-[#F9B233] shrink-0" />
                <span>Profile &amp; Zilla</span>
              </button>
            )}
            {onOpenFeedback && (
              <button
                type="button"
                onClick={onOpenFeedback}
                className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#092019] hover:bg-[#0D2B22] border border-[#35B57C]/35 text-xs font-semibold text-[#7BE0AE] hover:text-white transition-colors cursor-pointer"
              >
                <MessageSquareHeart className="w-3.5 h-3.5 shrink-0" />
                <span>Send Feedback</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-5 py-3.5 bg-[#092019] border-t border-white/[0.08]">
        <button
          type="button"
          onClick={onClose}
          className="btn-chess-primary w-full py-2.5 rounded-xl font-bold text-sm cursor-pointer"
        >
          Done
        </button>
      </div>
    </dialog>
  );
}
