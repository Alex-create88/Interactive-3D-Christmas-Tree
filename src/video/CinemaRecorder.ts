import { resolvePosterCopy } from '../config';

export interface RecorderFrameState {
  posterAlpha: number;
  letterbox: boolean;
}

const CODEC_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

function pickBestMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of CODEC_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

/**
 * Native 60fps high-bitrate (12 Mbps) offscreen composite recorder.
 * Composites WebGL canvas + gilt-serif poster typography + optional 2.35:1 cinema bars
 * + live Web Audio (built-in score or dropped BGM) without recording the OS taskbar or REC dot.
 * Zero CPU/GPU cost while idle.
 */
export class CinemaRecorder {
  private compositeCanvas: HTMLCanvasElement;
  private ctx2d: CanvasRenderingContext2D | null;
  private mediaRecorder: MediaRecorder | null = null;
  private captureStream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private activeMimeType = 'video/webm';
  private pendingFilename = 'Alex-Merry-Christmas';
  private recording = false;

  constructor() {
    this.compositeCanvas = document.createElement('canvas');
    this.ctx2d = this.compositeCanvas.getContext('2d');
  }

  public isRecording(): boolean {
    return this.recording;
  }

  public start(webglCanvas: HTMLCanvasElement, audioStream: MediaStream | null): boolean {
    if (this.recording) return true;
    if (typeof MediaRecorder === 'undefined' || !this.ctx2d) return false;

    const srcW = Math.max(2, webglCanvas.width);
    const srcH = Math.max(2, webglCanvas.height);
    const isPortrait = srcH > srcW;
    const maxW = isPortrait ? 1080 : 1920;
    const maxH = isPortrait ? 1920 : 1080;
    const scale = Math.min(1, maxW / srcW, maxH / srcH);

    // Ensure even pixel dimensions for H.264 / VP9 encoders
    const outW = Math.max(2, Math.floor((srcW * scale) / 2) * 2);
    const outH = Math.max(2, Math.floor((srcH * scale) / 2) * 2);
    this.compositeCanvas.width = outW;
    this.compositeCanvas.height = outH;

    const mimeType = pickBestMimeType();
    this.activeMimeType = mimeType || 'video/webm';
    this.chunks = [];

    try {
      const videoStream = this.compositeCanvas.captureStream(60);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
      if (audioStream) {
        for (const t of audioStream.getAudioTracks()) {
          if (t.readyState === 'live') {
            tracks.push(t);
          }
        }
      }

      const mixed = new MediaStream(tracks);
      this.captureStream = videoStream;

      const options: MediaRecorderOptions = {
        videoBitsPerSecond: 12_000_000,
      };
      if (mimeType) {
        options.mimeType = mimeType;
      }

      const recorder = new MediaRecorder(mixed, options);
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };
      recorder.onstop = () => {
        this.finalizeDownload();
      };

      recorder.start(100);
      this.mediaRecorder = recorder;
      this.recording = true;
      return true;
    } catch {
      this.recording = false;
      this.mediaRecorder = null;
      return false;
    }
  }

  public captureFrame(webglCanvas: HTMLCanvasElement, state: RecorderFrameState): void {
    if (!this.recording || !this.ctx2d) return;
    const ctx = this.ctx2d;
    const w = this.compositeCanvas.width;
    const h = this.compositeCanvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(webglCanvas, 0, 0, w, h);

    if (state.posterAlpha > 0.01) {
      this.drawPosterTypography(ctx, w, h, Math.min(1, state.posterAlpha));
    }

    if (state.letterbox) {
      const barH = h > w ? h * 0.055 : Math.max(h * 0.045, (h - w / 2.35) * 0.5);
      ctx.fillStyle = '#010206';
      ctx.fillRect(0, 0, w, barH);
      ctx.fillRect(0, h - barH, w, barH);
    }
  }

  public stopAndDownload(baseFilename: string): void {
    if (!this.recording || !this.mediaRecorder) return;
    this.pendingFilename = baseFilename;
    this.recording = false;

    const recorder = this.mediaRecorder;
    this.mediaRecorder = null;

    try {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        this.finalizeDownload();
      }
    } catch {
      this.finalizeDownload();
    }
  }

  private drawPosterTypography(ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number): void {
    const copy = resolvePosterCopy();
    const isPortrait = h > w;

    ctx.save();
    ctx.globalAlpha = alpha;

    const x = isPortrait ? w * 0.5 : w * 0.088;
    const baseY = isPortrait ? h * 0.145 : h * 0.49;
    ctx.textAlign = isPortrait ? 'center' : 'left';
    ctx.textBaseline = 'middle';

    // Hairline gold ornament divider + tiny diamond star
    const ornY = baseY - (isPortrait ? h * 0.042 : h * 0.068);
    const lineW = Math.round(w * (isPortrait ? 0.08 : 0.032));
    const starGap = Math.round(w * 0.014);
    ctx.strokeStyle = 'rgba(247, 222, 176, 0.58)';
    ctx.lineWidth = Math.max(1, h * 0.0014);
    ctx.beginPath();
    if (isPortrait) {
      ctx.moveTo(x - starGap - lineW, ornY);
      ctx.lineTo(x - starGap, ornY);
      ctx.moveTo(x + starGap, ornY);
      ctx.lineTo(x + starGap + lineW, ornY);
    } else {
      ctx.moveTo(x, ornY);
      ctx.lineTo(x + lineW, ornY);
      ctx.moveTo(x + lineW + starGap * 2, ornY);
      ctx.lineTo(x + lineW * 2 + starGap * 2, ornY);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(247, 222, 176, 0.82)';
    ctx.font = `400 ${Math.round(Math.max(12, h * 0.013))}px Georgia, serif`;
    ctx.fillText('✦', isPortrait ? x : x + lineW + starGap, ornY);

    // Gilt-serif headline
    const headlinePx = Math.round(isPortrait ? Math.min(w * 0.072, 72) : Math.min(w * 0.038, 68));
    ctx.font = `italic 400 ${headlinePx}px "Cormorant Garamond", "Playfair Display", "Didot", Georgia, serif`;
    const grad = ctx.createLinearGradient(x, baseY - headlinePx, x + (isPortrait ? 0 : headlinePx * 5), baseY + headlinePx);
    grad.addColorStop(0, '#fffdf7');
    grad.addColorStop(0.55, '#f8e2b8');
    grad.addColorStop(1, '#deb676');
    ctx.fillStyle = grad;
    ctx.shadowColor = 'rgba(248, 216, 156, 0.28)';
    ctx.shadowBlur = 18;
    ctx.fillText(copy.headline, x, baseY);

    // Dedication
    ctx.shadowBlur = 0;
    if (copy.dedication.length > 0) {
      const dedPx = Math.round(Math.max(11, headlinePx * 0.22));
      ctx.font = `400 ${dedPx}px -apple-system, "SF Pro Text", "Helvetica Neue", sans-serif`;
      ctx.fillStyle = 'rgba(235, 226, 248, 0.72)';
      ctx.fillText(copy.dedication.split('').join(' '), x, baseY + headlinePx * 0.78);
    }

    // Blessing
    const blsPx = Math.round(Math.max(14, headlinePx * 0.34));
    ctx.font = `300 ${blsPx}px "Songti SC", "STSong", "Noto Serif SC", Georgia, serif`;
    ctx.fillStyle = 'rgba(248, 238, 220, 0.86)';
    ctx.shadowColor = 'rgba(248, 218, 170, 0.24)';
    ctx.shadowBlur = 14;
    ctx.fillText(copy.blessing, x, baseY + headlinePx * 1.38);

    ctx.restore();
  }

  private finalizeDownload(): void {
    const ext = this.activeMimeType.includes('mp4') ? 'mp4' : 'webm';
    if (this.chunks.length > 0) {
      const blob = new Blob(this.chunks, { type: this.activeMimeType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `${this.pendingFilename}.${ext}`;
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    this.chunks = [];
    if (this.captureStream) {
      for (const track of this.captureStream.getTracks()) {
        track.stop();
      }
      this.captureStream = null;
    }
  }

  public dispose(): void {
    if (this.recording && this.mediaRecorder) {
      this.recording = false;
      try {
        this.mediaRecorder.stop();
      } catch {
        // Ignore teardown error
      }
      this.mediaRecorder = null;
    }
    if (this.captureStream) {
      for (const track of this.captureStream.getTracks()) {
        track.stop();
      }
      this.captureStream = null;
    }
    this.chunks = [];
  }
}
