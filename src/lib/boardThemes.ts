"use client";

import { useCallback, useEffect, useState } from "react";

export type BoardThemeId = "green" | "walnut" | "slate" | "blue";

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  light: string;
  dark: string;
  hlLight: string;
  hlDark: string;
}

export const BOARD_THEME_IDS: readonly BoardThemeId[] = [
  "green",
  "walnut",
  "slate",
  "blue",
] as const;

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  green: {
    id: "green",
    name: "Classic Green",
    light: "#EEEED2",
    dark: "#769656",
    hlLight: "rgba(246, 246, 105, 0.72)",
    hlDark: "rgba(186, 202, 43, 0.78)",
  },
  walnut: {
    id: "walnut",
    name: "Walnut Wood",
    light: "#F0D9B5",
    dark: "#B58863",
    hlLight: "rgba(255, 224, 102, 0.68)",
    hlDark: "rgba(205, 165, 58, 0.74)",
  },
  slate: {
    id: "slate",
    name: "Midnight Slate",
    light: "#D8DEE9",
    dark: "#64748B",
    hlLight: "rgba(125, 211, 252, 0.56)",
    hlDark: "rgba(56, 189, 248, 0.55)",
  },
  blue: {
    id: "blue",
    name: "Tournament Blue",
    light: "#DEE3E6",
    dark: "#5D8AA8",
    hlLight: "rgba(250, 204, 21, 0.55)",
    hlDark: "rgba(234, 179, 8, 0.58)",
  },
};

const STORAGE_KEY = "dabaru_board_theme_v1";
const THEME_EVENT = "dabaru:board-theme";

function isBoardThemeId(val: unknown): val is BoardThemeId {
  return val === "green" || val === "walnut" || val === "slate" || val === "blue";
}

export function readBoardTheme(): BoardThemeId {
  if (typeof window === "undefined") return "green";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isBoardThemeId(raw) ? raw : "green";
  } catch {
    return "green";
  }
}

export function writeBoardTheme(id: BoardThemeId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // ignore storage failures
  }
  window.dispatchEvent(new CustomEvent<BoardThemeId>(THEME_EVENT, { detail: id }));
}

export function useBoardTheme(): [BoardThemeId, (id: BoardThemeId) => void] {
  const [themeId, setThemeId] = useState<BoardThemeId>("green");

  useEffect(() => {
    setThemeId(readBoardTheme());

    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<BoardThemeId>).detail;
      if (isBoardThemeId(detail)) setThemeId(detail);
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY && isBoardThemeId(ev.newValue)) {
        setThemeId(ev.newValue);
      }
    };

    window.addEventListener(THEME_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(THEME_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const update = useCallback((next: BoardThemeId) => {
    setThemeId(next);
    writeBoardTheme(next);
  }, []);

  return [themeId, update];
}
