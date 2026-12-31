# Dabaru update: read this first

This package is the full project with fixes and a new design. The folder structure, database tables, API routes and libraries are the same as before. The technical details are in `DEVELOPER.md`.

## What changed

**Fixed for players**
- New players who kept Dhaka and the default name saw a greyed-out Start button, because that name was already taken. They now get a free name automatically.
- Running out of time against a player who has only a king is now a draw.
- The beginner bot gives away its queen or rook for free much less often.
- The "My Games" popup waits until a player has finished 3 games.

**Fair play**
- Bot games run in the player's browser, so fake wins could be sent to the server. The server now replays the moves and refuses results that do not match.
- The same bot game can't be counted twice.
- Resigning before both players have moved cancels the game. It no longer gives rating.
- The same two players can play 5 rated friend games and 20 rated queue games a day. Further games are saved, but ratings stay the same.
- New players always start at 1200, whatever their browser claims.
- Outsiders can no longer put their own text on the public ticker.

**Security**
- Sign-in allows 30 tries per account every 15 minutes, on top of the limit per IP address.
- Guest cookies no longer use the admin password as their key. Guests who are already playing stay signed in.
- The site sends standard security headers.

**Design and speed**
- The lobby shows the live standings as a chessboard: 64 squares, one per district. The top eight hold the king, queen, rooks, bishops and knights.
- New colours, larger text and one font for Bangla and English.
- The first page loads about 20% less JavaScript, because most popups, the map and the rankings load when they are opened.
- The total match count is read from the database at most once a minute.

## Put it online

1. **Back up the database** from your hosting panel.
2. Keep a copy of the current code, so you can go back.
3. Copy these files over a **test copy** of the project first, not the live site.
4. Add this environment variable, next to the ones you already have:

   ```
   GUEST_SESSION_SECRET=<a long random value>
   ```

   To create a value, run:

   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Keep it private, and don't change it later: changing it can sign guests out.
5. Run `npm install`, then `npm run build`, then `npm start`. The build downloads the font from Google, so it needs internet access.
6. Go through the checklist below on the test copy.
7. Deploy the same files to the live site, then repeat the first five checks there.

**To go back:** deploy the old code again. No database tables or columns were changed.

## Checklist

Use a private browser window, so that you count as a new player.

- [ ] The lobby opens with the district board, and Start works without changing the name.
- [ ] Play a bot game, make a few moves and resign. The result and rating appear.
- [ ] Open a friend challenge link on a second device and play until checkmate. Both players see the correct result.
- [ ] Sign in with an existing account. The rating and My Games are still there.
- [ ] A guest who played before the update still has the same name and rating.
- [ ] Start a friend game and leave before both players have moved. No rating changes.
- [ ] Win a bot game by checkmate. The win is counted once.
- [ ] Open the map, the rankings and the analysis page.
- [ ] Sign in at `/admin` and check that the numbers load.
- [ ] Look at the lobby and a game on a real phone.

## Good to know

- Nothing here can stop a player from copying moves from a chess engine. Reports and the admin fair-play review are still needed.
- A carefully made-up but legal bot game can still be accepted.
- There is no "forgot password" page yet.
