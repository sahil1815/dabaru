// Procedural Web Audio API chess sound effects inspired by Chess.com's crisp wood & slate acoustics.

export type ChessSound =
  | "move"
  | "capture"
  | "castle"
  | "check"
  | "promote"
  | "gameStart"
  | "lowTime"
  | "victory"
  | "defeat";

const MUTE_KEY = "dabaru_muted";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private initialized = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.initialized) {
      this.initialized = true;
      try {
        this.muted = localStorage.getItem(MUTE_KEY) === "1";
      } catch {
        this.muted = false;
      }
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public isMuted(): boolean {
    if (typeof window !== "undefined" && !this.initialized) {
      this.initialized = true;
      try {
        this.muted = localStorage.getItem(MUTE_KEY) === "1";
      } catch {
        this.muted = false;
      }
    }
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.initialized = true;
    try {
      localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch {
      // ignore storage failure
    }
  }

  public toggleMute(): boolean {
    const next = !this.isMuted();
    this.setMuted(next);
    return next;
  }

  private playWoodTap(ctx: AudioContext, time: number, pitch = 210, gainPeak = 0.28, duration = 0.065) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, time);
    osc.frequency.exponentialRampToValueAtTime(Math.max(55, pitch * 0.38), time + duration);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(gainPeak, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + duration + 0.01);

    // Subtle crisp click transient
    const bufferSize = Math.floor(ctx.sampleRate * 0.025);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.18));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1400, time);
    filter.Q.setValueAtTime(1.4, time);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(gainPeak * 0.5, time);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.025);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(time);
  }

  private playTone(
    ctx: AudioContext,
    time: number,
    freq: number,
    duration: number,
    type: OscillatorType = "sine",
    gainPeak = 0.14
  ) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(gainPeak, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  public play(sound: ChessSound): void {
    if (this.isMuted()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    switch (sound) {
      case "move":
        this.playWoodTap(ctx, t, 225, 0.25, 0.06);
        break;
      case "capture":
        this.playWoodTap(ctx, t, 165, 0.36, 0.09);
        this.playWoodTap(ctx, t + 0.018, 310, 0.16, 0.045);
        break;
      case "castle":
        this.playWoodTap(ctx, t, 210, 0.24, 0.06);
        this.playWoodTap(ctx, t + 0.11, 255, 0.28, 0.065);
        break;
      case "check":
        this.playWoodTap(ctx, t, 240, 0.25, 0.06);
        this.playTone(ctx, t + 0.02, 587.33, 0.16, "triangle", 0.14);
        this.playTone(ctx, t + 0.09, 440, 0.18, "sine", 0.1);
        break;
      case "promote":
        this.playWoodTap(ctx, t, 260, 0.24, 0.06);
        this.playTone(ctx, t + 0.04, 523.25, 0.12, "triangle", 0.12);
        this.playTone(ctx, t + 0.11, 659.25, 0.14, "triangle", 0.13);
        this.playTone(ctx, t + 0.18, 783.99, 0.22, "triangle", 0.15);
        break;
      case "gameStart":
        this.playTone(ctx, t, 392.0, 0.11, "triangle", 0.14);
        this.playTone(ctx, t + 0.09, 523.25, 0.18, "triangle", 0.16);
        break;
      case "lowTime":
        this.playTone(ctx, t, 880, 0.045, "square", 0.045);
        break;
      case "victory":
        this.playTone(ctx, t, 523.25, 0.14, "triangle", 0.15);
        this.playTone(ctx, t + 0.1, 659.25, 0.14, "triangle", 0.15);
        this.playTone(ctx, t + 0.2, 783.99, 0.18, "triangle", 0.16);
        this.playTone(ctx, t + 0.32, 1046.5, 0.38, "triangle", 0.18);
        break;
      case "defeat":
        this.playTone(ctx, t, 392.0, 0.18, "triangle", 0.13);
        this.playTone(ctx, t + 0.14, 349.23, 0.2, "triangle", 0.12);
        this.playTone(ctx, t + 0.29, 293.66, 0.38, "triangle", 0.12);
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
