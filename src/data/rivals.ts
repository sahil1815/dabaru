import { DISTRICTS, type District, getDistrictById } from "./districts";

const HANDLE_PREFIXES = [
  "Tanvir", "Rafiq", "Sadia", "Mehedi", "Nafis", "Tasnim", "Farhan", "Arafat",
  "Sajid", "Mitu", "Shakib", "Rifat", "Tahsin", "Nusrat", "Imran", "Sabbir",
  "Jubayer", "Anika", "Fahim", "Tarik", "Shafin", "Mim", "Adnan", "Mahadi",
  "Ashik", "Lamia", "Nayeem", "Rashed", "Sohan", "Zarin", "Kawsar", "Tania",
  "Hasib", "Arnob", "Samira", "Biplob", "Sumon", "Rony", "Piyas", "Nabil",
  "Tarek", "Shuvo", "Rakib", "Faisal", "Munna", "Babu", "Sadiq", "Dipu",
];

const CHESS_SUFFIXES = [
  "Knight", "Gambit", "Blitz", "Rook", "Dabaru", "Mate", "King", "Queen",
  "Fork", "Pin", "Tactics", "Pawn", "Bishop", "Master", "Tiger", "Shark",
  "Bullet", "Storm", "Pro", "BD", "GM", "Endgame", "Check", "Wizard",
];

const RIVAL_PRIORITY_DISTRICTS = [
  "dhaka", "chattogram", "noakhali", "barishal", "sylhet", "cumilla",
  "rajshahi", "khulna", "bogura", "rangpur", "mymensingh", "feni",
  "brahmanbaria", "jashore", "gazipur", "narayanganj", "coxs-bazar", "chandpur",
  "kushtia", "moulvibazar", "dinajpur", "tangail", "pabna", "habiganj",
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
  excludeDistrictId: string,
  targetElo: number,
  forcedZillaId?: string
): RivalProfile {
  let district: District;
  if (forcedZillaId && forcedZillaId !== excludeDistrictId) {
    district = getDistrictById(forcedZillaId);
  } else {
    const usePriority = Math.random() < 0.72;
    const pool = usePriority
      ? RIVAL_PRIORITY_DISTRICTS.filter((id) => id !== excludeDistrictId).map((id) =>
          getDistrictById(id)
        )
      : DISTRICTS.filter((d) => d.id !== excludeDistrictId);
    district = pool[Math.floor(Math.random() * pool.length)] ?? getDistrictById("noakhali");
  }

  const useRegional = Math.random() < 0.45;
  const name = useRegional
    ? `${district.name.replace(/[^A-Za-z]/g, "")}${CHESS_SUFFIXES[Math.floor(Math.random() * CHESS_SUFFIXES.length)]}${Math.floor(10 + Math.random() * 89)}`
    : `${HANDLE_PREFIXES[Math.floor(Math.random() * HANDLE_PREFIXES.length)]}_${district.code}${Math.floor(10 + Math.random() * 89)}`;

  // Keep rival close to player's rating so matches feel tense and fair
  const delta = Math.round((Math.random() * 2 - 1) * 110);
  const elo = Math.max(850, Math.min(2000, targetElo + delta));
  const streak = Math.random() < 0.35 ? Math.floor(2 + Math.random() * 4) : 0;

  return {
    id: `ai-${district.id}-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    nickname: name,
    zillaId: district.id,
    zillaName: district.name,
    zillaBnName: district.bnName,
    zillaCode: district.code,
    elo,
    streak,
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
