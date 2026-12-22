import { DabaruProvider } from "@/lib/leaderboardStore";
import { GameArena } from "@/components/game/GameArena";

export default function HomePage() {
  return (
    <DabaruProvider>
      <GameArena />
    </DabaruProvider>
  );
}
