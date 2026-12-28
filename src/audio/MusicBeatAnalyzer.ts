export interface BeatFrame {
  energy: number;
  bass: number;
  beatPulse: number;
  isStrongDrop: boolean;
}

/**
 * Lightweight zero-dependency Web Audio BGM beat detector supporting drag-and-drop
 * or file-picker local MP3 / WAV / M4A / OGG tracks.
 * Routes through AnalyserNode + MediaStreamAudioDestinationNode so CinemaRecorder
 * captures the synced soundtrack directly inside the exported 60fps video.
 */
export class MusicBeatAnalyzer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private objectUrl: string | null = null;

  private avgBass = 0.08;
  private beatPulse = 0;
  private beatCooldown = 0;
  private dropCooldown = 0;
  private trackLoaded = false;
  private isDisposed = false;

  public get hasTrack(): boolean {
    return this.trackLoaded;
  }

  public isPlaying(): boolean {
    return Boolean(this.audioEl && !this.audioEl.paused && !this.audioEl.ended);
  }

  public getMediaStream(): MediaStream | null {
    return this.isPlaying() && this.streamDest ? this.streamDest.stream : null;
  }

  public loadFile(file: File): boolean {
    if (this.isDisposed) return false;
    this.ensureGraph();
    if (!this.ctx || !this.audioEl) return false;

    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }

    this.objectUrl = URL.createObjectURL(file);
    this.audioEl.src = this.objectUrl;
    this.audioEl.currentTime = 0;
    this.trackLoaded = true;
    this.avgBass = 0.08;
    this.beatPulse = 0;
    this.beatCooldown = 0;
    this.dropCooldown = 1.2;

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    void this.audioEl.play().catch(() => {
      // Autoplay policies may require another user gesture
    });
    return true;
  }

  public togglePlayback(): boolean {
    if (!this.trackLoaded || !this.audioEl || !this.ctx) return false;
    if (this.audioEl.paused) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      void this.audioEl.play().catch(() => {
        // Ignore playback rejection
      });
      return true;
    }
    this.audioEl.pause();
    return false;
  }

  public stop(): void {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    }
    this.beatPulse = 0;
  }

  public update(dt: number): BeatFrame {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.beatCooldown = Math.max(0, this.beatCooldown - safeDt);
    this.dropCooldown = Math.max(0, this.dropCooldown - safeDt);
    this.beatPulse *= Math.exp(-safeDt * 6.5);

    if (!this.isPlaying() || !this.analyser || !this.freqData) {
      return {
        energy: 0,
        bass: 0,
        beatPulse: this.beatPulse,
        isStrongDrop: false,
      };
    }

    this.analyser.getByteFrequencyData(this.freqData);

    // Sub-bass + kick band (~0 - 250Hz)
    let bassSum = 0;
    const bassBins = 10;
    for (let i = 1; i <= bassBins; i++) {
      bassSum += this.freqData[i];
    }
    const bass = bassSum / (bassBins * 255);

    let fullSum = 0;
    const maxBins = Math.min(64, this.freqData.length);
    for (let i = 0; i < maxBins; i++) {
      fullSum += this.freqData[i];
    }
    const energy = fullSum / (maxBins * 255);

    // Adaptive rolling onset detection
    this.avgBass += (bass - this.avgBass) * (1 - Math.exp(-safeDt * 1.9));
    const threshold = this.avgBass * 1.38 + 0.08;
    let isStrongDrop = false;

    if (bass > threshold && this.beatCooldown <= 0) {
      const strength = Math.min(1.0, (bass - threshold) / 0.24 + 0.45);
      this.beatPulse = Math.max(this.beatPulse, strength);
      this.beatCooldown = 0.36;

      if (bass > this.avgBass * 1.62 + 0.14 && this.dropCooldown <= 0) {
        isStrongDrop = true;
        this.dropCooldown = 3.6;
      }
    }

    return {
      energy,
      bass,
      beatPulse: Math.min(1.0, this.beatPulse),
      isStrongDrop,
    };
  }

  private ensureGraph(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const audioEl = new Audio();
    audioEl.crossOrigin = 'anonymous';
    audioEl.loop = true;
    audioEl.preload = 'auto';

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.72;

    const source = ctx.createMediaElementSource(audioEl);
    const streamDest = ctx.createMediaStreamDestination();

    source.connect(analyser);
    analyser.connect(ctx.destination);
    analyser.connect(streamDest);

    this.ctx = ctx;
    this.audioEl = audioEl;
    this.analyser = analyser;
    this.sourceNode = source;
    this.streamDest = streamDest;
    this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.stop();

    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.sourceNode?.disconnect();
    this.analyser?.disconnect();
    if (this.audioEl) {
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.streamDest = null;
    this.freqData = null;
  }
}
