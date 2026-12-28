const BRUSH_HARP_SCALE = [
  293.66, // D4
  329.63, // E4
  369.99, // F#4
  440.0,  // A4
  554.37, // C#5
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0,  // A5
  1108.73, // C#6
];

/**
 * Procedural Web Audio API synesthetic soundscape & crystalline chime synthesizer.
 * - Default muted (lazy AudioContext init on user unmute)
 * - Ethereal D-Lydian ambient pad coupled to the 5-second visual breath & hue temperature
 * - Height-mapped crystal brush harp ripples, camera cut chimes & morph arpeggios
 */
export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private reverbInput: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private oscillators: OscillatorNode[] = [];
  private isEnabled = false;
  private isDisposed = false;
  private lastBrushTime = 0;
  private lastBrushNoteIdx = -1;
  private scoreTimers: number[] = [];

  public get enabled(): boolean {
    return this.isEnabled;
  }

  public getMediaStream(): MediaStream | null {
    return this.isEnabled && this.streamDest ? this.streamDest.stream : null;
  }

  public toggle(): boolean {
    if (this.isDisposed) return false;
    this.setEnabled(!this.isEnabled);
    return this.isEnabled;
  }

  public setEnabled(enabled: boolean): void {
    if (this.isDisposed || enabled === this.isEnabled) return;
    this.isEnabled = enabled;

    if (enabled) {
      this.ensureInitialized();
      if (!this.ctx || !this.masterGain || !this.droneGain) return;

      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }

      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.86, now + 0.35);

      this.droneGain.gain.cancelScheduledValues(now);
      this.droneGain.gain.setValueAtTime(this.droneGain.gain.value, now);
      this.droneGain.gain.linearRampToValueAtTime(0.11, now + 1.6);

      this.triggerCrystalNote(587.33, now + 0.06, 0.04, 2.2, 0.0);
      this.triggerCrystalNote(880.0, now + 0.18, 0.03, 2.6, 0.15);
    } else if (this.ctx && this.masterGain && this.droneGain) {
      this.stopDirectorScore();
      const now = this.ctx.currentTime;
      this.droneGain.gain.cancelScheduledValues(now);
      this.droneGain.gain.setValueAtTime(this.droneGain.gain.value, now);
      this.droneGain.gain.linearRampToValueAtTime(0.0001, now + 0.55);

      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.65);
    }
  }

  public syncVisualState(hueShift: number, elapsedTime: number, morphProgress = 0): void {
    if (!this.isEnabled || !this.ctx || !this.droneFilter) return;

    const breathWave = Math.sin((elapsedTime / 5.0) * Math.PI * 2.0 - Math.PI * 0.4);
    const hueBrightness = -Math.sin(hueShift) * 145;
    const targetCutoff = Math.max(460, Math.min(1480, 790 + breathWave * 135 + hueBrightness + morphProgress * 165));

    this.droneFilter.frequency.setTargetAtTime(targetCutoff, this.ctx.currentTime, 0.18);
  }

  public playBrushSparkle(heightNorm: number, panX: number, speed: number): void {
    if (!this.isEnabled || !this.ctx || !this.reverbInput) return;
    if (speed < 0.26) return;

    const now = this.ctx.currentTime;
    if (now - this.lastBrushTime < 0.21) return;

    const clampedH = Math.max(0, Math.min(0.999, heightNorm));
    let idx = Math.floor(clampedH * BRUSH_HARP_SCALE.length);
    if (idx === this.lastBrushNoteIdx) {
      idx = Math.min(BRUSH_HARP_SCALE.length - 1, idx + (Math.random() < 0.5 ? 1 : -1));
      idx = Math.max(0, idx);
    }

    this.lastBrushTime = now;
    this.lastBrushNoteIdx = idx;

    const freq = BRUSH_HARP_SCALE[idx];
    const gain = Math.min(0.022, 0.008 + speed * 0.0042);
    const pan = Math.max(-0.65, Math.min(0.65, panX));
    this.triggerCrystalNote(freq, now, gain, 1.85, pan);
  }

  public playCameraChime(presetIndex: number): void {
    if (!this.isEnabled || !this.ctx || !this.reverbInput) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    const intervals: Array<[number, number]> = [
      [587.33, 880.0],
      [659.25, 987.77],
      [739.99, 1174.66],
    ];

    const pair = intervals[presetIndex % intervals.length];
    this.triggerCrystalNote(pair[0], now, 0.035, 1.9, -0.18);
    this.triggerCrystalNote(pair[1], now + 0.095, 0.027, 2.4, 0.22);
  }

  public playMorphChime(toGalaxy: boolean): void {
    if (!this.isEnabled || !this.ctx || !this.reverbInput) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    const notes = toGalaxy
      ? [440.0, 659.25, 739.99, 1108.73, 1318.51]
      : [1108.73, 880.0, 739.99, 587.33];

    const step = toGalaxy ? 0.115 : 0.13;
    notes.forEach((freq, idx) => {
      const pan = -0.35 + (idx / Math.max(1, notes.length - 1)) * 0.7;
      const gain = toGalaxy ? 0.034 - idx * 0.003 : 0.030 + idx * 0.002;
      this.triggerCrystalNote(freq, now + idx * step, Math.max(0.016, gain), 2.7, pan);
    });
  }

  public playPaletteWaveChime(paletteIndex: number): void {
    if (!this.isEnabled || !this.ctx || !this.reverbInput) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const shifts = [1.0, 1.06, 0.94, 1.12];
    const mult = shifts[Math.abs(paletteIndex) % shifts.length];
    const baseNotes = [440.0, 587.33, 739.99, 1108.73];
    const now = this.ctx.currentTime;
    baseNotes.forEach((freq, idx) => {
      const pan = -0.38 + (idx / (baseNotes.length - 1)) * 0.76;
      this.triggerCrystalNote(freq * mult, now + idx * 0.095, 0.026, 2.2, pan);
    });
  }

  public startDirectorScore(): void {
    this.stopDirectorScore();
    if (!this.isEnabled || !this.ctx || !this.reverbInput) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const scheduleNote = (delayMs: number, freq: number, gain: number, dur: number, pan: number): void => {
      const id = window.setTimeout(() => {
        if (!this.isEnabled || !this.ctx || !this.reverbInput) return;
        this.triggerCrystalNote(freq, this.ctx.currentTime, gain, dur, pan);
      }, delayMs);
      this.scoreTimers.push(id);
    };

    // Poised diving meteor glissando -> crisp crystalline water-strike chime at t = 920ms
    [1318.51, 1108.73, 880.0, 739.99].forEach((freq, i) => {
      scheduleNote(120 + i * 160, freq, 0.024 - i * 0.002, 2.3, -0.32 + i * 0.22);
    });
    scheduleNote(920, 1479.98, 0.032, 3.0, 0.0);
    scheduleNote(960, 587.33, 0.026, 2.8, 0.0);

    // Unhurried D-Lydian celesta rising motif as tree gracefully condenses
    [587.33, 659.25, 739.99, 880.0].forEach((freq, i) => {
      scheduleNote(2000 + i * 800, freq, 0.021, 2.8, i % 2 === 0 ? -0.18 : 0.18);
    });

    // Dreamy celestial harp reveal chord when 3D Constellation Name & Diamond Heart bloom (t = 13.2s)
    [587.33, 880.0, 1108.73, 1318.51].forEach((freq, i) => {
      scheduleNote(13200 + i * 130, freq, 0.022, 3.4, -0.28 + i * 0.19);
    });

    // Warm finale D-major9 crystal bell chord (synced to 25.8s reel poster finale at 20.6s)
    [587.33, 739.99, 880.0, 1108.73, 1318.51].forEach((freq, i) => {
      scheduleNote(20600 + i * 85, freq, 0.024 - i * 0.002, 3.6, -0.34 + i * 0.17);
    });
  }

  public stopDirectorScore(): void {
    for (const id of this.scoreTimers) {
      window.clearTimeout(id);
    }
    this.scoreTimers = [];
  }

  private ensureInitialized(): void {
    if (this.ctx) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    const streamDest = ctx.createMediaStreamDestination();
    master.connect(streamDest);
    this.streamDest = streamDest;
    this.masterGain = master;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.createStereoReverbImpulse(ctx, 3.2, 2.8);

    const reverbFilter = ctx.createBiquadFilter();
    reverbFilter.type = 'lowpass';
    reverbFilter.frequency.value = 3400;

    const reverbWet = ctx.createGain();
    reverbWet.gain.value = 0.72;

    const reverbIn = ctx.createGain();
    reverbIn.gain.value = 1.0;
    reverbIn.connect(convolver);
    convolver.connect(reverbFilter);
    reverbFilter.connect(reverbWet);
    reverbWet.connect(master);
    this.reverbInput = reverbIn;

    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 790;
    droneFilter.Q.value = 0.68;
    this.droneFilter = droneFilter;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.0001;
    droneFilter.connect(droneGain);
    droneGain.connect(master);
    droneGain.connect(reverbIn);
    this.droneGain = droneGain;

    const voices: Array<{ freq: number; type: OscillatorType; gain: number; pan: number; detune: number }> = [
      { freq: 146.83, type: 'sine', gain: 0.34, pan: -0.15, detune: -3 },
      { freq: 220.0, type: 'sine', gain: 0.24, pan: 0.18, detune: 4 },
      { freq: 293.66, type: 'triangle', gain: 0.12, pan: -0.30, detune: -5 },
      { freq: 369.99, type: 'sine', gain: 0.14, pan: 0.32, detune: 3 },
      { freq: 554.37, type: 'sine', gain: 0.065, pan: -0.22, detune: 6 },
    ];

    for (const v of voices) {
      const osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.value = v.freq;
      osc.detune.value = v.detune;

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = v.gain;

      const panner = ctx.createStereoPanner();
      panner.pan.value = v.pan;

      osc.connect(voiceGain);
      voiceGain.connect(panner);
      panner.connect(droneFilter);
      osc.start();
      this.oscillators.push(osc);
    }
  }

  private triggerCrystalNote(
    freq: number,
    startTime: number,
    peakGain: number,
    duration: number,
    pan: number,
  ): void {
    if (!this.ctx || !this.masterGain || !this.reverbInput) return;

    const ctx = this.ctx;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.masterGain);
    panner.connect(this.reverbInput);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);

    const env1 = ctx.createGain();
    env1.gain.setValueAtTime(0.0001, startTime);
    env1.gain.linearRampToValueAtTime(peakGain, startTime + 0.014);
    env1.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc1.connect(env1);
    env1.connect(panner);
    osc1.start(startTime);
    osc1.stop(startTime + duration + 0.05);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.756, startTime);

    const env2 = ctx.createGain();
    env2.gain.setValueAtTime(0.0001, startTime);
    env2.gain.linearRampToValueAtTime(peakGain * 0.26, startTime + 0.008);
    env2.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.42);

    osc2.connect(env2);
    env2.connect(panner);
    osc2.start(startTime);
    osc2.stop(startTime + duration * 0.46 + 0.05);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 4.0, startTime);

    const env3 = ctx.createGain();
    env3.gain.setValueAtTime(0.0001, startTime);
    env3.gain.linearRampToValueAtTime(peakGain * 0.10, startTime + 0.005);
    env3.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.24);

    osc3.connect(env3);
    env3.connect(panner);
    osc3.start(startTime);
    osc3.stop(startTime + duration * 0.28 + 0.05);

    osc1.onended = () => {
      osc1.disconnect();
      osc2.disconnect();
      osc3.disconnect();
      env1.disconnect();
      env2.disconnect();
      env3.disconnect();
      panner.disconnect();
    };
  }

  private createStereoReverbImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const attack = Math.min(1, i / (sampleRate * 0.035));
        const envelope = attack * Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        last = last * 0.58 + white * 0.42;
        data[i] = last * envelope;
      }
    }
    return buffer;
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.isEnabled = false;
    this.stopDirectorScore();

    for (const osc of this.oscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore stopped oscillators
      }
    }
    this.oscillators = [];

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.droneFilter = null;
    this.masterGain = null;
    this.droneGain = null;
    this.reverbInput = null;
    this.streamDest = null;
  }
}
