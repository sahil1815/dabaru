"use client";

import React, { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Dabaru global error boundary]", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-dvh bg-[#111215] text-[#F5F6F8] flex items-center justify-center p-4 font-sans antialiased">
        <div className="w-full max-w-[400px] rounded-2xl bg-[#191B1F] border border-white/10 p-6 text-center shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/35 flex items-center justify-center mx-auto mb-4 text-[#4ADE80] font-bold text-xl">
            !
          </div>
          <h1 className="text-lg font-bold text-white">Dabaru ran into an error</h1>
          <p className="text-xs text-[#9096A2] mt-1.5 leading-relaxed">
            Please reload to get back into your match. Your rating and saved games are safe.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => reset()}
              className="w-full py-2.5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-sm font-bold transition-colors cursor-pointer"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 rounded-xl bg-[#22252B] hover:bg-[#2A2E36] border border-white/10 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
