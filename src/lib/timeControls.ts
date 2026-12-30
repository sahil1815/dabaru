export type TimeControlId = "1+0" | "2+1" | "3+0" | "3+2" | "5+0" | "10+0";

export const TIME_CONTROL_IDS: readonly TimeControlId[] = [
  "1+0",
  "2+1",
  "3+0",
  "3+2",
  "5+0",
  "10+0",
] as const;

export interface TimeControlConfig {
  id: TimeControlId;
  label: string;
  bnLabel: string;
  minutes: number;
  shortLabel: string;
  fullLabel: string;
  tagline: string;
  initialMs: number;
  incrementMs: number;
  modeName: "Bullet" | "Blitz" | "Rapid";
  category: "bullet" | "blitz" | "rapid";
}

export const TIME_CONTROLS: Record<TimeControlId, TimeControlConfig> = {
  "1+0": {
    id: "1+0",
    label: "1+0",
    bnLabel: "১+০ বুলেট",
    minutes: 1,
    shortLabel: "1 min",
    fullLabel: "1 Minute",
    tagline: "Lightning-fast",
    initialMs: 60_000,
    incrementMs: 0,
    modeName: "Bullet",
    category: "bullet",
  },
  "2+1": {
    id: "2+1",
    label: "2+1",
    bnLabel: "২+১ বুলেট",
    minutes: 2,
    shortLabel: "2+1",
    fullLabel: "2 min + 1s",
    tagline: "Bullet +1s/move",
    initialMs: 120_000,
    incrementMs: 1_000,
    modeName: "Bullet",
    category: "bullet",
  },
  "3+0": {
    id: "3+0",
    label: "3+0",
    bnLabel: "৩+০ ব্লিটজ",
    minutes: 3,
    shortLabel: "3 min",
    fullLabel: "3 Minutes",
    tagline: "Fast & tactical",
    initialMs: 180_000,
    incrementMs: 0,
    modeName: "Blitz",
    category: "blitz",
  },
  "3+2": {
    id: "3+2",
    label: "3+2",
    bnLabel: "৩+২ ব্লিটজ",
    minutes: 3,
    shortLabel: "3+2",
    fullLabel: "3 min + 2s",
    tagline: "Blitz +2s/move",
    initialMs: 180_000,
    incrementMs: 2_000,
    modeName: "Blitz",
    category: "blitz",
  },
  "5+0": {
    id: "5+0",
    label: "5+0",
    bnLabel: "৫+০ ব্লিটজ",
    minutes: 5,
    shortLabel: "5 min",
    fullLabel: "5 Minutes",
    tagline: "Classic blitz",
    initialMs: 300_000,
    incrementMs: 0,
    modeName: "Blitz",
    category: "blitz",
  },
  "10+0": {
    id: "10+0",
    label: "10+0",
    bnLabel: "১০+০ র‍্যাপিড",
    minutes: 10,
    shortLabel: "10 min",
    fullLabel: "10 Minutes",
    tagline: "Calm & deep",
    initialMs: 600_000,
    incrementMs: 0,
    modeName: "Rapid",
    category: "rapid",
  },
};

export function normalizeTimeControl(
  raw: unknown,
  fallback: TimeControlId = "1+0"
): TimeControlId {
  if (
    raw === "1+0" ||
    raw === "2+1" ||
    raw === "3+0" ||
    raw === "3+2" ||
    raw === "5+0" ||
    raw === "10+0"
  ) {
    return raw;
  }
  return fallback;
}

export type QueueTimeControl = TimeControlId | "any";
export const DEFAULT_ANY_FALLBACK_TC: TimeControlId = "3+0";

export function normalizeQueueTimeControl(
  raw: unknown,
  fallback: TimeControlId = "1+0"
): QueueTimeControl {
  if (raw === "any") return "any";
  return normalizeTimeControl(raw, fallback);
}

export function getTimeControlInitialMs(raw: unknown): number {
  return TIME_CONTROLS[normalizeTimeControl(raw)].initialMs;
}

export function getTimeControlIncrementMs(raw: unknown): number {
  return TIME_CONTROLS[normalizeTimeControl(raw)].incrementMs;
}
