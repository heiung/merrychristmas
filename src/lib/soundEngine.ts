const STORAGE_KEY = 'noel-tree-audio-enabled';
const BPM = 72;
const BEAT_SEC = 60 / BPM;
const LOOKAHEAD_MS = 120;
const SCHEDULE_AHEAD_SEC = 0.28;
const MASTER_LEVEL = 0.62;

interface MelodyStep {
  beatOffset: number;
  freq: number | null;
  durationBeats: number;
  velocity: number;
}

interface ChordStep {
  beatOffset: number;
  durationBeats: number;
  freqs: number[];
}

// MIDI helper (F4 = 65, A4 = 69, C5 = 72, F5 = 77)
function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Serene 16-bar (48-beat) F-major 3/4 music-box lullaby inspired by warm winter carols
const LOOP_BEATS = 48;

const MELODY_PATTERN: MelodyStep[] = [
  // Bars 1–2: F major opening lilt
  { beatOffset: 0.0, freq: midiToHz(77), durationBeats: 1.5, velocity: 0.85 }, // F5
  { beatOffset: 1.5, freq: midiToHz(79), durationBeats: 0.5, velocity: 0.65 }, // G5
  { beatOffset: 2.0, freq: midiToHz(77), durationBeats: 1.0, velocity: 0.72 }, // F5
  { beatOffset: 3.0, freq: midiToHz(74), durationBeats: 3.0, velocity: 0.78 }, // D5

  // Bars 3–4: Gentle rise & answer
  { beatOffset: 6.0, freq: midiToHz(77), durationBeats: 1.5, velocity: 0.85 }, // F5
  { beatOffset: 7.5, freq: midiToHz(79), durationBeats: 0.5, velocity: 0.68 }, // G5
  { beatOffset: 8.0, freq: midiToHz(77), durationBeats: 1.0, velocity: 0.74 }, // F5
  { beatOffset: 9.0, freq: midiToHz(74), durationBeats: 3.0, velocity: 0.76 }, // D5

  // Bars 5–6: C7 soaring bell motif
  { beatOffset: 12.0, freq: midiToHz(84), durationBeats: 2.0, velocity: 0.9 }, // C6
  { beatOffset: 14.0, freq: midiToHz(84), durationBeats: 1.0, velocity: 0.72 }, // C6
  { beatOffset: 15.0, freq: midiToHz(81), durationBeats: 3.0, velocity: 0.82 }, // A5

  // Bars 7–8: Bb -> F sigh
  { beatOffset: 18.0, freq: midiToHz(82), durationBeats: 2.0, velocity: 0.86 }, // Bb5
  { beatOffset: 20.0, freq: midiToHz(82), durationBeats: 1.0, velocity: 0.68 }, // Bb5
  { beatOffset: 21.0, freq: midiToHz(77), durationBeats: 3.0, velocity: 0.8 }, // F5

  // Bars 9–10: Bb warmth
  { beatOffset: 24.0, freq: midiToHz(79), durationBeats: 2.0, velocity: 0.82 }, // G5
  { beatOffset: 26.0, freq: midiToHz(79), durationBeats: 1.0, velocity: 0.66 }, // G5
  { beatOffset: 27.0, freq: midiToHz(82), durationBeats: 1.5, velocity: 0.85 }, // Bb5
  { beatOffset: 28.5, freq: midiToHz(81), durationBeats: 0.5, velocity: 0.65 }, // A5
  { beatOffset: 29.0, freq: midiToHz(79), durationBeats: 1.0, velocity: 0.7 }, // G5

  // Bars 11–12: F gentle echo
  { beatOffset: 30.0, freq: midiToHz(77), durationBeats: 1.5, velocity: 0.84 }, // F5
  { beatOffset: 31.5, freq: midiToHz(79), durationBeats: 0.5, velocity: 0.65 }, // G5
  { beatOffset: 32.0, freq: midiToHz(77), durationBeats: 1.0, velocity: 0.74 }, // F5
  { beatOffset: 33.0, freq: midiToHz(74), durationBeats: 3.0, velocity: 0.76 }, // D5

  // Bars 13–14: Tender C7 suspension
  { beatOffset: 36.0, freq: midiToHz(84), durationBeats: 2.0, velocity: 0.88 }, // C6
  { beatOffset: 38.0, freq: midiToHz(81), durationBeats: 1.0, velocity: 0.72 }, // A5
  { beatOffset: 39.0, freq: midiToHz(79), durationBeats: 2.0, velocity: 0.76 }, // G5
  { beatOffset: 41.0, freq: midiToHz(76), durationBeats: 1.0, velocity: 0.68 }, // E5

  // Bars 15–16: Home resolution to F5
  { beatOffset: 42.0, freq: midiToHz(77), durationBeats: 3.0, velocity: 0.84 }, // F5
  { beatOffset: 45.0, freq: midiToHz(72), durationBeats: 1.5, velocity: 0.58 }, // C5
  { beatOffset: 46.5, freq: null, durationBeats: 1.5, velocity: 0 },
];

const CHORD_PATTERN: ChordStep[] = [
  { beatOffset: 0, durationBeats: 6, freqs: [midiToHz(53), midiToHz(60), midiToHz(64), midiToHz(69)] }, // Fmaj7
  { beatOffset: 6, durationBeats: 6, freqs: [midiToHz(53), midiToHz(60), midiToHz(65), midiToHz(69)] }, // F
  { beatOffset: 12, durationBeats: 6, freqs: [midiToHz(48), midiToHz(55), midiToHz(60), midiToHz(67)] }, // C
  { beatOffset: 18, durationBeats: 6, freqs: [midiToHz(50), midiToHz(57), midiToHz(62), midiToHz(65)] }, // Dm
  { beatOffset: 24, durationBeats: 6, freqs: [midiToHz(46), midiToHz(53), midiToHz(58), midiToHz(62)] }, // Bb
  { beatOffset: 30, durationBeats: 6, freqs: [midiToHz(53), midiToHz(60), midiToHz(65), midiToHz(69)] }, // F
  { beatOffset: 36, durationBeats: 6, freqs: [midiToHz(48), midiToHz(55), midiToHz(60), midiToHz(64)] }, // C7
  { beatOffset: 42, durationBeats: 6, freqs: [midiToHz(53), midiToHz(60), midiToHz(65), midiToHz(69)] }, // F
];

class HolidaySoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private enabled = false;
  private isHidden = false;
  private disposed = false;

  private schedulerTimer: number | null = null;
  private loopStartTime = 0;
  private nextMelodyIndex = 0;
  private nextChordIndex = 0;
  private nextArpBeat = 0;
  private loopCycle = 0;
  private gestureUnlockBound = false;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.enabled = window.localStorage.getItem(STORAGE_KEY) === 'true';
      } catch {
        this.enabled = false;
      }
      this.isHidden = typeof document !== 'undefined' ? document.hidden : false;
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
      }
      if (this.enabled) {
        this.bindGestureUnlock();
      }
    }
  }

  private bindGestureUnlock(): void {
    if (this.gestureUnlockBound || typeof window === 'undefined') return;
    this.gestureUnlockBound = true;
    const unlock = () => {
      this.unbindGestureUnlock();
      if (this.enabled && !this.disposed) {
        void this.ensureAudioReady().then((ok) => {
          if (ok && this.enabled && !this.isHidden) {
            this.fadeMaster(MASTER_LEVEL, 0.25);
            this.startScheduler();
          }
        });
      }
    };
    this._unlockHandler = unlock;
    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    window.addEventListener('keydown', unlock, { passive: true, once: true });
  }

  private _unlockHandler: (() => void) | null = null;

  private unbindGestureUnlock(): void {
    if (!this.gestureUnlockBound || typeof window === 'undefined') return;
    this.gestureUnlockBound = false;
    if (this._unlockHandler) {
      window.removeEventListener('pointerdown', this._unlockHandler);
      window.removeEventListener('keydown', this._unlockHandler);
      this._unlockHandler = null;
    }
  }

  private handleVisibilityChange = (): void => {
    this.isHidden = typeof document !== 'undefined' ? document.hidden : false;
    if (!this.ctx || !this.masterGain) return;
    if (this.isHidden) {
      this.stopScheduler();
      this.fadeMaster(0.0001, 0.14);
    } else if (this.enabled && this.ctx.state === 'running') {
      this.fadeMaster(MASTER_LEVEL, 0.28);
      this.startScheduler();
    }
  };

  private createHallReverbBuffer(ctx: AudioContext): AudioBuffer {
    const duration = 1.8;
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const progress = i / length;
        const env = Math.pow(1 - progress, 2.7);
        const white = Math.random() * 2 - 1;
        // Gentle one-pole low-pass for silky warm hall tail
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * env * 0.52;
      }
    }
    return buffer;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private async ensureAudioReady(): Promise<boolean> {
    if (this.disposed || typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      if (!this.ctx) {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, ctx.currentTime);
        master.connect(ctx.destination);

        const dry = ctx.createGain();
        dry.gain.setValueAtTime(0.84, ctx.currentTime);
        dry.connect(master);

        const reverb = ctx.createConvolver();
        reverb.buffer = this.createHallReverbBuffer(ctx);

        const wet = ctx.createGain();
        wet.gain.setValueAtTime(0.36, ctx.currentTime);
        reverb.connect(wet);
        wet.connect(master);

        this.ctx = ctx;
        this.masterGain = master;
        this.dryGain = dry;
        this.reverbNode = reverb;
        this.noiseBuffer = this.createNoiseBuffer(ctx);
      }

      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return this.ctx.state === 'running';
    } catch {
      return false;
    }
  }

  private fadeMaster(target: number, timeConstant: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.0001, target);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(clamped, now, timeConstant);
  }

  private connectVoice(node: AudioNode): void {
    if (!this.dryGain || !this.reverbNode) return;
    node.connect(this.dryGain);
    node.connect(this.reverbNode);
  }

  private scheduleMusicBoxNote(
    when: number,
    freq: number,
    durationSec: number,
    velocity: number,
  ): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const peak = 0.095 * velocity;
    const decay = Math.max(1.1, Math.min(2.6, durationSec * 1.45));

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, when);
    out.gain.linearRampToValueAtTime(peak, when + 0.009);
    out.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    this.connectVoice(out);

    // Pure bell fundamental
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, when);
    osc1.connect(out);
    osc1.start(when);
    osc1.stop(when + decay + 0.04);

    // Gentle 2nd harmonic overtone (warm celesta body)
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.24, when);
    g2.gain.exponentialRampToValueAtTime(0.0001, when + decay * 0.55);
    g2.connect(out);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, when);
    osc2.connect(g2);
    osc2.start(when);
    osc2.stop(when + decay * 0.6 + 0.04);

    // Delicate metallic tine sparkle (4th harmonic transient)
    const g4 = ctx.createGain();
    g4.gain.setValueAtTime(0.075, when);
    g4.gain.exponentialRampToValueAtTime(0.0001, when + 0.14);
    g4.connect(out);

    const osc4 = ctx.createOscillator();
    osc4.type = 'sine';
    osc4.frequency.setValueAtTime(freq * 4, when);
    osc4.connect(g4);
    osc4.start(when);
    osc4.stop(when + 0.18);
  }

  private schedulePadChord(when: number, freqs: number[], durationSec: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(440, when);
    filter.Q.setValueAtTime(0.6, when);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(0.022, when + 0.85);
    env.gain.setValueAtTime(0.022, Math.max(when + 0.9, when + durationSec - 1.1));
    env.gain.exponentialRampToValueAtTime(0.0001, when + durationSec + 0.9);

    filter.connect(env);
    this.connectVoice(env);

    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freqs[i], when);
      osc.detune.setValueAtTime((i % 2 === 0 ? -1 : 1) * 4.2, when);
      osc.connect(filter);
      osc.start(when);
      osc.stop(when + durationSec + 0.95);
    }
  }

  private tickScheduler = (): void => {
    if (!this.ctx || !this.enabled || this.isHidden || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    const horizon = now + SCHEDULE_AHEAD_SEC;
    const loopDur = LOOP_BEATS * BEAT_SEC;

    // Schedule melody steps
    while (true) {
      const step = MELODY_PATTERN[this.nextMelodyIndex];
      const stepTime = this.loopStartTime + this.loopCycle * loopDur + step.beatOffset * BEAT_SEC;
      if (stepTime > horizon) break;
      if (stepTime >= now - 0.05 && step.freq !== null) {
        this.scheduleMusicBoxNote(
          Math.max(stepTime, now + 0.005),
          step.freq,
          step.durationBeats * BEAT_SEC,
          step.velocity,
        );
      }
      this.nextMelodyIndex += 1;
      if (this.nextMelodyIndex >= MELODY_PATTERN.length) {
        this.nextMelodyIndex = 0;
        this.loopCycle += 1;
      }
    }

    // Schedule pad chords & gentle waltz harp bass pulses
    while (true) {
      const chordIndex = this.nextChordIndex % CHORD_PATTERN.length;
      const chordCycle = Math.floor(this.nextChordIndex / CHORD_PATTERN.length);
      const chord = CHORD_PATTERN[chordIndex];
      const chordTime =
        this.loopStartTime + chordCycle * loopDur + chord.beatOffset * BEAT_SEC;
      if (chordTime > horizon) break;
      if (chordTime >= now - 0.1) {
        this.schedulePadChord(
          Math.max(chordTime, now + 0.01),
          chord.freqs,
          chord.durationBeats * BEAT_SEC,
        );
      }
      this.nextChordIndex += 1;
    }

    // Soft waltz accompaniment arpeggio on beats 1, 2, 3
    while (true) {
      const arpTime = this.loopStartTime + this.nextArpBeat * BEAT_SEC;
      if (arpTime > horizon) break;
      if (arpTime >= now - 0.05) {
        const beatInLoop = this.nextArpBeat % LOOP_BEATS;
        const barIdx = Math.floor(beatInLoop / 6) % CHORD_PATTERN.length;
        const chord = CHORD_PATTERN[barIdx];
        const beatInBar = this.nextArpBeat % 3;
        const noteFreq = chord.freqs[(beatInBar + 1) % chord.freqs.length] * (beatInBar === 0 ? 1 : 2);
        this.scheduleMusicBoxNote(
          Math.max(arpTime, now + 0.005),
          noteFreq,
          BEAT_SEC * 1.15,
          beatInBar === 0 ? 0.34 : 0.24,
        );
      }
      this.nextArpBeat += 1;
    }
  };

  private startScheduler(): void {
    if (!this.ctx || this.schedulerTimer !== null || this.isHidden || !this.enabled) return;
    this.loopStartTime = this.ctx.currentTime + 0.08;
    this.nextMelodyIndex = 0;
    this.nextChordIndex = 0;
    this.nextArpBeat = 0;
    this.loopCycle = 0;
    this.tickScheduler();
    this.schedulerTimer = window.setInterval(this.tickScheduler, LOOKAHEAD_MS);
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private persistPreference(value: boolean): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, value ? 'true' : 'false');
    } catch {
      // Ignore private-mode storage failures
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    if (this.disposed) return;
    this.enabled = next;
    this.persistPreference(next);

    if (!next) {
      this.unbindGestureUnlock();
      this.stopScheduler();
      this.fadeMaster(0.0001, 0.08);
      return;
    }

    this.unbindGestureUnlock();
    void this.ensureAudioReady().then((ok) => {
      if (!ok || !this.enabled || this.disposed) return;
      if (!this.isHidden) {
        this.fadeMaster(MASTER_LEVEL, 0.14);
        this.startScheduler();
      }
    });
  }

  public toggle(): boolean {
    const next = !this.enabled;
    this.setEnabled(next);
    return next;
  }

  /**
   * Crystalline sparkling handbell triad chord (used on opening an envelope).
   */
  public playBellChime(): void {
    if (!this.enabled || this.isHidden || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime + 0.01;
      const notes = [midiToHz(77), midiToHz(81), midiToHz(84), midiToHz(89), midiToHz(96)];
      notes.forEach((freq, i) => {
        const t = now + i * 0.055;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.068 - i * 0.006, t + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.55);
        this.connectVoice(gain);

        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        osc.connect(gain);
        osc.start(t);
        osc.stop(t + 1.65);

        // Subtle crystalline inharmonic bell partial
        const pGain = ctx.createGain();
        pGain.gain.setValueAtTime(0.018, t);
        pGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
        pGain.connect(gain);

        const pOsc = ctx.createOscillator();
        pOsc.type = 'sine';
        pOsc.frequency.setValueAtTime(freq * 2.756, t);
        pOsc.connect(pGain);
        pOsc.start(t);
        pOsc.stop(t + 0.28);
      });
    } catch {
      // Never throw when audio is unavailable
    }
  }

  /**
   * Soft band-passed noise envelope evoking crisp stationery sliding out of a pocket.
   */
  public playPaperSlide(): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.noiseBuffer
    ) {
      return;
    }
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime + 0.005;

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1050, now);
      filter.frequency.exponentialRampToValueAtTime(1950, now + 0.22);
      filter.Q.setValueAtTime(1.85, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.055);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

      src.connect(filter);
      filter.connect(gain);
      this.connectVoice(gain);

      src.start(now);
      src.stop(now + 0.32);
    } catch {
      // Never throw when audio is unavailable
    }
  }

  /**
   * Rising warm golden arpeggio (used when launching a newly written letter onto the tree).
   */
  public playSendChime(): void {
    if (!this.enabled || this.isHidden || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime + 0.01;
      const scale = [
        midiToHz(65),
        midiToHz(69),
        midiToHz(72),
        midiToHz(76),
        midiToHz(77),
        midiToHz(81),
        midiToHz(84),
      ];
      scale.forEach((freq, i) => {
        this.scheduleMusicBoxNote(now + i * 0.075, freq, 1.4, 0.72 + i * 0.05);
      });
    } catch {
      // Never throw when audio is unavailable
    }
  }

  /**
   * Tiny velvet UI selection tap/tink.
   */
  public playSoftTap(): void {
    if (!this.enabled || this.isHidden || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime + 0.002;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.036, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
      this.connectVoice(gain);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1280, now);
      osc.frequency.exponentialRampToValueAtTime(860, now + 0.05);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + 0.075);
    } catch {
      // Never throw when audio is unavailable
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.unbindGestureUnlock();
    this.stopScheduler();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.dryGain = null;
      this.reverbNode = null;
      this.noiseBuffer = null;
      void ctx.close().catch(() => {
        // Ignore already-closed context errors
      });
    }
  }
}

export const soundEngine = new HolidaySoundEngine();
