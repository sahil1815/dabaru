"use client";

import React, { useEffect } from "react";
import { RotateCw, ShieldAlert } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Dabaru error boundary]", error);
  }, [error]);

  return (
    <div className="min-h-dvh bg-[#111215] text-[#F5F6F8] flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] rounded-2xl bg-[#191B1F] border border-white/[0.08] p-6 text-center shadow-2xl">
        <div className="w-12 h-12 rounded-xl bg-[#F5B731]/14 border border-[#F5B731]/30 flex items-center justify-center mx-auto mb-4">
          <ShieldAlert className="w-6 h-6 text-[#F5B731]" />
        </div>
        <h1 className="text-lg font-bold text-white">Something went wrong</h1>
        <p className="text-xs text-[#9096A2] mt-1.5 leading-relaxed">
          The page hit an unexpected error (this can happen in low-memory mobile browsers).
          Your rating and saved games are safe.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="w-full py-2.5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
            Try Again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full py-2.5 rounded-xl bg-[#22252B] hover:bg-[#2A2E36] border border-white/[0.08] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Reload Dabaru
          </button>
        </div>
      </div>
    </div>
  );
}
