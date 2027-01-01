import { DISTRICTS } from "@/data/districts";
import { INITIAL_AI_RATING, MAX_AI_RATING, MIN_AI_RATING } from "@/lib/elo";

export const AI_OPPONENT_ZILLA_ID = "ai";

// Kept for backward-compatible server validation of in-flight legacy matches
const LEGACY_AI_BOT_PREFIXES = [
  "DabaruAI", "BlitzBot", "BulletAI", "GambitBot", "TacticsAI",
  "KnightBot", "RookAI", "MasterBot", "EndgameAI", "CheckmateBot",
];

// Rating-tiered chess personas (no redundant "AI"/"Bot" suffix or random numbers)
export const AI_PERSONA_TIERS = {
  warmup: ["Chaalbaaz", "BhorerChaal", "PawnWalker", "QuietRook", "OpeningScout", "PadmaPawn"],
  club: ["SilentFork", "PadmaBlitz", "IronBishop", "BengalKnight", "RoyalGambit", "TacticalTiger"],
  sharp: ["Kistimaat", "ShadowCastle", "VelvetCheck", "StormRook", "CrimsonQueen", "MidnightPin"],
  master: ["ShatranjSage", "CrownBreaker", "ObsidianKing", "GrandTempo", "ApexKnight", "VajraMaster"],
} as const;

export const ALL_AI_PERSONA_NAMES: readonly string[] = [
  ...AI_PERSONA_TIERS.warmup,
  ...AI_PERSONA_TIERS.club,
  ...AI_PERSONA_TIERS.sharp,
  ...AI_PERSONA_TIERS.master,
];

const AI_PERSONA_SET = new Set<string>(ALL_AI_PERSONA_NAMES);

let lastPickedAiName = "";

export function isAiBotName(name: string): boolean {
  if (AI_PERSONA_SET.has(name)) return true;
  return LEGACY_AI_BOT_PREFIXES.some(
    (p) => name.startsWith(p) && /^\d{2}$/.test(name.slice(p.length))
  );
}

const HANDLE_ADJECTIVES = [
  "Swift", "Silent", "Sharp", "Royal", "Bold", "Neon", "Dark", "Gold",
  "Storm", "Iron", "Frost", "Blaze", "Prime", "Rapid", "Clever", "Grand",
  "Noble", "Velvet",
];

const HANDLE_NOUNS = [
  "Knight", "Gambit", "Blitz", "Rook", "King", "Queen", "Bishop", "Tiger",
  "Ace", "Hawk", "Viper", "Shadow", "Spark", "Legend", "Striker", "Wizard",
  "Crown", "Tempo", "Hunter", "Falcon",
];

const DISTRICT_CODE_BY_KEY = new Map<string, string>();
for (const d of DISTRICTS) {
  DISTRICT_CODE_BY_KEY.set(d.id.toLowerCase(), d.code);
  DISTRICT_CODE_BY_KEY.set(d.name.toLowerCase(), d.code);
  DISTRICT_CODE_BY_KEY.set(d.name.replace(/[^A-Za-z]/g, "").toLowerCase(), d.code);
}

function lookupDistrictCode(districtName: string): string | undefined {
  const trimmed = districtName.trim().toLowerCase();
  if (!trimmed) return undefined;
  return (
    DISTRICT_CODE_BY_KEY.get(trimmed) ??
    DISTRICT_CODE_BY_KEY.get(trimmed.replace(/[^a-z]/g, ""))
  );
}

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

export function generateDefaultHandle(districtName: string, widerDigits = false): string {
  const clean = districtName.replace(/[^A-Za-z]/g, "");
  const adj = HANDLE_ADJECTIVES[Math.floor(Math.random() * HANDLE_ADJECTIVES.length)];
  const noun = HANDLE_NOUNS[Math.floor(Math.random() * HANDLE_NOUNS.length)];
  const digits = widerDigits
    ? Math.floor(100 + Math.random() * 8999)
    : Math.floor(10 + Math.random() * 89);

  if (clean.length >= 3 && clean.length <= 8) {
    if (Math.random() < 0.6) {
      return `${clean}${noun}${digits}`.slice(0, 22);
    }
    return `${adj}${noun}${digits}`.slice(0, 22);
  }

  const code = lookupDistrictCode(districtName);
  if (code && Math.random() < 0.45) {
    return `${code}_${noun}${digits}`.slice(0, 22);
  }
  return `${adj}${noun}${digits}`.slice(0, 22);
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
  // Use exact progressive per-player AI ladder rating (starts at 350; win->500/+100; loss->-50)
  const elo = Math.max(MIN_AI_RATING, Math.min(MAX_AI_RATING, Math.round(aiRating)));

  const tierPool: readonly string[] =
    elo <= 600
      ? AI_PERSONA_TIERS.warmup
      : elo <= 1100
        ? AI_PERSONA_TIERS.club
        : elo <= 1600
          ? AI_PERSONA_TIERS.sharp
          : AI_PERSONA_TIERS.master;

  const candidates =
    tierPool.length > 1 ? tierPool.filter((n) => n !== lastPickedAiName) : tierPool;
  const name = candidates[Math.floor(Math.random() * candidates.length)];
  lastPickedAiName = name;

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
