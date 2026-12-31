"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import {
  CheckCircle2,
  Dices,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
  AlertCircle,
} from "lucide-react";
import { DISTRICTS, getDistrictById } from "@/data/districts";
import { useDabaru } from "@/lib/leaderboardStore";

interface AuthModalProps {
  open: boolean;
  initialTab?: "signup" | "login";
  onClose: (authed?: boolean) => void;
}

interface UsernameStatus {
  checking: boolean;
  valid: boolean;
  available: boolean;
  error?: string;
  suggestion?: string;
}

export function AuthModal({ open, initialTab = "signup", onClose }: AuthModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const { profile, playerId, signupAccount, loginAccount, logoutAccount } = useDabaru();

  const [tab, setTab] = useState<"signup" | "login">(initialTab);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [selectedZillaId, setSelectedZillaId] = useState(profile.zillaId);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>({
    checking: false,
    valid: true,
    available: true,
  });

  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setTab(initialTab);
      setFormError(null);
      setSuggestion(null);
      setPassword("");
      setSelectedZillaId(profile.zillaId);
      if (!profile.isRegistered && profile.onboarded) {
        setUsername(profile.nickname);
      }
    }
    prevOpenRef.current = open;
  }, [open, initialTab, profile.isRegistered, profile.onboarded, profile.nickname, profile.zillaId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) safeShowModal(dialog);
    else safeCloseDialog(dialog);
  }, [open]);

  // Live debounced unique-username check in Create Account tab
  useEffect(() => {
    if (!open || tab !== "signup" || profile.isRegistered) return;
    const trimmed = username.trim();
    if (trimmed.length < 3) {
      setUsernameStatus({ checking: false, valid: trimmed.length === 0, available: false });
      return;
    }

    let cancelled = false;
    setUsernameStatus((prev) => ({ ...prev, checking: true }));
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/username/check?username=${encodeURIComponent(trimmed)}&playerId=${encodeURIComponent(
            playerId
          )}&zillaId=${encodeURIComponent(profile.onboarded ? profile.zillaId : selectedZillaId)}`
        );
        if (cancelled) return;
        const data = (await res.json()) as {
          valid?: boolean;
          available?: boolean;
          error?: string;
          suggestion?: string;
        };
        setUsernameStatus({
          checking: false,
          valid: Boolean(data.valid),
          available: Boolean(data.available),
          error: data.error,
          suggestion: data.suggestion,
        });
      } catch {
        if (!cancelled) setUsernameStatus({ checking: false, valid: true, available: true });
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [open, tab, username, playerId, profile.zillaId, profile.onboarded, selectedZillaId, profile.isRegistered]);

  const handleGenerateUnique = async () => {
    try {
      const res = await fetch("/api/username/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          zillaId: profile.onboarded ? profile.zillaId : selectedZillaId,
          playerId,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; username?: string };
        if (data.ok && data.username) {
          setUsername(data.username);
          setSuggestion(null);
          setFormError(null);
        }
      }
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuggestion(null);
    setSubmitting(true);

    try {
      if (tab === "signup") {
        const res = await signupAccount({
          username: username.trim(),
          password,
          email: email.trim() || undefined,
          zillaId: profile.onboarded ? profile.zillaId : selectedZillaId,
          preferredTimeControl: profile.preferredTimeControl,
        });
        if (!res.ok) {
          setFormError(res.error || "Could not create account.");
          if (res.suggestion) setSuggestion(res.suggestion);
          return;
        }
        onClose(true);
      } else {
        const res = await loginAccount({ identifier: identifier.trim(), password });
        if (!res.ok) {
          setFormError(res.error || "Invalid credentials.");
          return;
        }
        onClose(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setSubmitting(true);
    await logoutAccount();
    setSubmitting(false);
    onClose(false);
  };

  const district = getDistrictById(profile.zillaId);
  const sortedDistricts = useMemo(
    () => [...DISTRICTS].sort((a, b) => a.name.localeCompare(b.name)),
    []
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="auth-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose(false);
      }}
      onClose={() => {
        if (open) onClose(false);
      }}
      className="w-[min(420px,calc(100vw-1.25rem))] rounded-2xl bg-[#123A31] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 pt-5 pb-3.5 bg-[#092019] border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#35B57C]/15 border border-[#35B57C]/40 flex items-center justify-center">
            {profile.isRegistered ? (
              <ShieldCheck className="w-4 h-4 text-[#35B57C]" />
            ) : (
              <UserPlus className="w-4 h-4 text-[#35B57C]" />
            )}
          </div>
          <div>
            <h2 id="auth-modal-title" className="text-base font-bold text-white leading-tight">
              {profile.isRegistered ? "Your Saved Account" : "Save Your Progress"}
            </h2>
            <p className="text-xs text-[#A9C2B4]">
              {profile.isRegistered
                ? "Protected & synced across all your devices"
                : "Optional — keep your rating & unique username forever"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onClose(false)}
          aria-label="Close account modal"
          className="p-1.5 rounded-lg text-[#A9C2B4] hover:text-white hover:bg-[#1B4A3F] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Already signed-in view */}
      {profile.isRegistered ? (
        <div className="p-5 flex flex-col gap-4">
          <div className="rounded-xl bg-[#092019] border border-white/[0.08] p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <UserCheck className="w-5 h-5 text-[#35B57C] shrink-0" />
                <span className="font-bold text-lg text-white truncate">
                  {profile.nickname}
                </span>
              </div>
              <span className="font-mono text-base font-black text-[#7BE0AE]">
                {profile.personalElo}
              </span>
            </div>
            {profile.email && (
              <div className="text-xs text-[#A9C2B4] truncate">{profile.email}</div>
            )}
            <div className="grid grid-cols-3 gap-2 mt-2 pt-2.5 border-t border-white/[0.06] text-center">
              <div>
                <div className="text-[11px] text-[#A9C2B4] uppercase flex items-center justify-center gap-0.5">
                  Zilla {(profile.zillaChangesUsed ?? 0) >= 1 && <Lock className="w-2.5 h-2.5 text-[#F9B233]" />}
                </div>
                <div className="text-xs font-bold text-[#F9B233] truncate">{district.name}</div>
                <div className="text-[11px] text-[#A9C2B4]">
                  {(profile.zillaChangesUsed ?? 0) >= 1 ? "Locked" : "1 change left"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#A9C2B4] uppercase">Record</div>
                <div className="font-mono text-xs font-bold text-white">
                  {profile.wins}W-{profile.losses}L
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#A9C2B4] uppercase">Best Streak</div>
                <div className="font-mono text-xs font-bold text-[#F9B233]">
                  {profile.bestStreak}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleLogout}
            className="w-full py-2.5 rounded-xl bg-[#E8503A]/12 hover:bg-[#E8503A]/20 border border-[#E8503A]/28 text-xs font-bold text-[#FCA5A5] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-3.5">
          {/* Tab Switcher */}
          <div className="grid grid-cols-2 rounded-lg bg-[#0C2A24] border border-white/[0.08] p-0.5">
            <button
              type="button"
              onClick={() => {
                setTab("signup");
                setFormError(null);
                setSuggestion(null);
              }}
              className={`py-2 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                tab === "signup" ? "bg-[#35B57C] text-[#06251C]" : "text-[#A9C2B4] hover:text-white"
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("login");
                setFormError(null);
                setSuggestion(null);
              }}
              className={`py-2 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                tab === "login" ? "bg-[#35B57C] text-[#06251C]" : "text-[#A9C2B4] hover:text-white"
              }`}
            >
              Sign In
            </button>
          </div>

          {tab === "signup" ? (
            <>
              <div className="rounded-lg bg-[#35B57C]/12 border border-[#35B57C]/30 px-3 py-2 text-xs text-[#BBF7D0]">
                Totally optional — upgrading keeps your current <strong>{profile.personalElo} ELO</strong> and <strong>{profile.wins}W-{profile.losses}L</strong> record safe forever!
              </div>

              {/* Unique Username */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-username" className="text-xs font-bold text-[#A9C2B4]">
                    Unique Username
                  </label>
                  <button
                    type="button"
                    onClick={handleGenerateUnique}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F9B233] hover:underline cursor-pointer"
                  >
                    <Dices className="w-3 h-3" /> Auto-generate
                  </button>
                </div>
                <input
                  id="auth-username"
                  type="text"
                  required
                  minLength={3}
                  maxLength={22}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="e.g. DhakaTiger99"
                  className="w-full px-3 py-2.5 rounded-lg bg-[#0C2A24] border border-white/[0.08] text-sm text-white placeholder:text-[#8DAA9B] focus:outline-none focus:border-[#35B57C]"
                />
                {username.trim().length >= 3 && (
                  <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                    {usernameStatus.checking ? (
                      <span className="inline-flex items-center gap-1 text-[#A9C2B4]">
                        <Loader2 className="w-3 h-3 animate-spin" /> Checking...
                      </span>
                    ) : usernameStatus.available ? (
                      <span className="inline-flex items-center gap-1 text-[#7BE0AE] font-semibold">
                        <CheckCircle2 className="w-3 h-3" /> Username available!
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#F87171] font-semibold">
                        <AlertCircle className="w-3 h-3" /> {usernameStatus.error || "Taken"}
                      </span>
                    )}
                    {!usernameStatus.available && usernameStatus.suggestion && (
                      <button
                        type="button"
                        onClick={() => setUsername(usernameStatus.suggestion!)}
                        className="text-[#F9B233] font-mono text-[11px] font-bold hover:underline cursor-pointer shrink-0"
                      >
                        Try {usernameStatus.suggestion}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Home Zilla (1 free change allowed, then permanently locked) */}
              {profile.onboarded ? (
                <div className="rounded-lg bg-[#092019] border border-[#F9B233]/30 px-3 py-2 flex items-center gap-2 text-xs">
                  <Lock className="w-3.5 h-3.5 text-[#F9B233] shrink-0" />
                  <span className="text-[#E3E9D8]">
                    Home Zilla: <strong className="text-[#F9B233]">{district.name}</strong>{" "}
                    <span className="font-bangla text-[#A9C2B4]">({district.bnName})</span> —{" "}
                    {(profile.zillaChangesUsed ?? 0) >= 1
                      ? "permanently locked"
                      : "1 free change left in settings"}
                  </span>
                </div>
              ) : (
                <div>
                  <label htmlFor="auth-zilla" className="block text-xs font-bold text-[#A9C2B4] mb-1">
                    Home Zilla <span className="text-[#F9B233] normal-case font-semibold">(1 free change later)</span>
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-[#F9B233] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      id="auth-zilla"
                      value={selectedZillaId}
                      onChange={(e) => setSelectedZillaId(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0C2A24] border border-white/[0.08] text-sm text-white focus:outline-none focus:border-[#35B57C]"
                    >
                      {sortedDistricts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.bnName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="mt-1 text-[11px] text-[#A9C2B4]">
                    You only get 1 free change later in case of a mistake, then it locks forever.
                  </p>
                </div>
              )}

              {/* Optional Email */}
              <div>
                <label htmlFor="auth-email" className="block text-xs font-bold text-[#A9C2B4] mb-1">
                  Email <span className="text-[#8DAA9B] normal-case font-normal">(optional)</span>
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2.5 rounded-lg bg-[#0C2A24] border border-white/[0.08] text-sm text-white placeholder:text-[#8DAA9B] focus:outline-none focus:border-[#35B57C]"
                />
              </div>
            </>
          ) : (
            <div>
              <label htmlFor="auth-identifier" className="block text-xs font-bold text-[#A9C2B4] mb-1">
                Username or Email
              </label>
              <input
                id="auth-identifier"
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="DhakaTiger99 or you@example.com"
                className="w-full px-3 py-2.5 rounded-lg bg-[#0C2A24] border border-white/[0.08] text-sm text-white placeholder:text-[#8DAA9B] focus:outline-none focus:border-[#35B57C]"
              />
            </div>
          )}

          {/* Password */}
          <div>
            <label htmlFor="auth-password" className="block text-xs font-bold text-[#A9C2B4] mb-1">
              Password
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={tab === "signup" ? 6 : 1}
                maxLength={128}
                autoComplete={tab === "signup" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={tab === "signup" ? "Minimum 6 characters" : "Enter your password"}
                className="w-full pl-3 pr-10 py-2.5 rounded-lg bg-[#0C2A24] border border-white/[0.08] text-sm text-white placeholder:text-[#8DAA9B] focus:outline-none focus:border-[#35B57C]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#A9C2B4] hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {formError && (
            <div className="rounded-lg bg-[#E8503A]/12 border border-[#E8503A]/30 px-3 py-2 text-xs font-semibold text-[#FCA5A5] flex items-center justify-between gap-2">
              <span>{formError}</span>
              {suggestion && (
                <button
                  type="button"
                  onClick={() => {
                    setUsername(suggestion);
                    setFormError(null);
                    setSuggestion(null);
                  }}
                  className="text-[#F9B233] underline shrink-0 cursor-pointer"
                >
                  Use {suggestion}
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || (tab === "signup" && username.trim().length >= 3 && !usernameStatus.checking && !usernameStatus.available)}
            className="btn-chess-primary w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer mt-1"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {tab === "signup" ? "Create Free Account" : "Sign In"}
          </button>

          <button
            type="button"
            onClick={() => onClose(false)}
            className="py-1 text-xs font-medium text-[#A9C2B4] hover:text-white cursor-pointer"
          >
            Continue playing without an account
          </button>
        </form>
      )}
    </dialog>
  );
}
