import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

import {
  ATMOSPHERE_FOG_COLOR,
  ATMOSPHERE_FOG_DENSITY,
  createBackdropAtmosphere,
  type BackdropAtmosphereHandle,
} from './BackdropAtmosphere';
import {
  createParticleTree,
  TREE_BASE_Y,
  TREE_HEIGHT,
  type ParticleTreeHandle,
} from './ParticleTree';
import { createVolumetricCoreAura, type VolumetricCoreAuraHandle } from './VolumetricCoreAura';
import { createSpiralRibbons, type SpiralRibbonsHandle } from './SpiralRibbons';
import { createCrystalTopper, type CrystalTopperHandle } from './CrystalTopper';
import { createCrystalOrnaments, type CrystalOrnamentsHandle } from './CrystalOrnaments';
import { createAmbientDust, type AmbientDustHandle } from './AmbientDust';
import { createCelestialTheater, type CelestialTheaterHandle } from './CelestialTheater';
import { createReflectiveFloor, type ReflectiveFloorHandle } from './ReflectiveFloor';
import { CinemaFinishShader } from '../postprocessing/CinemaFinishShader';
import { AmbientAudioEngine } from '../audio/AmbientAudioEngine';
import { MusicBeatAnalyzer } from '../audio/MusicBeatAnalyzer';
import { CinemaRecorder } from '../video/CinemaRecorder';
import { HandGestureController, type HandFrameState } from '../interaction/HandGestureController';
import {
  createControlDock,
  type CameraPresetId,
  type ControlDockHandle,
} from '../ui/ControlDock';
import { resolveInitialSceneParams, resolveOpeningTitle } from '../config';

const MAX_PIXEL_RATIO = 1.5;
const MIN_ADAPTIVE_PIXEL_RATIO = 1.0;
const INTRO_DURATION = 4.0;
const MORPH_DURATION = 2.6;
const TEXT_MORPH_DURATION = 1.55;
const DIRECTOR_MORPH_DURATION = 2.0;
const DIRECTOR_REEL_DURATION = 25.8;
const HUE_WAVE_DURATION = 0.95;
const CAMERA_CUT_DURATION = 1.75;
const AUTO_DRIFT_IDLE_DELAY = 8.5;

const BASE_FOV = 38.0;
const GALAXY_FOV = 47.0;

const PRESET_FOVS: Record<CameraPresetId | 'poster', number> = {
  hero: 38.0,
  detail: 31.8,
  halo: 41.0,
  poster: 36.5,
};

// 4 pure crystal & nocturnal aurora palettes: Glacier Sapphire, Starlight Periwinkle, Dreamy Lavender, Polar Aurora Ice
const COUTURE_PALETTES = [0.0, 0.48, 0.86, -0.48];

// 11-keyframe 420-degree helical crane-and-orbit cinema reel with poised opening & 3D Constellation Name climax
// [time, theta, phi, radius, targetX16x9, targetY16x9, fov, focusRangeScale]
const DIRECTOR_KEYFRAMES: ReadonlyArray<readonly [number, number, number, number, number, number, number, number]> = [
  [0.0,  -0.82, 1.44, 21.8,  0.00, 3.55, 41.0, 0.95],
  [5.2,  -0.18, 1.40, 21.4,  0.00, 4.05, 38.0, 1.00],
  [7.8,   0.68, 1.29, 10.2,  0.00, 5.05, 31.0, 0.56],
  [10.0,  1.65, 0.78, 11.6,  0.00, 5.75, 35.0, 0.80],
  [12.6,  2.65, 1.05, 25.8,  0.00, 4.65, 47.5, 1.35],
  [14.6,  3.25, 1.24, 28.4,  0.00, 5.55, 47.0, 1.45],
  [17.6,  3.95, 1.24, 28.8,  0.00, 5.55, 46.5, 1.45],
  [19.4,  4.68, 1.18, 26.6,  0.00, 4.45, 44.5, 1.30],
  [21.4,  5.58, 1.32, 22.4, -1.25, 4.12, 38.8, 1.05],
  [23.6,  6.20, 1.39, 21.6, -2.24, 4.03, 36.8, 1.05],
  [25.8,  6.30, 1.40, 21.8, -2.35, 4.02, 36.5, 1.10],
];

function wrapHueAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function easeCinemaCut(t: number): number {
  // Exact C1 responsive departure + long silky fluid-head tripod settle
  const s = t * t * (3 - 2 * t);
  return 1 - Math.pow(1 - s, 2.15);
}

// Monotone Fritsch-Carlson cubic Hermite interpolation over non-uniform keyframe times
function sampleDirectorChannel(colIdx: number, t: number): number {
  const kfs = DIRECTOR_KEYFRAMES;
  const n = kfs.length;
  if (t <= kfs[0][0]) return kfs[0][colIdx];
  if (t >= kfs[n - 1][0]) return kfs[n - 1][colIdx];

  const slopes: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dt = Math.max(0.0001, kfs[i + 1][0] - kfs[i][0]);
    slopes[i] = (kfs[i + 1][colIdx] - kfs[i][colIdx]) / dt;
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0] * 0.5;
  tangents[n - 1] = 0; // Zero-velocity cushioned rest on finale poster frame
  for (let i = 1; i < n - 1; i++) {
    const sPrev = slopes[i - 1];
    const sNext = slopes[i];
    if (sPrev * sNext <= 0) {
      tangents[i] = 0;
    } else {
      const avg = 0.5 * (sPrev + sNext);
      const maxMag = 3.0 * Math.min(Math.abs(sPrev), Math.abs(sNext));
      tangents[i] = Math.max(-maxMag, Math.min(maxMag, avg));
    }
  }

  let seg = 0;
  for (let i = 0; i < n - 1; i++) {
    if (t >= kfs[i][0] && t <= kfs[i + 1][0]) {
      seg = i;
      break;
    }
  }

  const h = Math.max(0.0001, kfs[seg + 1][0] - kfs[seg][0]);
  const u = (t - kfs[seg][0]) / h;
  const u2 = u * u;
  const u3 = u2 * u;

  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;

  return (
    h00 * kfs[seg][colIdx] +
    h10 * h * tangents[seg] +
    h01 * kfs[seg + 1][colIdx] +
    h11 * h * tangents[seg + 1]
  );
}

interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraPose> = {
  hero: {
    position: new THREE.Vector3(2.6, 3.85, 20.6),
    target: new THREE.Vector3(0, 3.95, 0),
  },
  detail: {
    position: new THREE.Vector3(4.8, 4.95, 13.4),
    target: new THREE.Vector3(0, 6.05, 0),
  },
  halo: {
    position: new THREE.Vector3(0.4, 15.8, 10.6),
    target: new THREE.Vector3(0, 3.85, 0),
  },
};

const INTRO_START_POSE: CameraPose = {
  position: new THREE.Vector3(-6.2, 2.15, 20.6),
  target: new THREE.Vector3(0, 3.65, 0),
};

interface ActiveCameraTransition {
  startSpherical: THREE.Spherical;
  endSpherical: THREE.Spherical;
  deltaTheta: number;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
  isIntro: boolean;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeInOutQuart(t: number): number {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

export interface LuminaTreeController {
  setHueShift: (radians: number) => void;
  getHueShift: () => number;
  triggerPaletteWave: (targetRadians: number, withSalvo?: boolean) => void;
  setCameraPreset: (preset: CameraPresetId) => void;
  toggleMorph: () => void;
  setGalaxyMode: (galaxy: boolean) => void;
  isGalaxyMode: () => boolean;
  toggleConstellationMode: () => void;
  toggleLetterbox: () => void;
  toggleVideoRecording: () => void;
  toggleHandGesture: () => Promise<boolean>;
  setPosterMode: (enabled: boolean) => void;
  togglePosterMode: () => void;
  startDirectorReel: () => void;
  stopDirectorReel: () => void;
  toggleDirectorReel: () => void;
  replayIntro: () => void;
  captureSnapshot: () => void;
  dispose: () => void;
}

export class TreeSceneApp implements LuminaTreeController {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly cinemaFinishPass: ShaderPass;
  private readonly backdrop: BackdropAtmosphereHandle;
  private readonly celestial: CelestialTheaterHandle;
  private readonly coreAura: VolumetricCoreAuraHandle;
  private readonly tree: ParticleTreeHandle;
  private readonly ribbons: SpiralRibbonsHandle;
  private readonly crystalTopper: CrystalTopperHandle;
  private readonly ornaments: CrystalOrnamentsHandle;
  private readonly ambientDust: AmbientDustHandle;
  private readonly floor: ReflectiveFloorHandle;
  private readonly audio: AmbientAudioEngine;
  private readonly musicBeat: MusicBeatAnalyzer;
  private readonly cinemaRecorder: CinemaRecorder;
  private readonly handGesture: HandGestureController;
  private readonly audioFileInput: HTMLInputElement;
  private readonly dock: ControlDockHandle;

  // Narrative & optics choreography state
  private animationFrameId = 0;
  private elapsedTime = 0;
  private lastTimestamp = 0;
  private introElapsed = 0;
  private morphProgress = 0;
  private morphTarget = 0;
  private textMorphProgress = 0;
  private textMorphTarget = 0;
  private constellationYaw = 0;
  private posterAlpha = 0;
  private isLetterbox = false;
  private impactPending = false;
  private autoStopRecordAtEnd = false;
  private recordEndTailTimer = -1;
  private dragDepth = 0;
  private hueShift = 0;
  private paletteIndex = 0;
  private hueWaveActive = false;
  private hueWaveElapsed = 0;
  private hueWaveFrom = 0;
  private hueWaveTo = 0;
  private isPosterMode = false;
  private isDirectorPlaying = false;
  private directorElapsed = 0;
  private directorCueMask = 0;
  private activeTransition: ActiveCameraTransition | null = null;
  private isDisposed = false;

  // Dynamic rack-focus & FOV/roll breathing state
  private smoothFocusDistance = 19.5;
  private smoothFocusRange = 3.2;
  private activePresetFov = BASE_FOV;
  private currentFov = BASE_FOV;
  private currentCameraRoll = 0;
  private prevCameraTheta = 0;
  private reelFocusScale = 1.0;

  // Art-gallery slow idle showcase drift
  private lastUserInteractionTime = 0;
  private autoDriftWeight = 0;

  // Silent adaptive performance guard & WebGL context recovery
  private adaptivePixelRatioCap = MAX_PIXEL_RATIO;
  private perfSampleTime = 0;
  private perfFrameCount = 0;
  private perfHighHeadroomTime = 0;
  private isContextLost = false;
  private pendingSnapshot = false;

  // Cursor 3D spatial perturbation state (zero per-frame allocations)
  private readonly raycaster = new THREE.Raycaster();
  private readonly interactionPlane = new THREE.Plane();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly targetCursorPos = new THREE.Vector3(0, 4, 0);
  private readonly smoothCursorPos = new THREE.Vector3(0, 4, 0);
  private readonly prevCursorPos = new THREE.Vector3(0, 4, 0);
  private readonly smoothCursorVel = new THREE.Vector3(0, 0, 0);
  private readonly scratchVecA = new THREE.Vector3();
  private readonly scratchVecB = new THREE.Vector3();
  private readonly scratchSpherical = new THREE.Spherical();
  private isPointerOverCanvas = false;
  private isOrbitDragging = false;
  private lastPointerMoveTime = -10;
  private cursorStrength = 0;

  constructor(container: HTMLElement) {
    this.container = container;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    const pixelRatio = this.getClampedPixelRatio();

    // 1. WebGLRenderer strictly capped for Intel Arc 60fps & ACES Filmic cinema color
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(ATMOSPHERE_FOG_COLOR, 1);
    this.renderer.transmissionResolutionScale = 0.5;

    container.appendChild(this.renderer.domElement);

    // 2. Scene & subtle exponential midnight studio fog
    this.scene = new THREE.Scene();
    this.scene.background = ATMOSPHERE_FOG_COLOR.clone();
    this.scene.fog = new THREE.FogExp2(ATMOSPHERE_FOG_COLOR.getHex(), ATMOSPHERE_FOG_DENSITY);

    // 3. Cinema-proportioned camera starting at the low-angle opening narrative pose
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, width / height, 0.25, 160);
    this.camera.position.copy(INTRO_START_POSE.position);

    // 4. High-smoothness damped OrbitControls (floor clamp + zoom limits)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(INTRO_START_POSE.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.042;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.62;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 7.0;
    this.controls.maxDistance = 44.0;
    this.controls.minPolarAngle = 0.16;
    this.controls.maxPolarAngle = Math.PI * 0.492;
    this.controls.update();

    this.controls.addEventListener('start', this.handleOrbitStart);
    this.controls.addEventListener('end', this.handleOrbitEnd);

    // 5. Scene Layers
    this.backdrop = createBackdropAtmosphere();
    this.scene.add(this.backdrop.mesh);

    this.celestial = createCelestialTheater(pixelRatio);
    this.scene.add(this.celestial.group);

    this.coreAura = createVolumetricCoreAura();
    this.scene.add(this.coreAura.mesh);

    this.tree = createParticleTree(pixelRatio);
    this.scene.add(this.tree.points);

    this.ribbons = createSpiralRibbons(pixelRatio);
    this.scene.add(this.ribbons.points);

    this.crystalTopper = createCrystalTopper(this.renderer);
    this.scene.add(this.crystalTopper.group);

    this.ornaments = createCrystalOrnaments(this.crystalTopper.envMap);
    this.scene.add(this.ornaments.mesh);

    this.ambientDust = createAmbientDust(pixelRatio);
    this.scene.add(this.ambientDust.points);

    this.floor = createReflectiveFloor();
    this.scene.add(this.floor.mesh);

    // 6. HDR Selective Bloom + ACESFilmic Output + 65mm Cinema Optical Finishing Pipeline
    const composerTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
      {
        type: THREE.HalfFloatType,
        samples: 4,
      },
    );

    this.composer = new EffectComposer(this.renderer, composerTarget);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.54, // strength
      0.45, // radius
      0.78, // threshold
    );
    this.composer.addPass(this.bloomPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);

    this.cinemaFinishPass = new ShaderPass(CinemaFinishShader);
    this.composer.addPass(this.cinemaFinishPass);

    // 7. Procedural Synesthetic Web Audio, Local BGM Beat Sync, 60fps Recorder, Air Gestures & Minimalist Glass Dock
    this.audio = new AmbientAudioEngine();
    this.musicBeat = new MusicBeatAnalyzer();
    this.cinemaRecorder = new CinemaRecorder();
    this.handGesture = new HandGestureController({
      onOpenPalm: () => {
        this.markUserInteraction();
        if (this.isDirectorPlaying) {
          this.stopDirectorReel();
        }
        this.setGalaxyMode(true);
      },
      onClosedFist: () => {
        this.markUserInteraction();
        if (this.isDirectorPlaying) {
          this.stopDirectorReel();
        }
        this.textMorphTarget = 0.0;
        this.setGalaxyMode(false);
      },
      onVictorySign: () => {
        this.markUserInteraction();
        this.toggleConstellationMode();
      },
      onPinchSpark: () => {
        this.markUserInteraction();
        this.paletteIndex = (this.paletteIndex + 1) % COUTURE_PALETTES.length;
        this.triggerPaletteWave(COUTURE_PALETTES[this.paletteIndex], true);
      },
      onStateChange: (enabled, statusText) => {
        if (!enabled && statusText.includes('唤醒')) {
          this.dock.setHandGestureLoading(true);
          return;
        }
        this.dock.setHandGestureEnabled(enabled);
        if (enabled) {
          this.dock.showToast('隔空手势已开启 · 🖐️星河 / ✊聚树 / ✌️爱心 / 👌烟花', 4200);
        }
      },
      onError: (message) => {
        this.dock.setHandGestureEnabled(false);
        this.dock.setHandGestureLoading(false);
        this.dock.showToast(message, 4200);
      },
    });

    this.audioFileInput = document.createElement('input');
    this.audioFileInput.type = 'file';
    this.audioFileInput.accept = 'audio/*';
    this.audioFileInput.style.display = 'none';
    this.audioFileInput.addEventListener('change', this.handleAudioFilePicked);
    container.appendChild(this.audioFileInput);

    this.dock = createControlDock(container, {
      onSelectPreset: (preset) => {
        this.markUserInteraction();
        this.setCameraPreset(preset);
        const presetIdx = preset === 'hero' ? 0 : preset === 'detail' ? 1 : 2;
        this.audio.playCameraChime(presetIdx);
      },
      onToggleMorph: () => {
        this.markUserInteraction();
        this.toggleMorph();
      },
      onToggleDirectorReel: () => {
        this.markUserInteraction();
        this.toggleDirectorReel();
      },
      onHueChange: (radians) => {
        this.markUserInteraction();
        this.setHueShift(radians);
      },
      onHueReset: () => {
        this.markUserInteraction();
        this.paletteIndex = 0;
        this.setHueShift(0);
        this.audio.playCameraChime(0);
      },
      onToggleHandGesture: () => {
        this.markUserInteraction();
        return this.toggleHandGesture();
      },
      onToggleAudio: () => {
        this.markUserInteraction();
        return this.audio.toggle();
      },
    });

    const { canvas: handPipCanvas, label: handPipLabel } = this.dock.getHandPreviewElements();
    this.handGesture.attachPreview(handPipCanvas, handPipLabel);

    // 8. Apply optional URL params (?hue=...&mode=galaxy&poster=1) & launch 4s opening intro glide
    const initialParams = resolveInitialSceneParams();
    if (Math.abs(initialParams.hue) > 0.001) {
      this.setHueShift(initialParams.hue);
    }
    if (initialParams.poster) {
      this.introElapsed = INTRO_DURATION;
      this.isPosterMode = true;
      this.activePresetFov = PRESET_FOVS.poster;
      this.dock.setActivePreset(null);
      this.dock.setPosterVisible(true);
      this.dock.clearOpeningTitle();
      const posterPose = this.adaptPoseForAspect(CAMERA_PRESETS.hero, true);
      this.camera.position.copy(posterPose.position);
      this.controls.target.copy(posterPose.target);
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = true;
    } else {
      if (initialParams.galaxy) {
        this.morphTarget = 1.0;
        this.dock.setGalaxyMode(true);
      }
      const introPose = this.adaptPoseForAspect(INTRO_START_POSE, false);
      this.camera.position.copy(introPose.position);
      this.controls.target.copy(introPose.target);
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = true;
      this.startCameraTransition(this.adaptPoseForAspect(CAMERA_PRESETS.hero, false), INTRO_DURATION, true);
    }

    // 9. Events & Render Loop
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('wheel', this.handlePassiveInteraction, { passive: true });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('dragenter', this.handleDragEnter);
    window.addEventListener('dragover', this.handleDragOver);
    window.addEventListener('dragleave', this.handleDragLeave);
    window.addEventListener('drop', this.handleFileDrop);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointermove', this.handleCanvasPointerMove, { passive: true });
    canvas.addEventListener('pointerleave', this.handleCanvasPointerLeave, { passive: true });
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.lastTimestamp = performance.now();
    this.animationFrameId = requestAnimationFrame(this.animate);
  }

  private getClampedPixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, this.adaptivePixelRatioCap);
  }

  public replayIntro(): void {
    this.markUserInteraction();
    if (this.isDirectorPlaying) {
      this.stopDirectorReel();
    }
    this.isPosterMode = false;
    this.activePresetFov = PRESET_FOVS.hero;
    this.dock.setPosterVisible(false);
    this.introElapsed = 0;
    this.impactPending = false;
    this.morphTarget = 0;
    this.morphProgress = 0;
    this.textMorphTarget = 0;
    this.textMorphProgress = 0;
    this.dock.setGalaxyMode(false);
    this.dock.setActivePreset('hero');

    const introPose = this.adaptPoseForAspect(INTRO_START_POSE, false);
    this.camera.position.copy(introPose.position);
    this.controls.target.copy(introPose.target);
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;

    this.startCameraTransition(this.adaptPoseForAspect(CAMERA_PRESETS.hero, false), INTRO_DURATION, true);
    this.dock.replayOpeningTitle();
  }

  public captureSnapshot(): void {
    this.pendingSnapshot = true;
  }

  private performSnapshotDownload(): void {
    try {
      const dataUrl = this.renderer.domElement.toDataURL('image/png');
      const { main } = resolveOpeningTitle();
      const safeName = main.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '-') || 'Christmas-Tree';
      const link = document.createElement('a');
      link.download = `${safeName}-Merry-Christmas.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      // Ignore snapshot failure in restricted contexts
    }
  }

  private markUserInteraction(): void {
    this.lastUserInteractionTime = this.elapsedTime;
    this.autoDriftWeight = 0;
  }

  public setHueShift(radians: number): void {
    this.hueWaveActive = false;
    this.hueShift = radians;
    this.backdrop.setHueShift(radians);
    this.celestial.setHueShift(radians);
    this.coreAura.setHueShift(radians);
    this.tree.setHueShift(radians);
    this.ribbons.setHueShift(radians);
    this.crystalTopper.setHueShift(radians);
    this.ornaments.setHueShift(radians);
    this.ambientDust.setHueShift(radians);
    this.floor.setHueShift(radians);
    this.dock.setHueValue(radians);
  }

  public getHueShift(): number {
    return this.hueShift;
  }

  public triggerPaletteWave(targetRadians: number, withSalvo = false): void {
    const wrapped = wrapHueAngle(targetRadians);
    this.hueWaveFrom = this.hueShift;
    this.hueWaveTo = wrapped;
    this.hueShift = wrapped;
    this.hueWaveElapsed = 0;
    this.hueWaveActive = true;
    this.dock.setHueValue(wrapped);
    this.audio.playPaletteWaveChime(this.paletteIndex);
    if (withSalvo) {
      this.celestial.triggerCelebrationSalvo();
    }
  }

  private updateHueWave(dt: number): void {
    if (!this.hueWaveActive) return;

    this.hueWaveElapsed += dt;
    const p = Math.min(1, this.hueWaveElapsed / HUE_WAVE_DURATION);
    const waveFront = -0.16 + p * 1.42;

    this.tree.setHueWave(this.hueWaveFrom, this.hueWaveTo, waveFront);
    this.ribbons.setHueWave(this.hueWaveFrom, this.hueWaveTo, waveFront);

    let delta = this.hueWaveTo - this.hueWaveFrom;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;

    const interpHue = this.hueWaveFrom + delta * easeInOutCubic(p);
    const starHue = this.hueWaveFrom + delta * smoothstep(0.68, 0.98, p);

    this.backdrop.setHueShift(interpHue);
    this.celestial.setHueShift(interpHue);
    this.coreAura.setHueShift(interpHue);
    this.ornaments.setHueShift(interpHue);
    this.ambientDust.setHueShift(interpHue);
    this.floor.setHueShift(interpHue);
    this.crystalTopper.setHueShift(starHue);

    if (p >= 1) {
      this.hueWaveActive = false;
      this.setHueShift(this.hueWaveTo);
    }
  }

  private adaptPoseForAspect(basePose: CameraPose, isPoster = false): CameraPose {
    const aspect = this.camera.aspect || 1.6;
    if (aspect >= 1.0) {
      if (!isPoster) return basePose;
      return {
        position: new THREE.Vector3(0.35, 3.98, 21.8),
        target: new THREE.Vector3(-2.35, 4.02, 0),
      };
    }

    const portraitScale = THREE.MathUtils.clamp(1.0 / Math.pow(Math.max(0.45, aspect), 0.46), 1.0, 1.34);
    if (isPoster) {
      return {
        position: new THREE.Vector3(0.4, 4.65, 20.6 * portraitScale),
        target: new THREE.Vector3(0, 5.15, 0),
      };
    }

    const offset = basePose.position.clone().sub(basePose.target).multiplyScalar(portraitScale);
    return {
      position: basePose.target.clone().add(offset),
      target: basePose.target.clone(),
    };
  }

  public setPosterMode(enabled: boolean): void {
    this.isPosterMode = enabled;
    this.dock.setPosterVisible(enabled);
    if (enabled) {
      if (this.morphTarget >= 0.5) {
        this.setGalaxyMode(false);
      }
      this.activePresetFov = PRESET_FOVS.poster;
      this.dock.setActivePreset(null);
      this.startCameraTransition(this.adaptPoseForAspect(CAMERA_PRESETS.hero, true), CAMERA_CUT_DURATION, false);
    }
  }

  public togglePosterMode(): void {
    if (this.isDirectorPlaying) {
      this.stopDirectorReel();
    }
    const next = !this.isPosterMode;
    this.setPosterMode(next);
    if (!next) {
      this.setCameraPreset('hero');
    }
    this.audio.playCameraChime(next ? 2 : 0);
  }

  public startDirectorReel(): void {
    this.markUserInteraction();
    this.isDirectorPlaying = true;
    this.directorElapsed = 0;
    this.directorCueMask = 0;
    this.isPosterMode = false;
    this.activeTransition = null;
    this.introElapsed = 0;
    this.impactPending = true;
    this.morphTarget = 0;
    this.morphProgress = 0;
    this.textMorphTarget = 0;
    this.textMorphProgress = 0;
    this.paletteIndex = 0;
    this.currentCameraRoll = 0;
    this.prevCameraTheta = DIRECTOR_KEYFRAMES[0][1];
    this.reelFocusScale = DIRECTOR_KEYFRAMES[0][7];

    this.dock.clearOpeningTitle();
    this.dock.setPosterVisible(false);
    this.dock.setGalaxyMode(false);
    this.dock.setActivePreset(null);
    this.dock.setDirectorPlaying(true);
    this.setHueShift(0);

    this.celestial.setCameraAzimuth(DIRECTOR_KEYFRAMES[0][1]);
    this.celestial.triggerImpactMeteor();
    this.audio.startDirectorScore();
    this.updateDirectorReel(0);
  }

  public stopDirectorReel(): void {
    if (!this.isDirectorPlaying) return;
    this.isDirectorPlaying = false;
    this.impactPending = false;
    this.currentCameraRoll = 0;
    this.reelFocusScale = 1.0;
    this.camera.up.set(0, 1, 0);
    this.dock.setDirectorPlaying(false);
    this.audio.stopDirectorScore();
    this.lastUserInteractionTime = this.elapsedTime;
  }

  public toggleDirectorReel(): void {
    if (this.isDirectorPlaying) {
      this.stopDirectorReel();
    } else {
      this.startDirectorReel();
    }
  }

  private getExportBaseName(): string {
    const { main } = resolveOpeningTitle();
    const safeName = main.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '-') || 'Christmas-Tree';
    return `${safeName}-Merry-Christmas`;
  }

  public toggleConstellationMode(): void {
    if (this.isDirectorPlaying) {
      this.stopDirectorReel();
    }
    const nextShow = this.textMorphTarget < 0.5;
    if (nextShow) {
      if (this.morphTarget < 0.5) {
        this.setGalaxyMode(true);
      }
      const curOffset = this.camera.position.clone().sub(new THREE.Vector3(0, 4.35, 0));
      this.constellationYaw = Math.atan2(curOffset.x, curOffset.z) + 0.24;
      this.textMorphTarget = 1.0;
      this.audio.playPaletteWaveChime(1);
    } else {
      this.textMorphTarget = 0.0;
      this.audio.playCameraChime(0);
    }
  }

  public toggleLetterbox(): void {
    this.isLetterbox = !this.isLetterbox;
    this.dock.setLetterboxEnabled(this.isLetterbox);
  }

  public async toggleHandGesture(): Promise<boolean> {
    return this.handGesture.toggle();
  }

  public toggleVideoRecording(): void {
    if (this.cinemaRecorder.isRecording()) {
      this.autoStopRecordAtEnd = false;
      if (this.recordEndTailTimer !== -1) {
        window.clearTimeout(this.recordEndTailTimer);
        this.recordEndTailTimer = -1;
      }
      this.cinemaRecorder.stopAndDownload(this.getExportBaseName());
      this.dock.setRecordingIndicator(false);
      return;
    }

    const audioStream = this.musicBeat.getMediaStream() ?? this.audio.getMediaStream();
    const started = this.cinemaRecorder.start(this.renderer.domElement, audioStream);
    if (!started) return;

    this.autoStopRecordAtEnd = true;
    this.dock.setRecordingIndicator(true);
    this.startDirectorReel();
  }

  private updateDirectorReel(dt: number): void {
    this.directorElapsed = Math.min(DIRECTOR_REEL_DURATION, this.directorElapsed + dt);
    const t = this.directorElapsed;

    // Poised Luxury Opening: meteor dives over 1.05s, strikes mirror lake at t = 0.92s -> liquid-diamond splash + stately rise
    if ((this.directorCueMask & 1) === 0 && t >= 0.92) {
      this.directorCueMask |= 1;
      this.impactPending = false;
      this.floor.triggerImpactSplash();
    }
    if ((this.directorCueMask & 2) === 0 && t >= 6.4) {
      this.directorCueMask |= 2;
      this.paletteIndex = 2;
      this.triggerPaletteWave(COUTURE_PALETTES[2], true);
    }
    if ((this.directorCueMask & 4) === 0 && t >= 10.2) {
      this.directorCueMask |= 4;
      this.setGalaxyMode(true);
      this.paletteIndex = 3;
      this.triggerPaletteWave(COUTURE_PALETTES[3], false);
    }
    if ((this.directorCueMask & 8) === 0 && t >= 13.2) {
      this.directorCueMask |= 8;
      // Latch yaw toward the mid-hold camera angle so 3D name reads upright & non-mirrored
      this.constellationYaw = sampleDirectorChannel(1, 16.1);
      this.textMorphTarget = 1.0;
      this.paletteIndex = 1;
      this.triggerPaletteWave(COUTURE_PALETTES[1], false);
    }
    if ((this.directorCueMask & 16) === 0 && t >= 18.2) {
      this.directorCueMask |= 16;
      this.textMorphTarget = 0.0;
      this.setGalaxyMode(false);
      this.paletteIndex = 0;
      this.triggerPaletteWave(COUTURE_PALETTES[0], false);
    }
    if ((this.directorCueMask & 32) === 0 && t >= 20.6) {
      this.directorCueMask |= 32;
      this.isPosterMode = true;
      this.activePresetFov = PRESET_FOVS.poster;
      this.dock.setPosterVisible(true);
      this.celestial.triggerCelebrationSalvo();
    }

    // Monotone Fritsch-Carlson cubic Hermite evaluation across all 11 non-uniform keyframes
    const theta = sampleDirectorChannel(1, t);
    const phi = THREE.MathUtils.clamp(sampleDirectorChannel(2, t), 0.2, Math.PI * 0.49);
    let radius = sampleDirectorChannel(3, t);
    let targetX = sampleDirectorChannel(4, t);
    let targetY = sampleDirectorChannel(5, t);
    const reelFov = sampleDirectorChannel(6, t);
    this.reelFocusScale = sampleDirectorChannel(7, t);

    const aspect = this.camera.aspect || 1.6;
    if (aspect < 1.0) {
      const portraitScale = THREE.MathUtils.clamp(1.0 / Math.pow(Math.max(0.45, aspect), 0.46), 1.0, 1.34);
      radius *= portraitScale;
      targetX = 0;
      const finaleBlend = smoothstep(19.0, 22.8, t);
      targetY = THREE.MathUtils.lerp(targetY, 5.15, finaleBlend);
    }

    this.controls.target.set(targetX, targetY, 0);
    this.scratchSpherical.set(radius, phi, theta);
    this.scratchVecA.setFromSpherical(this.scratchSpherical);
    this.camera.position.copy(this.controls.target).add(this.scratchVecA);

    // Smooth cinema lens focal-length breathing (42° wide -> 85mm macro -> 47° galaxy name -> 50mm poster)
    if (Math.abs(reelFov - this.currentFov) > 0.005) {
      this.currentFov += (reelFov - this.currentFov) * (1 - Math.exp(-Math.max(dt, 0.016) * 5.2));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Subtle damped Steadicam horizon banking proportional to angular sweep velocity
    const angularVel = dt > 0.0001 ? (theta - this.prevCameraTheta) / dt : 0;
    this.prevCameraTheta = theta;
    const settleFade = 1.0 - smoothstep(21.0, 24.6, t);
    const targetRoll = THREE.MathUtils.clamp(-angularVel * 0.052, -0.062, 0.062) * settleFade;
    this.currentCameraRoll += (targetRoll - this.currentCameraRoll) * (1 - Math.exp(-dt * 4.5));

    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.controls.target);
    if (Math.abs(this.currentCameraRoll) > 0.0002) {
      this.camera.rotateZ(this.currentCameraRoll);
    }

    if (this.directorElapsed >= DIRECTOR_REEL_DURATION) {
      this.isDirectorPlaying = false;
      this.currentCameraRoll = 0;
      this.reelFocusScale = 1.0;
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.controls.target);
      this.dock.setDirectorPlaying(false);
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = true;
      this.lastUserInteractionTime = this.elapsedTime;

      if (this.autoStopRecordAtEnd && this.cinemaRecorder.isRecording()) {
        this.autoStopRecordAtEnd = false;
        this.recordEndTailTimer = window.setTimeout(() => {
          this.recordEndTailTimer = -1;
          this.cinemaRecorder.stopAndDownload(this.getExportBaseName());
          this.dock.setRecordingIndicator(false);
        }, 800);
      }
    }
  }

  public setCameraPreset(preset: CameraPresetId): void {
    const pose = CAMERA_PRESETS[preset];
    if (!pose) return;
    if (this.isDirectorPlaying) {
      this.stopDirectorReel();
    }
    this.isPosterMode = false;
    this.textMorphTarget = 0.0;
    this.activePresetFov = PRESET_FOVS[preset];
    this.dock.setPosterVisible(false);
    this.dock.setActivePreset(preset);
    this.startCameraTransition(this.adaptPoseForAspect(pose, false), CAMERA_CUT_DURATION, false);
  }

  public toggleMorph(): void {
    if (this.isPosterMode && this.morphTarget < 0.5) {
      this.isPosterMode = false;
      this.dock.setPosterVisible(false);
    }
    this.setGalaxyMode(this.morphTarget < 0.5);
  }

  public setGalaxyMode(galaxy: boolean): void {
    const nextTarget = galaxy ? 1.0 : 0.0;
    if (nextTarget === this.morphTarget) return;
    if (!galaxy) {
      this.textMorphTarget = 0.0;
    }
    this.morphTarget = nextTarget;
    this.dock.setGalaxyMode(galaxy);
    this.audio.playMorphChime(galaxy);

    if (!this.isDirectorPlaying) {
      if (galaxy) {
        const aspect = this.camera.aspect || 1.6;
        const portraitScale =
          aspect < 1.0 ? THREE.MathUtils.clamp(1.0 / Math.pow(Math.max(0.45, aspect), 0.46), 1.0, 1.34) : 1.0;
        const galaxyTarget = new THREE.Vector3(0, 4.35, 0);
        const curOffset = this.camera.position.clone().sub(galaxyTarget);
        const curTheta = Math.atan2(curOffset.x, curOffset.z);
        const widePos = galaxyTarget
          .clone()
          .add(new THREE.Vector3().setFromSphericalCoords(27.5 * portraitScale, 1.06, curTheta + 0.24));

        this.dock.setActivePreset(null);
        this.startCameraTransition({ position: widePos, target: galaxyTarget }, MORPH_DURATION, false);
      } else if (!this.isPosterMode) {
        this.activePresetFov = PRESET_FOVS.hero;
        this.dock.setActivePreset('hero');
        this.startCameraTransition(this.adaptPoseForAspect(CAMERA_PRESETS.hero, false), 2.4, false);
      }
    }
  }

  public isGalaxyMode(): boolean {
    return this.morphTarget >= 0.5;
  }

  private startCameraTransition(goal: CameraPose, duration: number, isIntro: boolean): void {
    const startOffset = this.camera.position.clone().sub(this.controls.target);
    const endOffset = goal.position.clone().sub(goal.target);

    const startSpherical = new THREE.Spherical().setFromVector3(startOffset);
    const endSpherical = new THREE.Spherical().setFromVector3(endOffset);

    let deltaTheta = endSpherical.theta - startSpherical.theta;
    while (deltaTheta > Math.PI) deltaTheta -= Math.PI * 2;
    while (deltaTheta < -Math.PI) deltaTheta += Math.PI * 2;

    this.activeTransition = {
      startSpherical,
      endSpherical,
      deltaTheta,
      startTarget: this.controls.target.clone(),
      endTarget: goal.target.clone(),
      elapsed: 0,
      duration,
      isIntro,
    };
  }

  private readonly handleAudioFilePicked = (): void => {
    const file = this.audioFileInput.files?.[0];
    if (file) {
      this.musicBeat.loadFile(file);
    }
    this.audioFileInput.value = '';
  };

  private readonly handleDragEnter = (event: DragEvent): void => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    this.dragDepth++;
    this.dock.setDropVeilVisible(true);
  };

  private readonly handleDragOver = (event: DragEvent): void => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  private readonly handleDragLeave = (): void => {
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) {
      this.dock.setDropVeilVisible(false);
    }
  };

  private readonly handleFileDrop = (event: DragEvent): void => {
    event.preventDefault();
    this.dragDepth = 0;
    this.dock.setDropVeilVisible(false);
    const file = event.dataTransfer?.files?.[0];
    if (file && (file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name))) {
      this.musicBeat.loadFile(file);
    }
  };

  private readonly handlePassiveInteraction = (): void => {
    this.markUserInteraction();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    this.markUserInteraction();

    switch (event.key) {
      case '1':
        this.setCameraPreset('hero');
        this.audio.playCameraChime(0);
        break;
      case '2':
        this.setCameraPreset('detail');
        this.audio.playCameraChime(1);
        break;
      case '3':
        this.setCameraPreset('halo');
        this.audio.playCameraChime(2);
        break;
      case ' ':
        event.preventDefault();
        this.toggleMorph();
        break;
      case 'm':
      case 'M': {
        const nextAudio = this.audio.toggle();
        this.dock.setAudioEnabled(nextAudio);
        break;
      }
      case 'r':
      case 'R':
        this.replayIntro();
        break;
      case 's':
      case 'S':
        this.captureSnapshot();
        break;
      case 'p':
      case 'P':
        this.toggleDirectorReel();
        break;
      case 'c':
      case 'C':
        this.paletteIndex = (this.paletteIndex + 1) % COUTURE_PALETTES.length;
        this.triggerPaletteWave(COUTURE_PALETTES[this.paletteIndex], true);
        break;
      case '4':
        this.paletteIndex = 0;
        this.triggerPaletteWave(COUTURE_PALETTES[0], false);
        break;
      case '5':
        this.paletteIndex = 1;
        this.triggerPaletteWave(COUTURE_PALETTES[1], false);
        break;
      case '6':
        this.paletteIndex = 2;
        this.triggerPaletteWave(COUTURE_PALETTES[2], false);
        break;
      case '7':
        this.paletteIndex = 3;
        this.triggerPaletteWave(COUTURE_PALETTES[3], false);
        break;
      case 'b':
      case 'B':
        this.togglePosterMode();
        break;
      case 'n':
      case 'N':
        this.toggleConstellationMode();
        break;
      case 'l':
      case 'L':
        this.toggleLetterbox();
        break;
      case 'v':
      case 'V':
        this.toggleVideoRecording();
        break;
      case 'h':
      case 'H':
        if (event.shiftKey && this.handGesture.enabled) {
          this.dock.toggleHandPreviewVisible();
        } else {
          void this.toggleHandGesture();
        }
        break;
      case 'a':
      case 'A':
        if (this.musicBeat.hasTrack) {
          this.musicBeat.togglePlayback();
        } else {
          this.audioFileInput.click();
        }
        break;
      case 'Escape':
        if (this.cinemaRecorder.isRecording()) {
          this.toggleVideoRecording();
        }
        if (this.isDirectorPlaying) {
          this.stopDirectorReel();
        } else if (this.textMorphTarget > 0.5) {
          this.textMorphTarget = 0.0;
        } else if (this.isPosterMode) {
          this.setPosterMode(false);
          this.setCameraPreset('hero');
        }
        break;
      default:
        break;
    }
  };

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.isContextLost = true;
    cancelAnimationFrame(this.animationFrameId);
  };

  private readonly handleContextRestored = (): void => {
    if (this.isDisposed) return;
    this.isContextLost = false;
    this.handleResize();
    this.lastTimestamp = performance.now();
    this.animationFrameId = requestAnimationFrame(this.animate);
  };

  private updateAdaptivePerformance(dt: number): void {
    if (document.hidden || dt <= 0 || dt > 0.1) return;

    this.perfSampleTime += dt;
    this.perfFrameCount++;

    if (this.perfSampleTime < 2.2) return;

    const avgFps = this.perfFrameCount / this.perfSampleTime;
    this.perfSampleTime = 0;
    this.perfFrameCount = 0;

    if (avgFps < 44 && this.adaptivePixelRatioCap > MIN_ADAPTIVE_PIXEL_RATIO) {
      this.perfHighHeadroomTime = 0;
      this.adaptivePixelRatioCap = Math.max(
        MIN_ADAPTIVE_PIXEL_RATIO,
        Number((this.adaptivePixelRatioCap - 0.25).toFixed(2)),
      );
      this.handleResize();
    } else if (avgFps > 57 && this.adaptivePixelRatioCap < MAX_PIXEL_RATIO) {
      this.perfHighHeadroomTime += 2.2;
      if (this.perfHighHeadroomTime >= 6.0) {
        this.perfHighHeadroomTime = 0;
        this.adaptivePixelRatioCap = Math.min(
          MAX_PIXEL_RATIO,
          Number((this.adaptivePixelRatioCap + 0.25).toFixed(2)),
        );
        this.handleResize();
      }
    } else {
      this.perfHighHeadroomTime = 0;
    }
  }

  private readonly handleOrbitStart = (): void => {
    this.isOrbitDragging = true;
    this.markUserInteraction();
    if (this.isDirectorPlaying) {
      this.stopDirectorReel();
    }
    if (this.isPosterMode) {
      this.isPosterMode = false;
      this.dock.setPosterVisible(false);
    }
    if (this.activeTransition) {
      this.activeTransition = null;
    }
    this.dock.setActivePreset(null);
  };

  private readonly handleOrbitEnd = (): void => {
    this.isOrbitDragging = false;
  };

  private readonly handleCanvasPointerMove = (event: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.isPointerOverCanvas = true;
    this.lastPointerMoveTime = this.elapsedTime;
    this.markUserInteraction();
  };

  private readonly handleCanvasPointerLeave = (): void => {
    this.isPointerOverCanvas = false;
  };

  private readonly handleVisibilityChange = (): void => {
    if (!document.hidden) {
      this.lastTimestamp = performance.now();
    }
  };

  private readonly handleResize = (): void => {
    if (this.isDisposed) return;

    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const pixelRatio = this.getClampedPixelRatio();

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);

    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(width, height);

    this.tree.setPixelRatio(pixelRatio);
    this.ribbons.setPixelRatio(pixelRatio);
    this.ambientDust.setPixelRatio(pixelRatio);
    this.celestial.setPixelRatio(pixelRatio);

    if (this.isPosterMode && !this.isDirectorPlaying && !this.activeTransition) {
      const posterPose = this.adaptPoseForAspect(CAMERA_PRESETS.hero, true);
      this.camera.position.copy(posterPose.position);
      this.controls.target.copy(posterPose.target);
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = true;
    }
  };

  private updateCameraChoreography(dt: number, morphPulse: number): void {
    const morphEase = this.morphProgress * this.morphProgress * (3 - 2 * this.morphProgress);
    const targetFov = this.activePresetFov + (GALAXY_FOV - this.activePresetFov) * morphEase + morphPulse * 1.4;
    if (Math.abs(targetFov - this.currentFov) > 0.005) {
      this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-dt * 4.5));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.activeTransition) {
      const tr = this.activeTransition;
      tr.elapsed = Math.min(tr.duration, tr.elapsed + dt);
      const rawT = tr.elapsed / tr.duration;
      const eased = tr.isIntro ? easeInOutQuart(rawT) : easeCinemaCut(rawT);
      const arcLift = tr.isIntro ? 0 : Math.sin(rawT * Math.PI) * 1.15;

      this.scratchSpherical.radius =
        THREE.MathUtils.lerp(tr.startSpherical.radius, tr.endSpherical.radius, eased) + arcLift;
      this.scratchSpherical.phi = THREE.MathUtils.lerp(
        tr.startSpherical.phi,
        tr.endSpherical.phi,
        eased,
      );
      this.scratchSpherical.theta = tr.startSpherical.theta + tr.deltaTheta * eased;

      this.controls.target.lerpVectors(tr.startTarget, tr.endTarget, eased);
      this.scratchVecA.setFromSpherical(this.scratchSpherical);
      this.camera.position.copy(this.controls.target).add(this.scratchVecA);
      this.camera.lookAt(this.controls.target);

      if (tr.elapsed >= tr.duration) {
        this.activeTransition = null;
        this.controls.enableDamping = false;
        this.controls.update();
        this.controls.enableDamping = true;
        if (tr.isIntro) {
          this.lastUserInteractionTime = this.elapsedTime;
        }
      }
      return;
    }

    const idleTime = this.elapsedTime - this.lastUserInteractionTime;
    const canAutoDrift =
      this.introElapsed >= INTRO_DURATION &&
      !this.isOrbitDragging &&
      !this.isPosterMode &&
      !this.isDirectorPlaying &&
      idleTime > AUTO_DRIFT_IDLE_DELAY;

    if (canAutoDrift) {
      this.autoDriftWeight = Math.min(1, this.autoDriftWeight + dt * 0.34);
      const smoothDrift = this.autoDriftWeight * this.autoDriftWeight * (3 - 2 * this.autoDriftWeight);

      this.scratchVecA.subVectors(this.camera.position, this.controls.target);
      this.scratchSpherical.setFromVector3(this.scratchVecA);
      this.scratchSpherical.theta += dt * 0.044 * smoothDrift;
      this.scratchSpherical.phi = THREE.MathUtils.clamp(
        this.scratchSpherical.phi + Math.cos(this.elapsedTime * 0.28) * dt * 0.0055 * smoothDrift,
        this.controls.minPolarAngle + 0.04,
        this.controls.maxPolarAngle - 0.03,
      );

      this.scratchVecA.setFromSpherical(this.scratchSpherical);
      this.camera.position.copy(this.controls.target).add(this.scratchVecA);
    } else {
      this.autoDriftWeight = 0;
    }

    this.controls.update();
  }

  private updateCursorField(dt: number, hand?: HandFrameState): void {
    const handActive = Boolean(
      hand && hand.active && hand.detected && !this.isDirectorPlaying && !this.isOrbitDragging,
    );
    const idleDuration = handActive ? 0 : this.elapsedTime - this.lastPointerMoveTime;
    const introReady = this.introElapsed > 2.2;
    const pointerActive =
      introReady &&
      !this.isDirectorPlaying &&
      !this.isOrbitDragging &&
      (handActive || (this.isPointerOverCanvas && idleDuration < 1.65));

    let targetStrength = 0;

    if (pointerActive) {
      if (handActive && hand) {
        this.pointerNdc.set(hand.ndcX, hand.ndcY);
      }
      this.scratchVecB.subVectors(this.camera.position, this.controls.target).normalize();
      this.interactionPlane.setFromNormalAndCoplanarPoint(this.scratchVecB, this.controls.target);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);

      if (this.raycaster.ray.intersectPlane(this.interactionPlane, this.targetCursorPos)) {
        const distFromCenter = this.targetCursorPos.distanceTo(this.controls.target);
        const activeRadius = this.morphProgress > 0.5 ? 16.0 : 8.5;
        const spatialMask = Math.max(
          0,
          1.0 - Math.max(0, distFromCenter - activeRadius * 0.65) / (activeRadius * 0.6),
        );
        const stillnessFade =
          idleDuration < 0.75 ? 1.0 : Math.max(0, 1.0 - (idleDuration - 0.75) / 0.9);
        targetStrength = spatialMask * stillnessFade;
      }
    }

    const posAlpha = 1.0 - Math.exp(-dt * 11.0);
    this.prevCursorPos.copy(this.smoothCursorPos);
    this.smoothCursorPos.lerp(this.targetCursorPos, posAlpha);

    let cursorSpeed = 0;
    if (dt > 0.0001) {
      this.scratchVecA
        .subVectors(this.smoothCursorPos, this.prevCursorPos)
        .divideScalar(dt)
        .clampLength(0, 3.2);
      this.smoothCursorVel.lerp(this.scratchVecA, 1.0 - Math.exp(-dt * 8.0));
      cursorSpeed = this.smoothCursorVel.length();
    }

    const strengthRate = targetStrength > this.cursorStrength ? 9.0 : 3.2;
    this.cursorStrength += (targetStrength - this.cursorStrength) * (1.0 - Math.exp(-dt * strengthRate));
    if (this.cursorStrength < 0.001) {
      this.cursorStrength = 0;
    }

    if (pointerActive && idleDuration < 0.25 && cursorSpeed > 0.28 && this.cursorStrength > 0.38) {
      const hNorm = THREE.MathUtils.clamp((this.smoothCursorPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
      this.audio.playBrushSparkle(hNorm, this.pointerNdc.x * 0.65, cursorSpeed);
    }

    this.tree.setCursorInteraction(this.smoothCursorPos, this.smoothCursorVel, this.cursorStrength);
    this.ribbons.setCursorInteraction(this.smoothCursorPos, this.smoothCursorVel, this.cursorStrength);
    this.ornaments.setCursorInteraction(this.smoothCursorPos, this.smoothCursorVel, this.cursorStrength);
  }

  private readonly animate = (now: number): void => {
    if (this.isDisposed || this.isContextLost) return;

    this.animationFrameId = requestAnimationFrame(this.animate);

    const dt = Math.min(0.05, Math.max(0, (now - this.lastTimestamp) * 0.001));
    this.lastTimestamp = now;
    this.elapsedTime += dt;

    this.updateAdaptivePerformance(dt);

    if (!this.impactPending && this.introElapsed < INTRO_DURATION) {
      const introRate = this.isDirectorPlaying ? 0.92 : 1.0;
      this.introElapsed = Math.min(INTRO_DURATION, this.introElapsed + dt * introRate);
    }
    const introProgress = Math.min(1.0, this.introElapsed / 3.85);

    if (this.morphProgress !== this.morphTarget) {
      const morphDur = this.isDirectorPlaying ? DIRECTOR_MORPH_DURATION : MORPH_DURATION;
      const step = dt / morphDur;
      if (this.morphProgress < this.morphTarget) {
        this.morphProgress = Math.min(this.morphTarget, this.morphProgress + step);
      } else {
        this.morphProgress = Math.max(this.morphTarget, this.morphProgress - step);
      }
    }

    if (this.textMorphProgress !== this.textMorphTarget) {
      const tStep = dt / TEXT_MORPH_DURATION;
      if (this.textMorphProgress < this.textMorphTarget) {
        this.textMorphProgress = Math.min(this.textMorphTarget, this.textMorphProgress + tStep);
      } else {
        this.textMorphProgress = Math.max(this.textMorphTarget, this.textMorphProgress - tStep);
      }
    }

    const posterRate = this.isPosterMode ? 1.0 / 1.1 : -1.0 / 0.55;
    this.posterAlpha = Math.max(0, Math.min(1, this.posterAlpha + dt * posterRate));

    const beat = this.musicBeat.update(dt);
    const audioPulse = beat.beatPulse;
    if (beat.isStrongDrop && !this.isDirectorPlaying) {
      this.celestial.triggerCelebrationSalvo();
    }

    const morphPulse = Math.sin(this.morphProgress * Math.PI);
    const hand = this.handGesture.update(dt, now);
    const showHandCursor = hand.active && hand.detected && !this.isDirectorPlaying;
    this.dock.setHandCursor(
      showHandCursor,
      hand.screenX,
      hand.screenY,
      hand.gesture === 'pinch' || hand.gesture === 'victory' || hand.gesture === 'open',
    );

    if (showHandCursor) {
      this.markUserInteraction();
    }

    this.updateHueWave(dt);

    if (this.isDirectorPlaying) {
      this.updateDirectorReel(dt);
    } else {
      if (
        showHandCursor &&
        Math.abs(hand.orbitRate) > 0.01 &&
        !this.activeTransition &&
        !this.isOrbitDragging
      ) {
        this.scratchVecA.subVectors(this.camera.position, this.controls.target);
        this.scratchSpherical.setFromVector3(this.scratchVecA);
        this.scratchSpherical.theta += dt * hand.orbitRate * 0.72;
        this.scratchVecA.setFromSpherical(this.scratchSpherical);
        this.camera.position.copy(this.controls.target).add(this.scratchVecA);
      }
      this.updateCameraChoreography(dt, morphPulse);
    }
    this.updateCursorField(dt, hand);

    const camAzimuth = Math.atan2(this.camera.position.x, this.camera.position.z);
    const camDist = this.camera.position.distanceTo(this.controls.target);
    const frontBias = THREE.MathUtils.clamp(camDist * 0.078, 0.68, 1.35);
    const targetFocusDist = Math.max(2.0, camDist - frontBias);
    const baseFocusRange = THREE.MathUtils.lerp(
      2.15,
      3.45,
      THREE.MathUtils.clamp((camDist - 8.0) / 14.0, 0, 1),
    );
    const targetFocusRange = baseFocusRange * (this.isDirectorPlaying ? this.reelFocusScale : 1.0);

    const focusAlpha = 1.0 - Math.exp(-dt * 5.4);
    this.smoothFocusDistance += (targetFocusDist - this.smoothFocusDistance) * focusAlpha;
    this.smoothFocusRange += (targetFocusRange - this.smoothFocusRange) * focusAlpha;

    this.audio.syncVisualState(this.hueShift, this.elapsedTime, this.morphProgress);

    this.backdrop.setMorphProgress(this.morphProgress);
    this.backdrop.update(this.elapsedTime);

    this.celestial.setCameraAzimuth(camAzimuth);
    this.celestial.setMorphProgress(this.morphProgress);
    this.celestial.setFocusDistance(this.smoothFocusDistance);
    this.celestial.setFocusRange(this.smoothFocusRange);
    this.celestial.update(this.elapsedTime, dt);

    this.coreAura.setIntroProgress(introProgress);
    this.coreAura.setMorphProgress(this.morphProgress);
    this.coreAura.update(this.elapsedTime);

    this.tree.setIntroProgress(introProgress);
    this.tree.setMorphProgress(this.morphProgress);
    this.tree.setTextMorph(this.textMorphProgress);
    this.tree.setConstellationYaw(this.constellationYaw);
    this.tree.setAudioPulse(audioPulse);
    this.tree.setFocusDistance(this.smoothFocusDistance);
    this.tree.setFocusRange(this.smoothFocusRange);
    this.tree.update(this.elapsedTime);

    this.ribbons.setIntroProgress(introProgress);
    this.ribbons.setMorphProgress(this.morphProgress);
    this.ribbons.setAudioPulse(audioPulse);
    this.ribbons.setFocusDistance(this.smoothFocusDistance);
    this.ribbons.setFocusRange(this.smoothFocusRange);
    this.ribbons.update(this.elapsedTime);

    this.crystalTopper.setIntroProgress(introProgress);
    this.crystalTopper.setMorphProgress(this.morphProgress);
    this.crystalTopper.setAudioPulse(audioPulse);
    this.crystalTopper.update(this.elapsedTime, camAzimuth);

    this.ornaments.setIntroProgress(introProgress);
    this.ornaments.setMorphProgress(this.morphProgress);
    this.ornaments.update(this.elapsedTime, dt);

    this.ambientDust.setFocusDistance(this.smoothFocusDistance);
    this.ambientDust.setFocusRange(this.smoothFocusRange * 1.1);
    this.ambientDust.update(this.elapsedTime);

    this.floor.setAudioPulse(audioPulse);
    this.floor.update(this.elapsedTime, this.morphProgress, morphPulse, dt);
    this.cinemaFinishPass.uniforms.uTime.value = this.elapsedTime;

    this.floor.updateReflection(
      this.renderer,
      this.scene,
      this.camera,
      () => {
        this.backdrop.mesh.visible = false;
        this.ambientDust.points.visible = false;
        this.celestial.setReflectionMode(true);
        this.coreAura.setReflectionMode(true);
        this.tree.setReflectionMode(true);
        this.ribbons.setReflectionMode(true);
        this.crystalTopper.setReflectionMode(true);
      },
      () => {
        this.celestial.setReflectionMode(false);
        this.coreAura.setReflectionMode(false);
        this.tree.setReflectionMode(false);
        this.ribbons.setReflectionMode(false);
        this.crystalTopper.setReflectionMode(false);
        this.ambientDust.points.visible = true;
        this.backdrop.mesh.visible = true;
      },
    );

    this.composer.render();

    if (this.cinemaRecorder.isRecording()) {
      this.cinemaRecorder.captureFrame(this.renderer.domElement, {
        posterAlpha: this.posterAlpha,
        letterbox: this.isLetterbox,
      });
    }

    if (this.pendingSnapshot) {
      this.pendingSnapshot = false;
      this.performSnapshotDownload();
    }
  };

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    cancelAnimationFrame(this.animationFrameId);
    if (this.recordEndTailTimer !== -1) {
      window.clearTimeout(this.recordEndTailTimer);
      this.recordEndTailTimer = -1;
    }
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('wheel', this.handlePassiveInteraction);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('dragenter', this.handleDragEnter);
    window.removeEventListener('dragover', this.handleDragOver);
    window.removeEventListener('dragleave', this.handleDragLeave);
    window.removeEventListener('drop', this.handleFileDrop);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.audioFileInput.removeEventListener('change', this.handleAudioFilePicked);
    this.audioFileInput.remove();

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.handleCanvasPointerMove);
    canvas.removeEventListener('pointerleave', this.handleCanvasPointerLeave);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.controls.removeEventListener('start', this.handleOrbitStart);
    this.controls.removeEventListener('end', this.handleOrbitEnd);
    this.controls.dispose();

    this.handGesture.dispose();
    this.cinemaRecorder.dispose();
    this.musicBeat.dispose();
    this.dock.dispose();
    this.audio.dispose();
    this.backdrop.dispose();
    this.celestial.dispose();
    this.coreAura.dispose();
    this.tree.dispose();
    this.ribbons.dispose();
    this.ornaments.dispose();
    this.crystalTopper.dispose();
    this.ambientDust.dispose();
    this.floor.dispose();
    this.bloomPass.dispose();
    this.cinemaFinishPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();

    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
