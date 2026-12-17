class SoundFx {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gain = 0.12, slideTo?: number): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration);
      }
      g.gain.setValueAtTime(gain, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      // ignore audio lock errors
    }
  }

  playClick(): void {
    this.tone(540, 0.06, 'triangle', 0.08, 720);
  }

  playGrab(): void {
    this.tone(320, 0.12, 'sine', 0.12, 640);
  }

  playScore(): void {
    this.tone(523, 0.1, 'triangle', 0.12);
    setTimeout(() => this.tone(659, 0.12, 'triangle', 0.12), 80);
    setTimeout(() => this.tone(784, 0.18, 'triangle', 0.14), 160);
  }

  playAlarm(): void {
    this.tone(780, 0.18, 'sawtooth', 0.1, 440);
  }

  playBoost(): void {
    this.tone(180, 0.25, 'sawtooth', 0.09, 420);
  }

  playCannon(): void {
    this.tone(160, 0.3, 'square', 0.15, 48);
  }

  playWrong(): void {
    this.tone(240, 0.22, 'sawtooth', 0.1, 150);
  }
}

export const soundFx = new SoundFx();
