import type { Metadata } from "next";
import { PgnAnalyzerClient } from "@/components/analyze/PgnAnalyzerClient";

export const metadata: Metadata = {
  title: "Free Chess Game Review & PGN Analyzer (Stockfish 19) — Dabaru",
  description:
    "Analyze any Chess.com, Lichess, or custom PGN game for free with local Stockfish 19 WASM. Get move-by-move Accuracy, Game Rating, Brilliant/Blunder badges, Advantage Graph, and best-move arrows.",
  openGraph: {
    title: "Free Chess Game Review & PGN Analyzer — Dabaru",
    description:
      "Paste any PGN or import your latest Chess.com games for instant, unlimited local Stockfish 19 Game Review with Accuracy & Game Rating.",
    url: "/analyze",
    siteName: "Dabaru (দাবারু)",
    type: "website",
  },
};

export default function AnalyzePage() {
  return <PgnAnalyzerClient />;
}
