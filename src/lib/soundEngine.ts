// Hybrid chess sound engine:
// 1) Primary: zero-latency CC0 1.0 real acoustic wood samples in /sounds/*.mp3
//    decoded into Web Audio AudioBuffers with subtle organic pitch variation.
// 2) Fallback & UI cues: refined dry-wood acoustic synthesis & subtle warm chimes.
// Includes global user-gesture unlock (iOS/Chrome safe), async suspended-context handling,
// theme switching ("wood" | "soft"), mute sync events, and a DynamicsCompressorNode master bus.

import { useCallback, useEffect, useState } from "react";

export type ChessSound =
  | "move"
  | "capture"
  | "castle"
  | "check"
  | "promote"
  | "gameStart"
  | "lowTime"
  | "victory"
  | "defeat"
  | "draw";

export type SoundThemeId = "wood" | "soft";

export const SOUND_THEME_IDS: readonly SoundThemeId[] = ["wood", "soft"] as const;

const MUTE_KEY = "dabaru_muted";
const THEME_KEY = "dabaru_sound_theme_v1";
const SOUND_EVENT = "dabaru:sound-change";

type SampleKey = "move" | "capture" | "castle" | "check" | "lowTime";

const SAMPLE_URLS: Record<SampleKey, string> = {
  move: "/sounds/move.mp3",
  capture: "/sounds/capture.mp3",
  castle: "/sounds/castle.mp3",
  check: "/sounds/check.mp3",
  lowTime: "/sounds/low-time.mp3",
};

const SAMPLE_KEYS = Object.keys(SAMPLE_URLS) as SampleKey[];

function isSoundThemeId(val: unknown): val is SoundThemeId {
  return val === "wood" || val === "soft";
}

function emitSoundChange(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SOUND_EVENT));
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: DynamicsCompressorNode | null = null;
  private muted = false;
  private theme: SoundThemeId = "wood";
  private initialized = false;
  private unlockInstalled = false;
  private unlocked = false;
  private cachedWoodNoise: AudioBuffer | null = null;

  private rawSampleData = new Map<SampleKey, ArrayBuffer>();
  private decodedSamples = new Map<SampleKey, AudioBuffer>();
  private fetchPromises = new Map<SampleKey, Promise<void>>();
  private decodePromises = new Map<SampleKey, Promise<void>>();

  private hydratePrefs(): void {
    if (typeof window === "undefined" || this.initialized) return;
    this.initialized = true;
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      this.muted = false;
    }
    try {
      const storedTheme = localStorage.getItem(THEME_KEY);
      this.theme = isSoundThemeId(storedTheme) ? storedTheme : "wood";
    } catch {
      this.theme = "wood";
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    this.hydratePrefs();
    if (!this.ctx) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
      try {
        this.master = this.ctx.createDynamicsCompressor();
        this.master.threshold.setValueAtTime(-14, this.ctx.currentTime);
        this.master.knee.setValueAtTime(16, this.ctx.currentTime);
        this.master.ratio.setValueAtTime(3.5, this.ctx.currentTime);
        this.master.attack.setValueAtTime(0.002, this.ctx.currentTime);
        this.master.release.setValueAtTime(0.12, this.ctx.currentTime);
        this.master.connect(this.ctx.destination);
      } catch {
        this.master = null;
      }
    }
    return this.ctx;
  }

  private getOutput(ctx: AudioContext): AudioNode {
    return this.master ?? ctx.destination;
  }

  private ensureSampleFetched(key: SampleKey): Promise<void> {
    if (this.decodedSamples.has(key) || this.rawSampleData.has(key)) {
      return Promise.resolve();
    }
    const existing = this.fetchPromises.get(key);
    if (existing) return existing;

    const promise = fetch(SAMPLE_URLS[key], { cache: "force-cache" })
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        if (buf && buf.byteLength > 0) {
          this.rawSampleData.set(key, buf);
        }
      })
      .catch(() => {
        // silently fall back to procedural dry-wood synthesis
      })
      .finally(() => {
        this.fetchPromises.delete(key);
      });

    this.fetchPromises.set(key, promise);
    return promise;
  }

  private ensureSampleDecoded(ctx: AudioContext, key: SampleKey): void {
    if (this.decodedSamples.has(key) || this.decodePromises.has(key)) return;
    const raw = this.rawSampleData.get(key);
    if (!raw) {
      void this.ensureSampleFetched(key).then(() => {
        if (this.rawSampleData.has(key) && this.ctx) {
          this.ensureSampleDecoded(this.ctx, key);
        }
      });
      return;
    }

    const promise = ctx
      .decodeAudioData(raw.slice(0))
      .then((decoded) => {
        this.decodedSamples.set(key, decoded);
      })
      .catch(() => {
        // keep raw data cleared so fallback handles decoding incompatibility
        this.rawSampleData.delete(key);
      })
      .finally(() => {
        this.decodePromises.delete(key);
      });

    this.decodePromises.set(key, promise);
  }

  public preload(): void {
    if (typeof window === "undefined") return;
    for (const key of SAMPLE_KEYS) {
      void this.ensureSampleFetched(key).then(() => {
        if (this.ctx) {
          this.ensureSampleDecoded(this.ctx, key);
        }
      });
    }
  }

  public unlock(): void {
    try {
      const ctx = this.ensureContext();
      this.preload();
      if (!ctx) return;
      if (this.unlocked && ctx.state === "running") return;
      if (ctx.state === "suspended") {
        ctx
          .resume()
          .then(() => {
            if (ctx.state === "running") this.unlocked = true;
          })
          .catch(() => {});
      }
      if (!this.unlocked) {
        // Silent 1-sample buffer reliably unlocks iOS Safari Web Audio once
        const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
        if (ctx.state === "running") {
          this.unlocked = true;
        }
      }
    } catch {
      // ignore (e.g., Brave Shields strict audio fingerprinting)
    }
  }

  public installGlobalUnlock(): void {
    if (typeof window === "undefined" || this.unlockInstalled) return;
    this.unlockInstalled = true;
    const onGesture = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === "running") {
        window.removeEventListener("pointerdown", onGesture, true);
        window.removeEventListener("keydown", onGesture, true);
      }
    };
    window.addEventListener("pointerdown", onGesture, true);
    window.addEventListener("keydown", onGesture, true);
  }

  public isMuted(): boolean {
    this.hydratePrefs();
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.hydratePrefs();
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch {
      // ignore storage failure
    }
    if (!muted) this.preload();
    emitSoundChange();
  }

  public toggleMute(): boolean {
    const next = !this.isMuted();
    this.setMuted(next);
    if (!next) this.unlock();
    return next;
  }

  public getTheme(): SoundThemeId {
    this.hydratePrefs();
    return this.theme;
  }

  public setTheme(theme: SoundThemeId): void {
    this.hydratePrefs();
    const safeTheme: SoundThemeId = isSoundThemeId(theme) ? theme : "wood";
    this.theme = safeTheme;
    try {
      localStorage.setItem(THEME_KEY, safeTheme);
    } catch {
      // ignore storage failure
    }
    emitSoundChange();
  }

  private playBuffer(
    ctx: AudioContext,
    key: SampleKey,
    gainScale = 1.0,
    variation = 0
  ): boolean {
    const buffer = this.decodedSamples.get(key);
    if (!buffer) {
      this.ensureSampleDecoded(ctx, key);
      return false;
    }

    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      if (variation > 0) {
        src.playbackRate.value = 1 + (Math.random() * 2 - 1) * variation;
      }

      const gain = ctx.createGain();
      const isSoft = this.theme === "soft";
      gain.gain.value = (isSoft ? 0.55 : 0.95) * gainScale;

      if (isSoft) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(1450, ctx.currentTime);
        filter.Q.setValueAtTime(0.6, ctx.currentTime);
        src.connect(filter);
        filter.connect(gain);
      } else {
        src.connect(gain);
      }

      gain.connect(this.getOutput(ctx));
      src.start(ctx.currentTime);
      return true;
    } catch {
      return false;
    }
  }

  private getWoodNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    if (this.cachedWoodNoise && this.cachedWoodNoise.sampleRate === sampleRate) {
      return this.cachedWoodNoise;
    }
    const bufferSize = Math.max(1, Math.floor(sampleRate * 0.018));
    const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.18));
    }
    this.cachedWoodNoise = buffer;
    return buffer;
  }

  // Tight, dry wooden knock fallback (28ms damped resonance, zero hollow pitch sweep)
  private playDryWoodFallback(
    ctx: AudioContext,
    time: number,
    pitch = 165,
    gainPeak = 0.34,
    duration = 0.028
  ): void {
    const isSoft = this.theme === "soft";
    const scaledGain = gainPeak * (isSoft ? 0.58 : 1);
    const out = this.getOutput(ctx);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(pitch, time);
    osc.frequency.exponentialRampToValueAtTime(Math.max(58, pitch * 0.44), time + duration);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(scaledGain, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(gain);
    gain.connect(out);
    osc.start(time);
    osc.stop(time + duration + 0.008);

    try {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getWoodNoiseBuffer(ctx);

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(isSoft ? 720 : 950, time);
      filter.Q.setValueAtTime(2.0, time);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(scaledGain * 0.65, time);
      nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.018);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(out);
      noise.start(time);
    } catch {
      // wood body already played
    }
  }

  private playWarmTone(
    ctx: AudioContext,
    time: number,
    freq: number,
    duration: number,
    gainPeak = 0.14,
    cutoff = 1900
  ): void {
    const isSoft = this.theme === "soft";
    const scaledGain = gainPeak * (isSoft ? 0.6 : 1);
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, time);

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(isSoft ? Math.min(1300, cutoff) : cutoff, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(scaledGain, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutput(ctx));
    osc.start(time);
    osc.stop(time + duration + 0.025);
  }

  private dispatch(ctx: AudioContext, sound: ChessSound): void {
    try {
      const t = ctx.currentTime;

      switch (sound) {
        case "move":
          if (!this.playBuffer(ctx, "move", 1.0, 0.02)) {
            this.playDryWoodFallback(ctx, t, 165, 0.32, 0.028);
          }
          break;
        case "capture":
          if (!this.playBuffer(ctx, "capture", 1.0, 0.02)) {
            this.playDryWoodFallback(ctx, t, 132, 0.42, 0.034);
            this.playDryWoodFallback(ctx, t + 0.018, 220, 0.24, 0.022);
          }
          break;
        case "castle":
          if (!this.playBuffer(ctx, "castle", 1.0, 0)) {
            this.playDryWoodFallback(ctx, t, 158, 0.3, 0.028);
            this.playDryWoodFallback(ctx, t + 0.105, 182, 0.34, 0.028);
          }
          break;
        case "check":
          if (!this.playBuffer(ctx, "check", 1.0, 0)) {
            this.playDryWoodFallback(ctx, t, 145, 0.38, 0.032);
            this.playWarmTone(ctx, t + 0.01, 587.33, 0.14, 0.14, 2400);
            this.playWarmTone(ctx, t + 0.01, 880.0, 0.11, 0.09, 2600);
          }
          break;
        case "promote":
          if (!this.playBuffer(ctx, "move", 0.95, 0.015)) {
            this.playDryWoodFallback(ctx, t, 175, 0.3, 0.028);
          }
          // Subtle 2-note warm chord shimmer (no retro arpeggio)
          this.playWarmTone(ctx, t + 0.03, 523.25, 0.22, 0.11, 1800);
          this.playWarmTone(ctx, t + 0.075, 659.25, 0.28, 0.12, 2000);
          break;
        case "gameStart":
          // Subtle wooden-marimba 2-note cue
          this.playWarmTone(ctx, t, 392.0, 0.16, 0.11, 1500);
          this.playWarmTone(ctx, t + 0.085, 523.25, 0.22, 0.12, 1650);
          break;
        case "lowTime":
          if (!this.playBuffer(ctx, "lowTime", 1.0, 0)) {
            this.playDryWoodFallback(ctx, t, 290, 0.14, 0.018);
          }
          break;
        case "victory":
          // Clean modern 3-note warm ascending chord
          this.playWarmTone(ctx, t, 440.0, 0.24, 0.12, 1800);
          this.playWarmTone(ctx, t + 0.085, 554.37, 0.28, 0.12, 1900);
          this.playWarmTone(ctx, t + 0.17, 659.25, 0.42, 0.14, 2100);
          this.playWarmTone(ctx, t + 0.17, 440.0, 0.42, 0.07, 1400);
          break;
        case "defeat":
          // Understated calm 2-note descending chord
          this.playWarmTone(ctx, t, 349.23, 0.26, 0.11, 1400);
          this.playWarmTone(ctx, t + 0.14, 293.66, 0.42, 0.12, 1250);
          break;
        case "draw":
          // Subtle neutral warm interval
          this.playWarmTone(ctx, t, 392.0, 0.24, 0.09, 1500);
          this.playWarmTone(ctx, t + 0.12, 440.0, 0.32, 0.09, 1500);
          break;
      }
    } catch {
      // never interrupt gameplay on Web Audio errors
    }
  }

  public play(sound: ChessSound): void {
    if (this.isMuted()) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === "suspended") {
        ctx
          .resume()
          .then(() => this.dispatch(ctx, sound))
          .catch(() => {});
        return;
      }
      this.dispatch(ctx, sound);
    } catch {
      // ignore Web Audio failure
    }
  }
}

export const soundEngine = new SoundEngine();

export function useSoundSettings(): {
  theme: SoundThemeId;
  muted: boolean;
  setTheme: (theme: SoundThemeId) => void;
  setMuted: (muted: boolean) => void;
} {
  const [theme, setThemeState] = useState<SoundThemeId>("wood");
  const [muted, setMutedState] = useState(false);

  useEffect(() => {
    const sync = () => {
      setThemeState(soundEngine.getTheme());
      setMutedState(soundEngine.isMuted());
    };
    sync();

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === MUTE_KEY || ev.key === THEME_KEY) {
        sync();
      }
    };

    window.addEventListener(SOUND_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SOUND_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setTheme = useCallback((next: SoundThemeId) => {
    soundEngine.setTheme(next);
  }, []);

  const setMuted = useCallback((next: boolean) => {
    soundEngine.setMuted(next);
  }, []);

  return { theme, muted, setTheme, setMuted };
}
