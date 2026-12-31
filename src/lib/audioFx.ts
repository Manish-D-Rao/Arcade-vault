const MUTE_KEY = 'arcadevault_sfx_muted';

class SoundFX {
  private ctx: AudioContext | null = null;
  private muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === 'true';
    } catch {
      this.muted = false;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, String(this.muted));
    } catch {
      // ignore storage quota errors
    }
    return this.muted;
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gainVal: number, delay = 0): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(gainVal, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration);
  }

  public coin(): void {
    this.tone(784, 0.08, 'square', 0.035, 0);
    this.tone(1046.5, 0.14, 'square', 0.035, 0.07);
  }

  public flip(): void {
    this.tone(520, 0.06, 'triangle', 0.04, 0);
  }

  public levelUp(): void {
    this.tone(523.25, 0.09, 'square', 0.035, 0);
    this.tone(659.25, 0.09, 'square', 0.035, 0.08);
    this.tone(783.99, 0.09, 'square', 0.035, 0.16);
    this.tone(1046.5, 0.24, 'square', 0.04, 0.24);
  }

  public zap(): void {
    this.tone(240, 0.09, 'sawtooth', 0.035, 0);
    this.tone(160, 0.12, 'sawtooth', 0.03, 0.07);
  }

  public match(): void {
    this.tone(660, 0.07, 'triangle', 0.05, 0);
    this.tone(880, 0.11, 'triangle', 0.045, 0.06);
  }
}

export const sfx = new SoundFX();
