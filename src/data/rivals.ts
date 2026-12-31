import { INITIAL_AI_RATING, MAX_AI_RATING, MIN_AI_RATING } from "@/lib/elo";

export const AI_OPPONENT_ZILLA_ID = "ai";

const AI_BOT_PREFIXES = [
  "DabaruAI", "BlitzBot", "BulletAI", "GambitBot", "TacticsAI",
  "KnightBot", "RookAI", "MasterBot", "EndgameAI", "CheckmateBot",
];

export function isAiBotName(name: string): boolean {
  return AI_BOT_PREFIXES.some((p) => name.startsWith(p) && /^\d{2}$/.test(name.slice(p.length)));
}

const CHESS_SUFFIXES = [
  "Knight", "Gambit", "Blitz", "Rook", "Dabaru", "Mate", "King", "Queen",
  "Fork", "Pin", "Tactics", "Pawn", "Bishop", "Master", "Tiger", "Shark",
  "Bullet", "Storm", "Pro", "BD", "GM", "Endgame", "Check", "Wizard",
];

export interface ReactionChip {
  id: string;
  label: string;
  shortLabel: string;
  category: "praise" | "shock" | "hype" | "gg" | "hurry" | "mate";
}

export const REACTION_CHIPS: ReactionChip[] = [
  { id: "darun", label: "Darun chaal! 👏", shortLabel: "Darun!", category: "praise" },
  { id: "kikorlen", label: "Ki korlen bhai?! 😱", shortLabel: "Ki korlen?!", category: "shock" },
  { id: "watchout", label: "Watch out! 🔥", shortLabel: "Watch out!", category: "hype" },
  { id: "gg", label: "Good game 🤝", shortLabel: "GG!", category: "gg" },
  { id: "fast", label: "Aro fast khelen! ⚡", shortLabel: "Fast!", category: "hurry" },
  { id: "mate", label: "Checkmate আসছে! 👑", shortLabel: "Mate!", category: "mate" },
];

export function generateDefaultHandle(districtName: string): string {
  const clean = districtName.replace(/[^A-Za-z]/g, "");
  const suffix = CHESS_SUFFIXES[Math.floor(Math.random() * CHESS_SUFFIXES.length)];
  const num = Math.floor(10 + Math.random() * 89);
  return `${clean}${suffix}${num}`;
}

export interface RivalProfile {
  id: string;
  nickname: string;
  zillaId: string;
  zillaName: string;
  zillaBnName: string;
  zillaCode: string;
  elo: number;
  streak: number;
  isAI: true;
}

export function pickRivalForMatch(
  _excludeDistrictId: string,
  aiRating: number = INITIAL_AI_RATING
): RivalProfile {
  const prefix = AI_BOT_PREFIXES[Math.floor(Math.random() * AI_BOT_PREFIXES.length)];
  const name = `${prefix}${Math.floor(10 + Math.random() * 89)}`;

  // Use exact progressive per-player AI ladder rating (starts at 350; win->500/+100; loss->-50)
  const elo = Math.max(MIN_AI_RATING, Math.min(MAX_AI_RATING, Math.round(aiRating)));

  return {
    id: `ai-bot-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    nickname: name,
    zillaId: AI_OPPONENT_ZILLA_ID,
    zillaName: "AI Opponent",
    zillaBnName: "এআই বট",
    zillaCode: "AI",
    elo,
    streak: 0,
    isAI: true,
  };
}

export function pickContextualAIReaction(
  event: "opening" | "capture" | "check" | "playerBlunder" | "aiLosing" | "aiWinning" | "lowTime" | "endgame"
): ReactionChip | null {
  const roll = Math.random();
  switch (event) {
    case "check":
      return roll < 0.42 ? REACTION_CHIPS[2] : null; // Watch out!
    case "capture":
      return roll < 0.22 ? REACTION_CHIPS[1] : null; // Ki korlen bhai?!
    case "playerBlunder":
      return roll < 0.55 ? REACTION_CHIPS[1] : null;
    case "aiLosing":
      return roll < 0.4 ? REACTION_CHIPS[0] : null; // Darun chaal!
    case "aiWinning":
      return roll < 0.38 ? REACTION_CHIPS[5] : null; // Checkmate আসছে!
    case "lowTime":
      return roll < 0.5 ? REACTION_CHIPS[4] : null; // Aro fast khelen!
    case "endgame":
      return roll < 0.45 ? REACTION_CHIPS[3] : null; // GG
    case "opening":
      return roll < 0.28 ? REACTION_CHIPS[3] : null;
    default:
      return null;
  }
}

export interface TickerItem {
  id: string;
  text: string;
  type: "overtake" | "streak" | "upset" | "match" | "milestone";
  timestamp: number;
}

export const INITIAL_TICKER_ITEMS: TickerItem[] = [
  { id: "t1", text: "🚨 Noakhali just passed Barishal for #5 in 64-Zilla Standings!", type: "overtake", timestamp: Date.now() - 45000 },
  { id: "t2", text: "🔥 DhakaKnight99 won a 4-game Bullet streak for Dhaka (+48 ELO today)!", type: "streak", timestamp: Date.now() - 120000 },
  { id: "t3", text: "⚔️ Sylhet vs Cumilla derby heating up — only 7 ELO apart!", type: "upset", timestamp: Date.now() - 190000 },
  { id: "t4", text: "🏆 Chattogram closes the gap on #1 Dhaka — now within 12 ELO!", type: "milestone", timestamp: Date.now() - 260000 },
  { id: "t5", text: "💥 Rajshahi upset Khulna in a 1+0 Bullet flag battle!", type: "upset", timestamp: Date.now() - 340000 },
  { id: "t6", text: "🔥 Bogura climbed 2 spots after 5 straight Blitz victories!", type: "overtake", timestamp: Date.now() - 410000 },
  { id: "t7", text: "🎯 Cox's Bazar squad just crossed 470 total wins on Dabaru!", type: "milestone", timestamp: Date.now() - 490000 },
];
