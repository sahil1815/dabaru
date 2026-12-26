const FEEDBACK_STORAGE_KEY = "dabaru_feedback_v1";

export interface FeedbackClientState {
  matchesSinceFeature: number;
  promptShown: boolean;
  submittedCount: number;
  lastSubmittedAt: number | null;
}

const DEFAULT_STATE: FeedbackClientState = {
  matchesSinceFeature: 0,
  promptShown: false,
  submittedCount: 0,
  lastSubmittedAt: null,
};

function writeState(next: FeedbackClientState): FeedbackClientState {
  if (typeof window === "undefined") return next;
  try {
    localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota or privacy mode errors
  }
  return next;
}

export function readFeedbackClientState(): FeedbackClientState {
  if (typeof window === "undefined") return { ...DEFAULT_STATE };
  try {
    const raw = localStorage.getItem(FEEDBACK_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<FeedbackClientState>;
    return {
      matchesSinceFeature:
        typeof parsed.matchesSinceFeature === "number" && Number.isFinite(parsed.matchesSinceFeature)
          ? Math.max(0, Math.floor(parsed.matchesSinceFeature))
          : 0,
      promptShown: Boolean(parsed.promptShown),
      submittedCount:
        typeof parsed.submittedCount === "number" && Number.isFinite(parsed.submittedCount)
          ? Math.max(0, Math.floor(parsed.submittedCount))
          : 0,
      lastSubmittedAt:
        typeof parsed.lastSubmittedAt === "number" && Number.isFinite(parsed.lastSubmittedAt)
          ? parsed.lastSubmittedAt
          : null,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function incrementMatchesSinceFeature(): FeedbackClientState {
  const current = readFeedbackClientState();
  return writeState({
    ...current,
    matchesSinceFeature: current.matchesSinceFeature + 1,
  });
}

export function markFeedbackPromptShown(): FeedbackClientState {
  const current = readFeedbackClientState();
  if (current.promptShown) return current;
  return writeState({
    ...current,
    promptShown: true,
  });
}

export function recordFeedbackSubmitted(): FeedbackClientState {
  const current = readFeedbackClientState();
  return writeState({
    ...current,
    promptShown: true,
    submittedCount: current.submittedCount + 1,
    lastSubmittedAt: Date.now(),
  });
}
