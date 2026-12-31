# Dabaru developer guide

## Stack

- Next.js 16 (App Router), React 19, TypeScript in strict mode
- Tailwind CSS 4, with theme values in `src/app/globals.css`
- MySQL through `mysql2`, no ORM
- `chess.js` for the rules, Stockfish 19 (WASM) in the browser for bots and game review

## Run it locally

You need Node.js 22.6 or newer and a MySQL or MariaDB server.

1. Create an empty database:

   ```sql
   CREATE DATABASE dabaru_dev CHARACTER SET utf8mb4;
   ```

2. Create `.env.local` in the project folder:

   ```
   DATABASE_URL=mysql://USER:PASSWORD@127.0.0.1:3306/dabaru_dev
   ADMIN_PASSWORD=choose-something
   GUEST_SESSION_SECRET=any-long-random-text
   ```

3. Install and start:

   ```
   npm install
   npm run dev
   ```

4. Open http://localhost:3000. The first request creates the tables and the 64 districts.

Without a database the lobby still opens, but accounts and saved results do not work.

### Environment variables

| Name | Needed | Use |
|---|---|---|
| `DATABASE_URL` | Yes, or the `DB_*` values | MySQL connection |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Alternative to `DATABASE_URL` | MySQL connection |
| `DB_CONNECTION_LIMIT` | No | Pool size from 5 to 50, default 15. Lower it if your host limits connections |
| `ADMIN_PASSWORD` | For `/admin` | Admin sign-in |
| `GUEST_SESSION_SECRET` | Recommended | Signs guest cookies. If missing, a key is derived from the other secrets |
| `NEXT_PUBLIC_SITE_URL` | No | Address used in share previews |
| `NEXT_PUBLIC_REDIRECT_TO` | No | Sends visitors of an old domain to the new one |
| `NEXT_PUBLIC_ADMIN_WHATSAPP_NUMBER`, `NEXT_PUBLIC_ADMIN_MESSENGER_URL` | No | Contact links for ban appeals |

`NEXT_PUBLIC_*` values are built into the browser code, so rebuild after changing them.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build`, then `npm start` | Production build and server |
| `npm run typecheck` | TypeScript check |
| `npm test` | 13 rule tests, no server or database needed |
| `npm run test:api` | 11 API tests against a running local server |

### Running the API tests

These tests create players and matches, so use an empty test database. They refuse to run against anything except localhost.

1. Start the app with the test database.
2. In a second terminal, run `npm run test:api`.
3. For another port, run `BASE_URL=http://localhost:4000 npm run test:api`. In Windows PowerShell, run `$env:BASE_URL="http://localhost:4000"; npm run test:api`.

They cover security headers, admin protection, fake and repeated bot wins, ticker text, claimed ratings, a full friend game with illegal and out-of-turn moves, cancelled games, the daily rated limit and sign-in limits.

There are no automated browser tests. Use the checklist in `INSTRUCTIONS.md` for the screens.

## Folders

```
src/app/                 Pages, layout, global styles
src/app/api/             Server routes
src/components/game/     GameArena (main screen) and the game popups
src/components/board/    Chessboard, pieces, evaluation bar, premoves
src/components/map/      District board, map, rankings
src/components/admin/    Admin dashboard
src/engine/              Bot, Stockfish bridge, game review (browser only)
src/lib/                 Database, auth, rating, matchmaking, shared state
src/data/                Districts, map shapes, bot names
tests/                   Automated tests
```

Files worth knowing first:

| File | Role |
|---|---|
| `src/components/game/GameArena.tsx` | The main screen and game flow |
| `src/lib/leaderboardStore.tsx` | Browser state: profile, standings, saving results |
| `src/lib/matchmaking.ts` | Browser side of live games: queue, moves, polling, rematch |
| `src/app/api/matchmaking/route.ts` | Server side of live games: rooms, move checks, clocks |
| `src/app/api/matches/route.ts` | Saves results, updates ratings and districts |
| `src/lib/fairPlay.ts` | Result checks, timeout rule, daily rated limits |
| `src/lib/elo.ts` | Rating changes and queue pairing rules |
| `src/lib/auth.ts` | Passwords, sessions, guest cookies |
| `src/lib/db.ts` | Connection pool, tables, automatic migrations |

## How it works

### Players and sessions

- A guest gets a random ID in `localStorage` and a signed cookie, `dabaru_guest_session`.
- A registered player has a random session token in the cookie `dabaru_user_session`. The database stores only its hash.
- Passwords are hashed with scrypt.
- Signing up while playing as a guest keeps the same player row, rating and history.
- Older guests without a cookie are still recognised by their ID, so treat a guest ID as private.

### Human games

1. A player joins the queue (`seek`) or creates a room (`create_friend`). The room is a row in `live_rooms`.
2. A second player joins. Queue games always pair two different districts, and the allowed rating gap grows while waiting.
3. Every move goes to the server, which checks the turn, the rules and the clock before storing it.
4. The other player receives it through long polling: the request waits up to 2.5 seconds for a change.
5. The server decides checkmate, draws, timeouts and abandoned games. Both browsers then call `/api/matches`, which uses the server's result and ignores what the browser claims.

`live_rooms.recorded` holds flags so a game is counted once: 1 = match and districts saved, 2 = host saved, 4 = guest saved.

Instant move delivery uses memory inside one Node.js process (`src/lib/roomEvents.ts`). With several processes the game still works, but moves can arrive up to about 2.5 seconds late. One process is recommended.

### Bot games

The whole game runs in the browser. At the end it sends the move list, and `verifyAiResult` in `src/lib/fairPlay.ts` replays it. The bot never resigns, so only checkmate or a timeout counts as a win.

### Ratings

- Players and districts have separate ratings, both starting at 1200.
- Games between two players from the same district do not move the district rating.
- Limits for repeated games are in `RATED_PAIR_LIMIT_PER_DAY` in `src/lib/fairPlay.ts`.

### Database

`ensureSchema()` in `src/lib/db.ts` creates missing tables and columns on the first request. To add a column, add an `ensureColumn` call and a matching check in the fast-path query at the top of `runSchemaBootstrap`.

| Table | Content |
|---|---|
| `players` | Guests and accounts, ratings, bans |
| `districts` | District ratings and results |
| `matches` | Finished games with moves |
| `live_rooms` | Waiting, active and recently finished rooms |
| `auth_sessions` | User and admin sessions |
| `active_sessions` | Who is online |
| `friend_room_logs`, `ticker_events`, `analysis_events` | Activity and statistics |
| `player_reports`, `user_feedback` | Reports and feedback |
| `rate_limits` | Request counters |

### API routes

| Route | Use |
|---|---|
| `/api/state` | Profile, standings, ticker, queue numbers. Polled every 30 seconds |
| `/api/matchmaking` | Everything in a live human game |
| `/api/matches`, `/api/matches/history` | Save a result, read My Games |
| `/api/profile`, `/api/username/check` | Guest profile and names |
| `/api/auth/*` | Sign up, sign in, sign out |
| `/api/leaderboard/players` | Top 50 players |
| `/api/heartbeat` | Online status, every 40 seconds |
| `/api/reports`, `/api/feedback`, `/api/analyze-events` | Reports, feedback, statistics |
| `/api/admin/*` | Admin panel, needs an admin session |
| `/api/health`, `/api/version` | Status and current build |

### Design

- Theme colours, fonts, corner sizes, buttons and the district board styles are in `src/app/globals.css`.
- Main colours: ground `#0C2A24`, panel `#123A31`, raised `#1B4A3F`, cream `#FBF3DF`, marigold `#F9B233` for main actions, vermilion `#E8503A` for the logo and board frame.
- `text-white` and `bg-white` give the cream colour, because the theme redefines white.
- The font is Anek Bangla, loaded in `src/app/layout.tsx`.
- Popups use `next/dynamic`, so they load when first opened.

## Known limits

- Playing with engine help cannot be prevented. The admin panel shows tab switches and accuracy for reported players.
- `GameArena.tsx` is over 5,000 lines. Change it in small steps.
- Rate limits read the visitor's IP from proxy headers. If the site is not behind Cloudflare, a visitor can fake `cf-connecting-ip`; have your proxy remove that header.
- `README.md` still describes an older version in places, such as matchmaking through `BroadcastChannel`.
- There is no password reset.
