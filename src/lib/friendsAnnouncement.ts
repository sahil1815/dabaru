// One-time Friends & Live Status feature announcement popup flag
const STORAGE_KEY = "dabaru_friends_announce_v1";

export function hasSeenFriendsAnnouncement(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markFriendsAnnouncementSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // ignore storage errors in private browsing
  }
}
