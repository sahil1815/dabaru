# Dabaru (দাবারু) — ৬৪ ঘর, ৬৪ জেলা

A fast, zero-login, hyper-competitive browser chess arena localized for Bangladesh's **64 districts (Zillas)**. Every match immediately updates live 64-Zilla standings.

> *"৬৪ ঘর, ৬৪ জেলা — তোমার জেলার মান বাঁচাও!"*

## Features

- **Zero-Login Instant Play:** Pick any of Bangladesh's 64 Zillas (searchable in English, Bangla, aliases, and divisions) with an optional handle or auto-generated nickname stored in `localStorage`.
- **Fast Time Controls:** **1+0 Bullet** (default) and **3+0 Blitz**, with a 1-click **Play Next Rival** loop after every game.
- **Chess.com-Standard Theme & Custom Staunton SVGs:** Crisp Neo-Staunton vector pieces, `#EEEED2`/`#769656` board, embedded coordinates, last-move highlights, legal-move dots & capture rings, red King-in-check glow, drag-and-drop & click-to-move, inline pawn promotion picker, and procedural Web Audio sound effects.
- **Matchmaking + Dual-Layer AI Worker:** Cross-tab `BroadcastChannel` matchmaking queue behind a pluggable `MatchmakingProvider` interface (plus `?challenge=` 1v1 invite links), seamlessly falling back to a realistic rival from another Bangladeshi Zilla powered by **Stockfish 19 WASM** (single-threaded lite) or the built-in TypeScript Alpha-Beta + Quiescence + PST engine.
- **Live 64-Zilla War Map & Leaderboard:** Accurate Bangladesh 64-district SVG map generated from geoBoundaries ADM2 GeoJSON, interactive district stats, searchable standings table with division filters and rank-change arrows (`▲`/`▼`), and a scrolling Live War ticker.
- **Competitive Polish & Viral Share Card:** Dual digital clocks with `<10s` alerts, captured material strip, clickable SAN move review, quick-tap Banglish/Bangla reaction chips, and downloadable **1:1 Facebook Post** & **9:16 Story** PNG share cards via `html-to-image`.

## Tech Stack

- Next.js (App Router, Turbopack), React 19, TypeScript (strict), Tailwind CSS v4
- `chess.js`, Stockfish 19 WASM (Web Worker) + custom Alpha-Beta Web Worker
- `lucide-react`, `html-to-image`, Web Audio API

## Local Development

```bash
npm install
npm run dev
```

`postinstall` / `prebuild` automatically copies the single-threaded Stockfish 19 WASM files into `public/stockfish/` via `scripts/copy-stockfish.mjs`.

## Scripts

- `npm run dev` — Start the dev server
- `npm run build` — Build for production
- `npm run typecheck` — Run strict TypeScript check (`tsc --noEmit`)
- `npm run copy-stockfish` — Re-copy Stockfish WASM assets to `public/stockfish/`
