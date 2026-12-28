// Procedural Web Audio API chess sound engine inspired by Chess.com's crisp wood & celebratory acoustics.
// Includes global user-gesture unlock (iOS/Chrome safe), async suspended-context handling,
// and a DynamicsCompressorNode master bus for warm, consistent loudness.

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

const MUTE_KEY = "dabaru_muted";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: DynamicsCompressorNode | null = null;
  private muted = false;
  private initialized = false;
  private unlockInstalled = false;
  private unlocked = false;
  private cachedWoodNoise: AudioBuffer | null = null;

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
        this.master.threshold.setValueAtTime(-16, this.ctx.currentTime);
        this.master.knee.setValueAtTime(18, this.ctx.currentTime);
        this.master.ratio.setValueAtTime(4, this.ctx.currentTime);
        this.master.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.master.release.setValueAtTime(0.15, this.ctx.currentTime);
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

  public unlock(): void {
    try {
      const ctx = this.ensureContext();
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
    if (!next) this.unlock();
    return next;
  }

  private getWoodNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    if (this.cachedWoodNoise && this.cachedWoodNoise.sampleRate === sampleRate) {
      return this.cachedWoodNoise;
    }
    const bufferSize = Math.max(1, Math.floor(sampleRate * 0.028));
    const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.2));
    }
    this.cachedWoodNoise = buffer;
    return buffer;
  }

  private playWoodTap(ctx: AudioContext, time: number, pitch = 210, gainPeak = 0.36, duration = 0.075) {
    const out = this.getOutput(ctx);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, time);
    osc.frequency.exponentialRampToValueAtTime(Math.max(52, pitch * 0.36), time + duration);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(gainPeak, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(gain);
    gain.connect(out);
    osc.start(time);
    osc.stop(time + duration + 0.015);

    // Subtle crisp wooden click transient (reuses cached buffer; guarded against Brave Shields)
    try {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getWoodNoiseBuffer(ctx);

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1500, time);
      filter.Q.setValueAtTime(1.5, time);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(gainPeak * 0.55, time);
      nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.028);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(out);
      noise.start(time);
    } catch {
      // main wood tap tone already played; skip noise transient safely
    }
  }

  private playTone(
    ctx: AudioContext,
    time: number,
    freq: number,
    duration: number,
    type: OscillatorType = "triangle",
    gainPeak = 0.2
  ) {
    const out = this.getOutput(ctx);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(gainPeak, time + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    osc.connect(gain);
    gain.connect(out);
    osc.start(time);
    osc.stop(time + duration + 0.03);
  }

  private dispatch(ctx: AudioContext, sound: ChessSound): void {
    try {
      const t = ctx.currentTime;

      switch (sound) {
      case "move":
        this.playWoodTap(ctx, t, 225, 0.34, 0.068);
        break;
      case "capture":
        this.playWoodTap(ctx, t, 150, 0.46, 0.095);
        this.playWoodTap(ctx, t + 0.022, 320, 0.24, 0.055);
        break;
      case "castle":
        this.playWoodTap(ctx, t, 205, 0.32, 0.065);
        this.playWoodTap(ctx, t + 0.115, 255, 0.36, 0.072);
        break;
      case "check":
        this.playWoodTap(ctx, t, 235, 0.34, 0.065);
        this.playTone(ctx, t + 0.02, 587.33, 0.18, "triangle", 0.18);
        this.playTone(ctx, t + 0.09, 440, 0.22, "sine", 0.14);
        break;
      case "promote":
        this.playWoodTap(ctx, t, 255, 0.32, 0.065);
        this.playTone(ctx, t + 0.045, 523.25, 0.14, "triangle", 0.17);
        this.playTone(ctx, t + 0.115, 659.25, 0.16, "triangle", 0.19);
        this.playTone(ctx, t + 0.185, 783.99, 0.26, "triangle", 0.21);
        break;
      case "gameStart":
        this.playTone(ctx, t, 392.0, 0.14, "triangle", 0.2);
        this.playTone(ctx, t + 0.09, 523.25, 0.24, "triangle", 0.24);
        break;
      case "lowTime":
        this.playTone(ctx, t, 880, 0.055, "square", 0.07);
        break;
      case "victory":
        // Triumphant Chess.com-style ascending fanfare + warm C major sustain
        this.playTone(ctx, t, 523.25, 0.16, "triangle", 0.22); // C5
        this.playTone(ctx, t + 0.09, 659.25, 0.16, "triangle", 0.22); // E5
        this.playTone(ctx, t + 0.18, 783.99, 0.18, "triangle", 0.24); // G5
        this.playTone(ctx, t + 0.27, 987.77, 0.18, "triangle", 0.18); // B5
        this.playTone(ctx, t + 0.35, 1046.5, 0.58, "triangle", 0.28); // C6
        // Warm chord bed underneath final note
        this.playTone(ctx, t + 0.35, 523.25, 0.58, "sine", 0.14);
        this.playTone(ctx, t + 0.35, 659.25, 0.58, "sine", 0.12);
        this.playTone(ctx, t + 0.35, 783.99, 0.58, "sine", 0.12);
        break;
      case "defeat":
        // Resonant descending cadence
        this.playTone(ctx, t, 392.0, 0.22, "triangle", 0.2); // G4
        this.playTone(ctx, t + 0.14, 349.23, 0.22, "triangle", 0.18); // F4
        this.playTone(ctx, t + 0.28, 293.66, 0.26, "triangle", 0.17); // D4
        this.playTone(ctx, t + 0.42, 261.63, 0.52, "sine", 0.18); // C4
        break;
      case "draw":
        // Neutral balanced double chime
        this.playTone(ctx, t, 440.0, 0.2, "triangle", 0.18);
        this.playTone(ctx, t + 0.16, 440.0, 0.34, "sine", 0.16);
        this.playTone(ctx, t + 0.16, 523.25, 0.34, "sine", 0.12);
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
