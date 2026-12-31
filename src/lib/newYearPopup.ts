// 7-day New Year 2027 (BST / UTC+6) UI feedback popup window & one-time visitor flag
export const NEW_YEAR_2027_START_MS = Date.parse("2027-01-01T00:00:00+06:00");
export const NEW_YEAR_2027_END_MS = Date.parse("2027-01-08T00:00:00+06:00");

const STORAGE_KEY = "dabaru_ny2027_ui_feedback_seen_v1";

export function isNewYear2027WindowActive(now: number = Date.now()): boolean {
  return now >= NEW_YEAR_2027_START_MS && now < NEW_YEAR_2027_END_MS;
}

export function hasSeenNewYear2027Popup(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markNewYear2027PopupSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // ignore storage errors in private browsing
  }
}
