"use client";

import React, { useEffect, useState } from "react";

const REDIRECT_BASE = (process.env.NEXT_PUBLIC_REDIRECT_TO || "").trim().replace(/\/+$/, "");
const PLAYER_ID_KEY = "dabaru_player_id_v1";
const VALID_PID_RE = /^[a-zA-Z0-9_-]{6,64}$/;

/**
 * Safe cutover guard for retiring dabaru.vercel.app -> https://dabaru.xyz:
 * When NEXT_PUBLIC_REDIRECT_TO is NOT set (e.g. on Hostinger dabaru.xyz), renders children immediately.
 * When set (on Vercel), skips mounting children (0 API/function invocations) and redirects with a
 * privacy-safe URL-hash guest ID handoff so guests keep their username, Zilla, ELO, and streak.
 */
export function DomainRedirectGuard({ children }: { children: React.ReactNode }) {
  const [isTargetOrigin, setIsTargetOrigin] = useState(false);
  const [targetUrl, setTargetUrl] = useState<string>(REDIRECT_BASE);

  // If redirect is disabled, render normally.
  if (!REDIRECT_BASE) {
    return <>{children}</>;
  }

  if (isTargetOrigin) {
    return <>{children}</>;
  }

  return (
    <RedirectSplash
      targetUrl={targetUrl}
      onComputedUrl={setTargetUrl}
      onIsTargetOrigin={() => setIsTargetOrigin(true)}
    />
  );
}

function RedirectSplash({
  targetUrl,
  onComputedUrl,
  onIsTargetOrigin,
}: {
  targetUrl: string;
  onComputedUrl: (url: string) => void;
  onIsTargetOrigin: () => void;
}) {
  useEffect(() => {
    if (window.location.origin === REDIRECT_BASE) {
      onIsTargetOrigin();
      return;
    }

    const { pathname, search, hash } = window.location;
    let finalHash = hash;

    if (!pathname.startsWith("/admin") && (!hash || hash === "#")) {
      try {
        const pid = localStorage.getItem(PLAYER_ID_KEY)?.trim() || "";
        if (VALID_PID_RE.test(pid)) {
          finalHash = `#pid=${encodeURIComponent(pid)}`;
        }
      } catch {
        // ignore storage restrictions
      }
    }

    const dest = `${REDIRECT_BASE}${pathname}${search}${finalHash}`;
    onComputedUrl(dest);
    window.location.replace(dest);
  }, [onComputedUrl, onIsTargetOrigin]);

  return (
    <div className="min-h-dvh bg-[#0C2A24] text-white flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-sm rounded-2xl bg-[#123A31] border border-[#2C6152] shadow-[0_24px_64px_rgba(0,0,0,0.55)] p-6 space-y-3">
        <div className="text-xl font-black tracking-tight">
          Dabaru <span className="font-bangla text-[#F9B233]">দাবারু</span>
        </div>
        <p className="text-sm text-[#E3E9D8]">
          Moving you to <strong className="text-[#35B57C]">dabaru.xyz</strong>...
        </p>
        <p className="text-xs text-[#A9C2B4]">
          Your district, rating, and match history are safe.
        </p>
        <a
          href={targetUrl || REDIRECT_BASE}
          className="btn-chess-primary inline-flex items-center justify-center w-full py-2.5 px-4 rounded-xl font-extrabold text-sm mt-2"
        >
          Continue to dabaru.xyz
        </a>
      </div>
    </div>
  );
}
