export type HandGestureKind = 'none' | 'point' | 'open' | 'fist' | 'victory' | 'pinch';

export interface HandFrameState {
  active: boolean;
  detected: boolean;
  gesture: HandGestureKind;
  ndcX: number;
  ndcY: number;
  screenX: number;
  screenY: number;
  orbitRate: number;
}

export interface HandGestureCallbacks {
  onOpenPalm: () => void;
  onClosedFist: () => void;
  onVictorySign: () => void;
  onPinchSpark: () => void;
  onStateChange?: (enabled: boolean, statusText: string) => void;
  onError?: (message: string) => void;
}

interface Landmark {
  x: number;
  y: number;
  z: number;
}

interface HandLandmarkerLike {
  detectForVideo: (
    video: HTMLVideoElement,
    timestampMs: number,
  ) => { landmarks?: Landmark[][] };
  close: () => void;
}

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const GESTURE_LABELS: Record<HandGestureKind, string> = {
  none: '等待手势...',
  point: '☝️ 拂星互动',
  open: '🖐️ 漫天星河',
  fist: '✊ 星尘聚树',
  victory: '✌️ 拼字爱心',
  pinch: '👌 烟花换色',
};

function dist2D(a: Landmark, b: Landmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Self-hosted local MediaPipe HandLandmarker air-gesture engine:
 * - Loads WASM & float16 model 100% locally from /mediapipe/ (zero external CDN lag)
 * - Runs at ~28fps on 320x240 webcam feed so Three.js stays rock-solid 60fps on Intel Arc
 * - Hysteresis + hold-debounced 5-gesture recognizer (Open Palm, Fist, Victory, Pinch, Point/Orbit)
 * - Renders a sleek optional glowing wireframe hand skeleton in a mini glass PIP preview
 */
export class HandGestureController {
  private readonly callbacks: HandGestureCallbacks;
  private landmarker: HandLandmarkerLike | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewCtx: CanvasRenderingContext2D | null = null;
  private statusLabelEl: HTMLElement | null = null;

  private isEnabled = false;
  private isInitializing = false;
  private isDisposed = false;
  private lastDetectMs = 0;
  private lastVideoTime = -1;

  // Smoothed mirrored pointer & gesture debounce state
  private detected = false;
  private currentGesture: HandGestureKind = 'none';
  private smoothScreenX = 0.5;
  private smoothScreenY = 0.5;
  private smoothOrbitRate = 0;

  private candidateGesture: HandGestureKind = 'none';
  private candidateHoldSec = 0;
  private lastTriggeredMode: 'open' | 'fist' | null = null;
  private victoryCooldown = 0;
  private pinchCooldown = 0;
  private lostHandTimer = 0;

  constructor(callbacks: HandGestureCallbacks) {
    this.callbacks = callbacks;
  }

  public get enabled(): boolean {
    return this.isEnabled;
  }

  public get initializing(): boolean {
    return this.isInitializing;
  }

  public attachPreview(canvas: HTMLCanvasElement, statusLabel: HTMLElement): void {
    this.previewCanvas = canvas;
    this.previewCtx = canvas.getContext('2d');
    this.statusLabelEl = statusLabel;
  }

  public async toggle(): Promise<boolean> {
    if (this.isDisposed || this.isInitializing) return this.isEnabled;
    if (this.isEnabled) {
      this.disable();
      return false;
    }
    return this.enable();
  }

  public async enable(): Promise<boolean> {
    if (this.isDisposed || this.isEnabled || this.isInitializing) return this.isEnabled;
    this.isInitializing = true;
    this.callbacks.onStateChange?.(false, '正在唤醒手势识别...');

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('NO_CAMERA_API');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });

      if (this.isDisposed) {
        stream.getTracks().forEach((t) => t.stop());
        this.isInitializing = false;
        return false;
      }

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      await video.play();

      await this.ensureLandmarker();

      if (this.isDisposed) {
        stream.getTracks().forEach((t) => t.stop());
        this.isInitializing = false;
        return false;
      }

      this.stream = stream;
      this.videoEl = video;
      this.isEnabled = true;
      this.isInitializing = false;
      this.detected = false;
      this.currentGesture = 'none';
      this.candidateGesture = 'none';
      this.candidateHoldSec = 0;
      this.lastTriggeredMode = null;
      this.lastVideoTime = -1;
      this.lastDetectMs = 0;

      if (this.statusLabelEl) {
        this.statusLabelEl.textContent = GESTURE_LABELS.none;
      }
      this.callbacks.onStateChange?.(true, '隔空手势已开启');
      return true;
    } catch (err) {
      this.isInitializing = false;
      this.disable();
      const msg =
        err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
          ? '摄像头权限未开启，请在浏览器地址栏允许访问摄像头'
          : '未检测到可用摄像头，请连接摄像头后重试';
      this.callbacks.onError?.(msg);
      return false;
    }
  }

  public disable(): void {
    this.isEnabled = false;
    this.detected = false;
    this.currentGesture = 'none';
    this.smoothOrbitRate = 0;
    this.candidateGesture = 'none';
    this.candidateHoldSec = 0;
    this.lastTriggeredMode = null;

    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.pause();
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    if (this.previewCtx && this.previewCanvas) {
      this.previewCtx.clearRect(0, 0, this.previewCanvas.width, this.previewCanvas.height);
    }
    this.callbacks.onStateChange?.(false, '隔空手势已关闭');
  }

  public update(dt: number, nowMs: number): HandFrameState {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.victoryCooldown = Math.max(0, this.victoryCooldown - safeDt);
    this.pinchCooldown = Math.max(0, this.pinchCooldown - safeDt);

    if (!this.isEnabled || !this.landmarker || !this.videoEl || this.videoEl.readyState < 2) {
      return {
        active: this.isEnabled,
        detected: false,
        gesture: 'none',
        ndcX: 0,
        ndcY: 0,
        screenX: 0.5,
        screenY: 0.5,
        orbitRate: 0,
      };
    }

    // Throttle MediaPipe inference to ~28fps (36ms) so WebGL stays locked at 60fps
    if (nowMs - this.lastDetectMs >= 36 && this.videoEl.currentTime !== this.lastVideoTime) {
      this.lastDetectMs = nowMs;
      this.lastVideoTime = this.videoEl.currentTime;

      try {
        const result = this.landmarker.detectForVideo(this.videoEl, nowMs);
        const hand = result.landmarks?.[0];
        if (hand && hand.length >= 21) {
          this.detected = true;
          this.lostHandTimer = 0;
          this.processLandmarks(hand, 0.036);
          this.drawPreview(hand);
        } else {
          this.lostHandTimer += 0.036;
          if (this.lostHandTimer > 0.28) {
            this.detected = false;
            this.currentGesture = 'none';
            this.candidateGesture = 'none';
            this.candidateHoldSec = 0;
            this.lastTriggeredMode = null;
            this.smoothOrbitRate *= 0.82;
            if (this.statusLabelEl) {
              this.statusLabelEl.textContent = GESTURE_LABELS.none;
            }
          }
          this.drawPreview(null);
        }
      } catch {
        // Ignore transient MediaPipe frame errors
      }
    }

    if (!this.detected) {
      this.smoothOrbitRate *= Math.exp(-safeDt * 6.0);
    }

    return {
      active: this.isEnabled,
      detected: this.detected,
      gesture: this.currentGesture,
      ndcX: this.smoothScreenX * 2 - 1,
      ndcY: -(this.smoothScreenY * 2 - 1),
      screenX: this.smoothScreenX,
      screenY: this.smoothScreenY,
      orbitRate: this.smoothOrbitRate,
    };
  }

  private async ensureLandmarker(): Promise<void> {
    if (this.landmarker) return;

    const visionPkg = await import('@mediapipe/tasks-vision');
    const fileset = await visionPkg.FilesetResolver.forVisionTasks('/mediapipe/wasm');

    const baseOpts = {
      modelAssetPath: '/mediapipe/hand_landmarker.task',
    };

    try {
      this.landmarker = await visionPkg.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { ...baseOpts, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.58,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
    } catch {
      // Automatic fallback to CPU delegate if WebGL delegate fails on restricted GPUs
      this.landmarker = await visionPkg.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { ...baseOpts, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.58,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
    }
  }

  private classifyGesture(lm: Landmark[]): HandGestureKind {
    const wrist = lm[0];
    const palmSize = Math.max(0.04, dist2D(lm[9], wrist));

    const isExtended = (tipIdx: number, pipIdx: number): boolean => {
      const tipD = dist2D(lm[tipIdx], wrist);
      const pipD = dist2D(lm[pipIdx], wrist);
      return tipD > pipD * 1.12 && tipD > palmSize * 1.32;
    };

    const isCurled = (tipIdx: number, pipIdx: number): boolean => {
      const tipD = dist2D(lm[tipIdx], wrist);
      const pipD = dist2D(lm[pipIdx], wrist);
      return tipD < pipD * 1.04 || tipD < palmSize * 1.15;
    };

    const idxExt = isExtended(8, 6);
    const midExt = isExtended(12, 10);
    const rngExt = isExtended(16, 14);
    const pnkExt = isExtended(20, 18);

    const idxCurled = isCurled(8, 6);
    const midCurled = isCurled(12, 10);
    const rngCurled = isCurled(16, 14);
    const pnkCurled = isCurled(20, 18);

    // 1. Thumb-Index Pinch (while remaining fingers are not tightly fisted)
    const pinchRatio = dist2D(lm[4], lm[8]) / palmSize;
    if (pinchRatio < 0.34 && (midExt || rngExt || pnkExt)) {
      return 'pinch';
    }

    // 2. Open Palm (all 4 fingers clearly extended + thumb spread)
    const thumbSpread = dist2D(lm[4], lm[5]) / palmSize;
    if (idxExt && midExt && rngExt && pnkExt && thumbSpread > 0.38) {
      return 'open';
    }

    // 3. Closed Fist (all 4 fingers curled tightly)
    const maxTipRatio = Math.max(
      dist2D(lm[8], wrist),
      dist2D(lm[12], wrist),
      dist2D(lm[16], wrist),
      dist2D(lm[20], wrist),
    ) / palmSize;
    if (idxCurled && midCurled && rngCurled && pnkCurled && maxTipRatio < 1.28) {
      return 'fist';
    }

    // 4. Victory / Peace Sign (index + middle extended and parted, ring + pinky curled)
    const vSpread = dist2D(lm[8], lm[12]) / palmSize;
    if (idxExt && midExt && rngCurled && pnkCurled && vSpread > 0.28) {
      return 'victory';
    }

    return 'point';
  }

  private processLandmarks(lm: Landmark[], stepDt: number): void {
    const rawGesture = this.classifyGesture(lm);

    // Track mirrored index tip for point/pinch, or mirrored palm center for open/fist
    const anchor = rawGesture === 'open' || rawGesture === 'fist' ? lm[9] : lm[8];
    const targetX = Math.max(0.02, Math.min(0.98, 1.0 - anchor.x));
    const targetY = Math.max(0.02, Math.min(0.98, anchor.y));

    const smoothAlpha = 0.36;
    this.smoothScreenX += (targetX - this.smoothScreenX) * smoothAlpha;
    this.smoothScreenY += (targetY - this.smoothScreenY) * smoothAlpha;

    // Gentle deadzone-mapped horizontal orbit control when hand moves left/right of center
    const offsetX = (this.smoothScreenX - 0.5) * 2.0; // -1..+1
    const deadzone = 0.22;
    let targetOrbit = 0;
    if (Math.abs(offsetX) > deadzone) {
      const mag = (Math.abs(offsetX) - deadzone) / (1.0 - deadzone);
      targetOrbit = Math.sign(offsetX) * mag * mag;
    }
    this.smoothOrbitRate += (targetOrbit - this.smoothOrbitRate) * 0.22;

    if (rawGesture === this.candidateGesture) {
      this.candidateHoldSec += stepDt;
    } else {
      this.candidateGesture = rawGesture;
      this.candidateHoldSec = stepDt;
    }

    // Debounced gesture transitions to prevent flicker
    if (rawGesture === 'pinch' && this.candidateHoldSec >= 0.09 && this.pinchCooldown <= 0) {
      this.currentGesture = 'pinch';
      this.pinchCooldown = 1.45;
      this.callbacks.onPinchSpark();
    } else if (rawGesture === 'open' && this.candidateHoldSec >= 0.30) {
      this.currentGesture = 'open';
      if (this.lastTriggeredMode !== 'open') {
        this.lastTriggeredMode = 'open';
        this.callbacks.onOpenPalm();
      }
    } else if (rawGesture === 'fist' && this.candidateHoldSec >= 0.30) {
      this.currentGesture = 'fist';
      if (this.lastTriggeredMode !== 'fist') {
        this.lastTriggeredMode = 'fist';
        this.callbacks.onClosedFist();
      }
    } else if (rawGesture === 'victory' && this.candidateHoldSec >= 0.36 && this.victoryCooldown <= 0) {
      this.currentGesture = 'victory';
      this.victoryCooldown = 2.2;
      this.callbacks.onVictorySign();
    } else if (rawGesture === 'point' && this.candidateHoldSec >= 0.14) {
      this.currentGesture = 'point';
    }

    if (this.statusLabelEl) {
      this.statusLabelEl.textContent = GESTURE_LABELS[this.currentGesture];
    }
  }

  private drawPreview(lm: Landmark[] | null): void {
    const canvas = this.previewCanvas;
    const ctx = this.previewCtx;
    const video = this.videoEl;
    if (!canvas || !ctx || !video) return;

    const w = canvas.width;
    const h = canvas.height;

    ctx.save();
    ctx.clearRect(0, 0, w, h);

    // Subtle dark-dimmed mirrored webcam backdrop
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.globalAlpha = 0.28;
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();

    if (!lm) return;

    // Glowing holographic cyan-gold hand wireframe
    const isWarm = this.currentGesture === 'pinch' || this.currentGesture === 'victory';
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = isWarm ? 'rgba(255, 224, 162, 0.85)' : 'rgba(154, 218, 255, 0.82)';
    ctx.shadowColor = isWarm ? 'rgba(255, 210, 140, 0.65)' : 'rgba(130, 200, 255, 0.65)';
    ctx.shadowBlur = 7;

    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const pA = lm[a];
      const pB = lm[b];
      ctx.moveTo((1 - pA.x) * w, pA.y * h);
      ctx.lineTo((1 - pB.x) * w, pB.y * h);
    }
    ctx.stroke();

    // Luminous fingertip jewel nodes
    const tips = [4, 8, 12, 16, 20];
    for (let i = 0; i < lm.length; i++) {
      const p = lm[i];
      const isTip = tips.includes(i);
      ctx.beginPath();
      ctx.arc((1 - p.x) * w, p.y * h, isTip ? 2.8 : 1.5, 0, Math.PI * 2);
      ctx.fillStyle = isTip ? '#fff7e0' : 'rgba(196, 232, 255, 0.85)';
      ctx.fill();
    }
    ctx.restore();
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.disable();
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore landmarker close error
      }
      this.landmarker = null;
    }
  }
}
