"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Dices,
  Loader2,
  Lock,
  Pencil,
  Search,
  Shield,
  Swords,
  Timer,
  Users,
  Volume1,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { getDistrictById, POPULAR_DISTRICT_IDS, searchDistricts } from "@/data/districts";
import { generateDefaultHandle } from "@/data/rivals";
import { TIME_CONTROLS, TIME_CONTROL_IDS, useDabaru, type TimeControlId } from "@/lib/leaderboardStore";
import { BOARD_THEMES, BOARD_THEME_IDS, useBoardTheme } from "@/lib/boardThemes";
import { soundEngine, useSoundSettings } from "@/lib/soundEngine";

interface ZillaSelectorModalProps {
  open: boolean;
  canClose: boolean;
  onClose: () => void;
  challengeBanner?: { hostName: string; hostZillaName: string; timeControl: TimeControlId } | null;
  onOpenAuth?: () => void;
  onConfirmAndPlay?: (zillaId: string, nickname: string, tc: TimeControlId) => void;
  premovesEnabled?: boolean;
  onTogglePremoves?: (enabled: boolean) => void;
  humansOnly?: boolean;
  onToggleHumansOnly?: (enabled: boolean) => void;
}

export function ZillaSelectorModal({
  open,
  canClose,
  onClose,
  challengeBanner = null,
  onOpenAuth,
  onConfirmAndPlay,
  premovesEnabled,
  onTogglePremoves,
  humansOnly,
  onToggleHumansOnly,
}: ZillaSelectorModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [boardTheme, setBoardTheme] = useBoardTheme();
  const { theme: soundTheme, muted: soundMuted, setTheme: setSoundTheme, setMuted: setSoundMuted } =
    useSoundSettings();
  const { profile, playerId, rankedZillas, completeOnboarding } = useDabaru();

  const [selectedZillaId, setSelectedZillaId] = useState(profile.zillaId);
  const [nickname, setNickname] = useState(profile.nickname);
  const [tc, setTc] = useState<TimeControlId>(profile.preferredTimeControl);
  const [search, setSearch] = useState("");
  const [editingZilla, setEditingZilla] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [nickCheck, setNickCheck] = useState<{
    checking: boolean;
    available: boolean;
    error?: string;
    suggestion?: string;
  }>({ checking: false, available: true });

  const isOnboarded = profile.onboarded;
  const changesUsed = profile.zillaChangesUsed ?? 0;
  const canChangeZillaOnce = isOnboarded && changesUsed < 1;
  const isPermanentlyLocked = isOnboarded && changesUsed >= 1;
  const showZillaPicker = !isOnboarded || (canChangeZillaOnce && editingZilla);
  const isChangingToDifferentZilla =
    canChangeZillaOnce && editingZilla && selectedZillaId !== profile.zillaId;

  const prevOpenRef = useRef(false);
  const nickTypedRef = useRef(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setSelectedZillaId(profile.zillaId);
      // New players get a random handle; a shared default name would already be taken
      setNickname(
        profile.onboarded
          ? profile.nickname
          : generateDefaultHandle(getDistrictById(profile.zillaId).name)
      );
      nickTypedRef.current = false;
      setTc(profile.preferredTimeControl);
      setSearch("");
      setEditingZilla(false);
      setSubmitError(null);
    }
    prevOpenRef.current = open;
  }, [open, profile.onboarded, profile.zillaId, profile.nickname, profile.preferredTimeControl]);

  // Live debounced global unique-username check (guests only)
  useEffect(() => {
    if (!open || profile.isRegistered) return;
    const trimmed = nickname.trim();
    if (trimmed.length === 0) {
      setNickCheck({ checking: false, available: true });
      return;
    }
    if (trimmed.length < 3) {
      setNickCheck({ checking: false, available: false, error: "At least 3 characters." });
      return;
    }
    let cancelled = false;
    setNickCheck((prev) => ({ ...prev, checking: true }));
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/username/check?username=${encodeURIComponent(trimmed)}&playerId=${encodeURIComponent(
            playerId
          )}&zillaId=${encodeURIComponent(selectedZillaId)}`
        );
        if (cancelled) return;
        const data = (await res.json()) as {
          available?: boolean;
          error?: string;
          suggestion?: string;
        };
        // A generated name that is taken is swapped for a free one, so Start never gets stuck
        if (!data.available && data.suggestion && !nickTypedRef.current && !profile.onboarded) {
          setNickname(data.suggestion);
          return;
        }
        setNickCheck({
          checking: false,
          available: Boolean(data.available),
          error: data.error,
          suggestion: data.suggestion,
        });
      } catch {
        if (!cancelled) setNickCheck({ checking: false, available: true });
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [open, nickname, playerId, selectedZillaId, profile.isRegistered, profile.onboarded]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      safeShowModal(dialog);
    } else {
      safeCloseDialog(dialog);
    }
  }, [open]);

  const rankedById = useMemo(() => {
    const map: Record<string, { rank: number; elo: number }> = {};
    for (const z of rankedZillas) map[z.id] = { rank: z.rank, elo: z.elo };
    return map;
  }, [rankedZillas]);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const filteredDistricts = useMemo(() => searchDistricts(search), [search]);
  const effectiveZillaId = isPermanentlyLocked ? profile.zillaId : selectedZillaId;
  const currentDistrict = getDistrictById(profile.zillaId);
  const selectedDistrict = getDistrictById(effectiveZillaId);
  const currentRankInfo = rankedById[profile.zillaId];

  const selectZillaAndScroll = (id: string) => {
    const d = getDistrictById(id);
    setSelectedZillaId(id);
    if (!isOnboarded) {
      nickTypedRef.current = false;
      setNickname(generateDefaultHandle(d.name));
    }
    window.setTimeout(() => {
      const btn = gridRef.current?.querySelector(`[data-zilla-id="${id}"]`);
      btn?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 30);
  };

  const handleRandomName = async () => {
    setSubmitError(null);
    try {
      const res = await fetch("/api/username/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zillaId: selectedZillaId, playerId }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; username?: string };
        if (data.ok && data.username) {
          setNickname(data.username);
          return;
        }
      }
    } catch {
      // local fallback below
    }
    setNickname(generateDefaultHandle(selectedDistrict.name));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSaving(true);
    try {
      const chosenTc = challengeBanner ? challengeBanner.timeControl : tc;
      const targetZillaId =
        !isOnboarded || (canChangeZillaOnce && editingZilla)
          ? selectedZillaId
          : profile.zillaId;
      const result = await completeOnboarding(targetZillaId, nickname.trim(), chosenTc);
      if (!result.ok) {
        setSubmitError(result.error || "Please choose a different username.");
        if (result.suggestion) {
          setNickCheck({
            checking: false,
            available: false,
            error: result.error,
            suggestion: result.suggestion,
          });
        }
        return;
      }
      setEditingZilla(false);
      onClose();
      if (!isOnboarded || challengeBanner) {
        onConfirmAndPlay?.(targetZillaId, result.nickname || nickname.trim(), chosenTc);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="zilla-modal-title"
      onCancel={(e) => {
        if (!canClose) e.preventDefault();
        else onClose();
      }}
      className="w-[min(480px,calc(100vw-1.25rem))] rounded-2xl bg-[#123A31] text-white shadow-[0_24px_64px_rgba(0,0,0,0.75)] border border-white/[0.08] overflow-hidden"
    >
      <form onSubmit={handleSubmit} className="flex flex-col max-h-[calc(100dvh-2rem)]">
        {/* Header */}
        <div className="px-5 pt-5 pb-3.5 border-b border-white/[0.08] flex items-start justify-between gap-3 bg-[#092019]">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[#7BE0AE] text-xs font-semibold mb-1">
              {isPermanentlyLocked ? (
                <>
                  <Lock className="w-3.5 h-3.5 text-[#F9B233]" /> <span className="text-[#F9B233]">Locked Home Zilla</span>
                </>
              ) : canChangeZillaOnce ? (
                <>
                  <Pencil className="w-3.5 h-3.5 text-[#F9B233]" /> <span className="text-[#F9B233]">1 Free Zilla Change Left</span>
                </>
              ) : (
                <>
                  <Shield className="w-3.5 h-3.5" /> Step 1 of 1 · Instant Play
                </>
              )}
            </div>
            <h2 id="zilla-modal-title" className="text-xl font-bold tracking-tight text-white">
              {isOnboarded ? (
                <>Your Profile &amp; Settings</>
              ) : (
                <>
                  Pick your home Zilla
                </>
              )}
            </h2>
            <p className="text-xs text-[#A9C2B4] mt-0.5">
              {isPermanentlyLocked ? (
                "Home Zilla is permanently locked (1/1 change used)"
              ) : canChangeZillaOnce ? (
                "You can change your district 1 time if picked by mistake"
              ) : (
                <span className="font-bangla">৬৪ ঘর, ৬৪ জেলা — takes 3 seconds.</span>
              )}
            </p>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close selector"
              className="p-1.5 rounded-lg text-[#A9C2B4] hover:text-white hover:bg-[#1B4A3F] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Friend Challenge Banner when arriving via ?challenge=CODE */}
        {challengeBanner && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-[#35B57C]/14 border border-[#35B57C]/40 text-xs flex items-center justify-between gap-2">
            <div>
              <span className="font-bold text-[#7BE0AE]">
                1v1 Challenge from {challengeBanner.hostName}
              </span>
              <span className="text-[#E3E9D8]"> ({challengeBanner.hostZillaName})</span>
            </div>
            <span className="shrink-0 px-2 py-0.5 rounded bg-[#092019] font-mono text-[11px] font-bold text-[#F9B233]">
              {challengeBanner.timeControl}
            </span>
          </div>
        )}

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto dabaru-scroll flex flex-col gap-4">
          {/* Current Home Zilla card for already-onboarded users */}
          {isOnboarded && (
            <div
              className={`rounded-xl bg-[#092019] border p-4 flex flex-col gap-2.5 ${
                isPermanentlyLocked ? "border-[#F9B233]/30" : "border-white/[0.08]"
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#F9B233]/14 border border-[#F9B233]/35 flex items-center justify-center shrink-0">
                    <span className="font-bold text-xs text-[#F9B233]">{currentDistrict.code}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-base font-bold text-white truncate">
                        {currentDistrict.name}
                      </span>
                      <span className="font-bangla text-sm font-medium text-[#F9B233]">
                        {currentDistrict.bnName}
                      </span>
                    </div>
                    {currentRankInfo && (
                      <div className="font-mono text-xs text-[#A9C2B4]">
                        Rank #{currentRankInfo.rank} ·{" "}
                        <span className="text-[#7BE0AE] font-bold">{currentRankInfo.elo} ELO</span>
                      </div>
                    )}
                  </div>
                </div>

                {isPermanentlyLocked ? (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F9B233]/14 border border-[#F9B233]/30 text-[11px] font-bold text-[#F9B233]">
                    <Lock className="w-3 h-3" /> Locked (1/1 used)
                  </span>
                ) : (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#35B57C]/14 border border-[#35B57C]/35 text-[11px] font-bold text-[#7BE0AE]">
                    1 Free Change Left
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06] flex-wrap">
                <p className="text-xs text-[#A9C2B4] leading-snug flex-1 min-w-[180px]">
                  {isPermanentlyLocked
                    ? "You have already used your 1-time Zilla change. Your district cannot be changed again."
                    : "Picked the wrong district by mistake? You get 1 free change before it locks forever."}
                </p>
                {canChangeZillaOnce && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingZilla((prev) => {
                        const next = !prev;
                        if (!next) setSelectedZillaId(profile.zillaId);
                        return next;
                      });
                    }}
                    className="shrink-0 px-3 py-1.5 rounded-lg border border-[#F9B233]/40 bg-[#F9B233]/12 hover:bg-[#F9B233]/20 text-xs font-semibold text-[#F9B233] transition cursor-pointer inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3 h-3" />
                    {editingZilla ? "Keep Current Zilla" : "Change Zilla (1 left)"}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Picker (shown on first visit, OR when using the 1-time free change) */}
          {showZillaPicker && (
            <>
              {/* Only show the final-change warning when actually exercising the 1-time change */}
              {canChangeZillaOnce && editingZilla && (
                <div className="rounded-xl bg-[#F9B233]/10 border border-[#F9B233]/30 px-3 py-2 flex items-start gap-2 text-xs text-[#F7DC94]">
                  <Lock className="w-3.5 h-3.5 text-[#F9B233] shrink-0 mt-0.5" />
                  <span>
                    <strong>Final 1-time change:</strong> once you save a new district, your Zilla will be{" "}
                    <strong>permanently locked forever</strong>.
                  </span>
                </div>
              )}

              {/* Quick-pick popular districts */}
              <div>
                <div className="text-xs font-semibold text-[#A9C2B4] mb-1.5">
                  Popular Districts
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_DISTRICT_IDS.map((id) => {
                    const d = getDistrictById(id);
                    const active = selectedZillaId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => selectZillaAndScroll(id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border ${
                          active
                            ? "bg-[#35B57C] text-[#06251C] border-[#35B57C]"
                            : "bg-[#1B4A3F] text-[#E3E9D8] border-white/[0.08] hover:border-white/[0.16]"
                        }`}
                      >
                        {d.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Searchable 64-Zilla Grid */}
              <div>
                <div className="relative mb-2">
                  <Search className="w-4 h-4 text-[#A9C2B4] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search any of 64 Zillas (e.g. Noakhali, কুমিল্লা, Jessore)..."
                    aria-label="Search Bangladesh Zilla"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#092019] border border-white/[0.08] text-sm text-white placeholder:text-[#8DAA9B] focus:outline-none focus:border-[#35B57C]"
                  />
                </div>

                <div
                  ref={gridRef}
                  className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[168px] overflow-y-auto dabaru-scroll p-1.5 bg-[#092019] rounded-xl border border-white/[0.08]"
                >
                  {filteredDistricts.map((d) => {
                    const active = selectedZillaId === d.id;
                    const info = rankedById[d.id];
                    return (
                      <button
                        key={d.id}
                        data-zilla-id={d.id}
                        type="button"
                        onClick={() => {
                          setSelectedZillaId(d.id);
                          if (!isOnboarded) {
                            nickTypedRef.current = false;
                            setNickname(generateDefaultHandle(d.name));
                          }
                        }}
                        className={`text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? "bg-[#35B57C]/15 border-[#35B57C] text-white"
                            : "bg-[#123A31] border-transparent hover:border-white/[0.12] text-[#E3E9D8]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold truncate">{d.name}</span>
                          {info && (
                            <span className="text-[11px] font-mono text-[#F9B233] shrink-0">
                              #{info.rank}
                            </span>
                          )}
                        </div>
                        <div className="font-bangla text-[11px] text-[#A9C2B4] truncate">
                          {d.bnName}
                        </div>
                      </button>
                    );
                  })}
                  {filteredDistricts.length === 0 && (
                    <div className="col-span-full py-4 text-center text-xs text-[#A9C2B4]">
                      No district found for &ldquo;{search}&rdquo;
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Nickname input + Random dice */}
          <div>
            <label
              htmlFor="dabaru-nick"
              className="block text-xs font-semibold text-[#A9C2B4] mb-1.5"
            >
              {profile.isRegistered ? "Username (Locked)" : "Player Handle"}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="dabaru-nick"
                type="text"
                maxLength={22}
                disabled={profile.isRegistered}
                value={nickname}
                onChange={(e) => {
                  nickTypedRef.current = true;
                  setNickname(e.target.value);
                }}
                placeholder={`${selectedDistrict.name.replace(/\s+/g, "")}Knight99`}
                className="flex-1 px-3 py-2.5 rounded-xl bg-[#092019] border border-white/[0.08] text-sm text-white placeholder:text-[#8DAA9B] focus:outline-none focus:border-[#35B57C] disabled:opacity-65 disabled:cursor-not-allowed"
              />
              {!profile.isRegistered && (
                <button
                  type="button"
                  onClick={handleRandomName}
                  title="Generate random chess handle"
                  className="btn-chess-secondary px-3 py-2.5 rounded-xl flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Dices className="w-4 h-4 text-[#F9B233]" />
                  <span className="hidden sm:inline">Shuffle</span>
                </button>
              )}
            </div>
            {profile.isRegistered && (
              <p className="mt-1 text-xs text-[#A9C2B4]">Registered username is locked.</p>
            )}
            {!profile.isRegistered && nickname.trim().length > 0 && (
              <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                {nickCheck.checking ? (
                  <span className="inline-flex items-center gap-1 text-[#A9C2B4]">
                    <Loader2 className="w-3 h-3 animate-spin" /> Checking availability...
                  </span>
                ) : nickCheck.available ? (
                  <span className="inline-flex items-center gap-1 text-[#7BE0AE] font-semibold">
                    <CheckCircle2 className="w-3 h-3" /> Unique username available!
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[#F87171] font-semibold">
                    <AlertCircle className="w-3 h-3" /> {nickCheck.error || "Already taken"}
                  </span>
                )}
                {!nickCheck.available && nickCheck.suggestion && (
                  <button
                    type="button"
                    onClick={() => {
                      setNickname(nickCheck.suggestion!);
                      setSubmitError(null);
                    }}
                    className="font-mono text-[11px] font-bold text-[#F9B233] hover:underline cursor-pointer shrink-0"
                  >
                    Try {nickCheck.suggestion}
                  </button>
                )}
              </div>
            )}
            {submitError && (
              <p className="mt-1 text-xs font-semibold text-[#F87171]">{submitError}</p>
            )}
          </div>

          {/* Time Control selector — shown in Settings (after onboarding) to keep first visit ultra-fast */}
          {isOnboarded && (
            <div>
              <div className="text-xs font-semibold text-[#A9C2B4] mb-1.5">
                Default Time Control
              </div>
              <div className="grid grid-cols-2 gap-2">
                {TIME_CONTROL_IDS.map((id) => {
                  const cfg = TIME_CONTROLS[id];
                  const active = tc === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTc(id)}
                      className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border font-bold text-sm whitespace-nowrap transition-all cursor-pointer ${
                        active
                          ? "bg-[#35B57C]/15 border-[#35B57C] text-white"
                          : "bg-[#1B4A3F] border-white/[0.08] text-[#A9C2B4] hover:text-white"
                      }`}
                    >
                      {cfg.category === "bullet" ? (
                        <Zap className={`w-4 h-4 shrink-0 ${active ? "text-[#F9B233]" : ""}`} />
                      ) : cfg.category === "rapid" ? (
                        <Timer className={`w-4 h-4 shrink-0 ${active ? "text-[#7BE0AE]" : ""}`} />
                      ) : (
                        <Clock className={`w-4 h-4 shrink-0 ${active ? "text-[#35B57C]" : ""}`} />
                      )}
                      <span>{cfg.label}</span>
                      <span className="text-xs font-normal opacity-80">{cfg.modeName}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Premoves ON/OFF Toggle — shown in Settings (after onboarding) */}
          {isOnboarded && typeof premovesEnabled === "boolean" && onTogglePremoves && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[#1B4A3F] border border-white/[0.08]">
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
          )}

          {/* Humans Only (No Bot Matches) ON/OFF Toggle — shown in Settings (after onboarding) */}
          {isOnboarded && typeof humansOnly === "boolean" && onToggleHumansOnly && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[#1B4A3F] border border-white/[0.08]">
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
          )}

          {/* Board Theme Picker — shown in Settings (after onboarding) */}
          {isOnboarded && (
            <div className="space-y-2 pt-0.5">
              <div className="text-xs font-semibold text-[#A9C2B4]">
                Board Theme
              </div>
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
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? "bg-[#35B57C]/12 border-[#35B57C] text-white"
                          : "bg-[#1B4A3F] border-white/[0.08] text-[#E3E9D8] hover:border-white/[0.18] hover:text-white"
                      }`}
                    >
                      <span
                        className="w-7 h-7 rounded-md overflow-hidden grid grid-cols-2 grid-rows-2 border border-black/40 shrink-0 shadow-sm"
                        aria-hidden="true"
                      >
                        <span style={{ backgroundColor: t.light }} />
                        <span style={{ backgroundColor: t.dark }} />
                        <span style={{ backgroundColor: t.dark }} />
                        <span style={{ backgroundColor: t.light }} />
                      </span>
                      <span className="text-xs font-semibold truncate flex-1">{t.name}</span>
                      {active && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#7BE0AE] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sound Style Picker — shown in Settings (after onboarding) */}
          {isOnboarded && (
            <div className="space-y-2 pt-0.5">
              <div className="text-xs font-semibold text-[#A9C2B4]">
                Sound Style
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "wood", label: "Real Wood", Icon: Volume2 },
                    { id: "soft", label: "Soft Wood", Icon: Volume1 },
                    { id: "muted", label: "Muted", Icon: VolumeX },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active =
                    id === "muted" ? soundMuted : !soundMuted && soundTheme === id;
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
                      className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? "bg-[#35B57C]/12 border-[#35B57C] text-white"
                          : "bg-[#1B4A3F] border-white/[0.08] text-[#E3E9D8] hover:border-white/[0.18] hover:text-white"
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#7BE0AE]" : "text-[#A9C2B4]"}`} />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="px-5 py-4 bg-[#092019] border-t border-white/[0.08] flex flex-col gap-2">
          <button
            type="submit"
            disabled={
              saving ||
              (!profile.isRegistered &&
                nickname.trim().length > 0 &&
                !nickCheck.checking &&
                !nickCheck.available)
            }
            className="btn-chess-primary w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isOnboarded ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Swords className="w-4 h-4" />
            )}
            <span className="flex items-center gap-1.5">
              {challengeBanner
                ? `Join ${challengeBanner.hostName} (${challengeBanner.timeControl})`
                : !isOnboarded
                  ? `Start Playing for ${selectedDistrict.name}`
                  : isChangingToDifferentZilla
                    ? `Confirm 1-Time Change to ${selectedDistrict.name}`
                    : "Save Settings"}
            </span>
          </button>
          {!isOnboarded && (
            <p className="text-xs text-center text-[#A9C2B4]">
              No signup required · 1 free Zilla change anytime
            </p>
          )}
          {!profile.isRegistered && onOpenAuth && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="text-xs font-medium text-[#A9C2B4] hover:text-[#7BE0AE] transition-colors cursor-pointer"
            >
              Already have a saved account? Sign in
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
