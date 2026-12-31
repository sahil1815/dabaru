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
    <div className="min-h-dvh bg-[#0C2A24] text-[#FBF3DF] flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] rounded-2xl bg-[#123A31] border border-white/[0.08] p-6 text-center shadow-2xl">
        <div className="w-12 h-12 rounded-xl bg-[#F9B233]/14 border border-[#F9B233]/30 flex items-center justify-center mx-auto mb-4">
          <ShieldAlert className="w-6 h-6 text-[#F9B233]" />
        </div>
        <h1 className="text-lg font-bold text-white">Something went wrong</h1>
        <p className="text-xs text-[#A9C2B4] mt-1.5 leading-relaxed">
          The page hit an unexpected error (this can happen in low-memory mobile browsers).
          Your rating and saved games are safe.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="w-full py-2.5 rounded-xl bg-[#35B57C] hover:bg-[#16A34A] text-[#052E16] text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
            Try Again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full py-2.5 rounded-xl bg-[#1B4A3F] hover:bg-[#235749] border border-white/[0.08] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Reload Dabaru
          </button>
        </div>
      </div>
    </div>
  );
}
