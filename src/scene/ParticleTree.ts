import * as THREE from 'three';
import {
  TREE_PARTICLE_FRAGMENT_SHADER,
  TREE_PARTICLE_VERTEX_SHADER,
} from '../shaders/treeParticles.glsl';
import { ATMOSPHERE_FOG_DENSITY } from './BackdropAtmosphere';
import { resolveOpeningTitle } from '../config';

const TOTAL_PARTICLES = 65_000;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ~2.39996323 rad (137.5077 deg)

export const TREE_BASE_Y = 0.24;
export const TREE_HEIGHT = 8.75;
export const TREE_MAX_RADIUS = 3.05;
export const TREE_CROWN_Y = TREE_BASE_Y + TREE_HEIGHT + 0.34;

// Galaxy center aligned with Hero view target so the surrounding cosmos frames the camera
const GALAXY_CENTER_Y = 4.35;
const GALAXY_TILT_X = 0.44; // ~25 deg majestic galactic plane tilt
const GALAXY_TILT_Z = -0.22;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussianRand(rand: () => number): number {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Offscreen Canvas sampler converting custom name text + parametric 3D diamond heart
 * into a single vec4 GPU attribute (lx, ly, lz, role):
 * - 0 .. 25,999: 3D calligraphy name (role = 1.0)
 * - 26,000 .. 34,999: 3D gossamer diamond heart cradle (role = 0.5)
 * - 35,000 .. 64,999: Surrounding Milky Way nebula (role = 0.0)
 */
function sampleConstellationTargets(count: number, text: string, rand: () => number): Float32Array {
  const data = new Float32Array(count * 4);
  const label = (text || 'Alex').trim() || 'Alex';

  const textPts: Array<[number, number]> = [];
  try {
    const canvas = document.createElement('canvas');
    const w = 1024;
    const h = 320;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, w, h);
      let fontSize = 185;
      const fontFamily = '"Cormorant Garamond", "Playfair Display", "Didot", "Bodoni MT", "Songti SC", Georgia, serif';
      ctx.font = `italic 500 ${fontSize}px ${fontFamily}`;
      const measured = ctx.measureText(label).width;
      if (measured > 860 && measured > 0) {
        fontSize = Math.max(68, Math.floor((fontSize * 860) / measured));
        ctx.font = `italic 500 ${fontSize}px ${fontFamily}`;
      }
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w * 0.5, h * 0.52);

      const img = ctx.getImageData(0, 0, w, h).data;
      for (let py = 0; py < h; py += 2) {
        for (let px = 0; px < w; px += 2) {
          const alpha = img[(py * w + px) * 4 + 3];
          if (alpha > 90) {
            textPts.push([px, py]);
          }
        }
      }
    }
  } catch {
    // Graceful fallback below if Canvas 2D is unavailable
  }

  // Deterministic Fisher-Yates shuffle for even stardust density across every letter
  for (let i = textPts.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = textPts[i];
    textPts[i] = textPts[j];
    textPts[j] = tmp;
  }

  const TEXT_LIMIT = Math.min(26_000, count);
  for (let i = 0; i < TEXT_LIMIT; i++) {
    const i4 = i * 4;
    if (textPts.length > 0) {
      const [px, py] = textPts[i % textPts.length];
      data[i4] = ((px - 512) / 512) * 7.2 + (rand() - 0.5) * 0.04;
      data[i4 + 1] = 7.45 + ((160 - py) / 160) * 2.1 + (rand() - 0.5) * 0.04;
      data[i4 + 2] = (rand() - 0.5) * 0.28;
    } else {
      const a = (i / TEXT_LIMIT) * Math.PI * 2;
      data[i4] = Math.cos(a) * 4.5;
      data[i4 + 1] = 7.45 + Math.sin(a) * 0.65;
      data[i4 + 2] = (rand() - 0.5) * 0.24;
    }
    data[i4 + 3] = 1.0;
  }

  const HEART_END = Math.min(35_000, count);
  for (let i = TEXT_LIMIT; i < HEART_END; i++) {
    const i4 = i * 4;
    const t = rand() * Math.PI * 2.0;
    const sinT = Math.sin(t);
    const hx = 16 * sinT * sinT * sinT;
    const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    data[i4] = hx * 0.50 + gaussianRand(rand) * 0.16;
    data[i4 + 1] = (hy + 2.5) * 0.42 + 6.15 + gaussianRand(rand) * 0.16;
    data[i4 + 2] = gaussianRand(rand) * 0.36;
    data[i4 + 3] = 0.5;
  }

  return data;
}

/**
 * Organic fir silhouette radius envelope:
 * Power-decay tapering + multi-tier natural bough undulation + gentle base sweep.
 */
export function treeEnvelopeRadius(t: number): number {
  const clampedT = Math.max(0, Math.min(1, t));
  const powerDecay = Math.pow(1.0 - clampedT, 1.18);
  const tierUndulation =
    1.0 + 0.088 * Math.sin(clampedT * Math.PI * 11.5 - 0.55) * (1.0 - 0.55 * clampedT);
  const baseSweep = 0.88 + 0.12 * smoothstep(0.0, 0.08, clampedT);
  return TREE_MAX_RADIUS * powerDecay * tierUndulation * baseSweep;
}

export interface ParticleTreeHandle {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  update: (elapsedTime: number) => void;
  setPixelRatio: (pixelRatio: number) => void;
  setHueShift: (radians: number) => void;
  setHueWave: (prevRadians: number, targetRadians: number, waveFront: number) => void;
  setFocusDistance: (distance: number) => void;
  setFocusRange: (range: number) => void;
  setIntroProgress: (progress: number) => void;
  setMorphProgress: (progress: number) => void;
  setTextMorph: (progress: number) => void;
  setConstellationYaw: (yawRadians: number) => void;
  setAudioPulse: (pulse: number) => void;
  setCursorInteraction: (pos: THREE.Vector3, vel: THREE.Vector3, strength: number) => void;
  setReflectionMode: (enabled: boolean) => void;
  dispose: () => void;
}

/**
 * Creates a single-draw-call 65,000-particle couture Christmas tree with precomputed
 * 3D surrounding galaxy morph targets. Zero per-frame CPU particle iteration.
 */
export function createParticleTree(initialPixelRatio: number): ParticleTreeHandle {
  const rand = createRng(20261225);
  const galaxyRand = createRng(20268888);

  const positions = new Float32Array(TOTAL_PARTICLES * 3);
  const galaxyPositions = new Float32Array(TOTAL_PARTICLES * 3);
  const sizes = new Float32Array(TOTAL_PARTICLES);
  const colorMix = new Float32Array(TOTAL_PARTICLES * 3); // x: radialNorm, y: heightNorm, z: sparkle
  const randoms = new Float32Array(TOTAL_PARTICLES * 4);  // x: phase, y: driftAmp, z: colorVar, w: intensity

  const cosTiltX = Math.cos(GALAXY_TILT_X);
  const sinTiltX = Math.sin(GALAXY_TILT_X);
  const cosTiltZ = Math.cos(GALAXY_TILT_Z);
  const sinTiltZ = Math.sin(GALAXY_TILT_Z);

  // Generates a curated 3D surrounding cosmic spiral galaxy coordinate for each particle
  const writeGalaxyCoord = (i3: number, particleIndex: number, radialNorm: number): void => {
    const pick = galaxyRand();
    let gx: number;
    let gy: number;
    let gz: number;

    if (pick < 0.54) {
      // 3-arm sweeping logarithmic spiral Milky Way encircling the camera (r: 3.5 -> 33)
      const arm = particleIndex % 3;
      const u = Math.pow(galaxyRand(), 0.72);
      const r = 3.2 + u * 29.5;
      const armAngle = (arm / 3) * Math.PI * 2.0 + Math.log(r * 0.42 + 1.0) * 2.35;
      const angularScatter = gaussianRand(galaxyRand) * (0.28 + 0.36 * u);
      const angle = armAngle + angularScatter;

      const diskThickness = (0.65 + 3.4 * u) * (0.65 + 0.35 * radialNorm);
      const lx = Math.cos(angle) * r;
      const lz = Math.sin(angle) * r;
      const ly = gaussianRand(galaxyRand) * diskThickness;

      // Apply galactic plane tilt (X then Z)
      const y1 = ly * cosTiltX - lz * sinTiltX;
      const z1 = ly * sinTiltX + lz * cosTiltX;
      gx = lx * cosTiltZ - y1 * sinTiltZ;
      gy = lx * sinTiltZ + y1 * cosTiltZ + GALAXY_CENTER_Y;
      gz = z1;
    } else if (pick < 0.84) {
      // 360-degree surrounding deep-space starfield shell enveloping the camera (r: 9 -> 38)
      const theta = galaxyRand() * Math.PI * 2.0;
      const cosPhi = 2.0 * galaxyRand() - 1.0;
      const sinPhi = Math.sqrt(Math.max(0, 1.0 - cosPhi * cosPhi));
      const r = 9.0 + Math.pow(galaxyRand(), 0.82) * 29.0;

      gx = r * sinPhi * Math.cos(theta);
      gy = GALAXY_CENTER_Y + r * cosPhi * 0.78;
      gz = r * sinPhi * Math.sin(theta);
    } else {
      // Soft luminous central nebular vortex heart (r: 1.0 -> 8.8)
      const r = 0.9 + Math.pow(galaxyRand(), 1.35) * 8.2;
      const angle = particleIndex * GOLDEN_ANGLE + galaxyRand() * 0.8;
      const lx = Math.cos(angle) * r;
      const lz = Math.sin(angle) * r;
      const ly = gaussianRand(galaxyRand) * (0.75 + 0.22 * r);

      const y1 = ly * cosTiltX - lz * sinTiltX;
      const z1 = ly * sinTiltX + lz * cosTiltX;
      gx = lx * cosTiltZ - y1 * sinTiltZ;
      gy = lx * sinTiltZ + y1 * cosTiltZ + GALAXY_CENTER_Y;
      gz = z1;
    }

    // Keep galaxy stars cleanly above the dark reflective mirror floor
    galaxyPositions[i3] = gx;
    galaxyPositions[i3 + 1] = Math.max(0.32, gy);
    galaxyPositions[i3 + 2] = gz;
  };

  let idx = 0;

  const pushParticle = (
    x: number,
    y: number,
    z: number,
    size: number,
    radialNorm: number,
    heightNorm: number,
    sparkle: number,
    driftAmp: number,
    colorVar: number,
    intensity: number,
  ): void => {
    if (idx >= TOTAL_PARTICLES) return;

    const i3 = idx * 3;
    const i4 = idx * 4;

    positions[i3] = x;
    positions[i3 + 1] = y;
    positions[i3 + 2] = z;

    writeGalaxyCoord(i3, idx, radialNorm);

    sizes[idx] = size;

    colorMix[i3] = Math.max(0, Math.min(1, radialNorm));
    colorMix[i3 + 1] = Math.max(0, Math.min(1, heightNorm));
    colorMix[i3 + 2] = Math.max(0, Math.min(1, sparkle));

    randoms[i4] = rand() * Math.PI * 2.0; // phase
    randoms[i4 + 1] = driftAmp;
    randoms[i4 + 2] = Math.max(0, Math.min(1, colorVar));
    randoms[i4 + 3] = intensity;

    idx++;
  };

  // LAYER 1: Inner Luminous Core & Golden-Angle Spiral Heart (13,680)
  const CORE_COUNT = 13_680;
  for (let i = 0; i < CORE_COUNT; i++) {
    const u = rand();
    const t = 1.0 - Math.pow(u, 1.0 / 2.08);
    const envR = treeEnvelopeRadius(t);

    const angle = i * GOLDEN_ANGLE + t * Math.PI * 4.5 + (rand() - 0.5) * 0.38;
    const radialFraction = 0.04 + 0.52 * Math.pow(rand(), 1.55);
    const r = envR * radialFraction;

    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = TREE_BASE_Y + t * TREE_HEIGHT + (rand() - 0.5) * 0.14;

    const size = 0.48 + 0.82 * Math.pow(rand(), 2.2);
    const radialNorm = radialFraction * 0.70;
    const driftAmp = 0.018 + 0.036 * radialFraction;
    const colorVar = rand() * 0.85;

    const spireTaper = 1.0 - 0.42 * smoothstep(0.68, 0.98, t);
    const intensity = (0.013 + 0.016 * (1.0 - radialFraction)) * (0.82 + 0.36 * rand()) * spireTaper;

    pushParticle(x, y, z, size, radialNorm, t, 0.06 * rand(), driftAmp, colorVar, intensity);
  }

  // LAYER 1B: Seamless Crown Finial Spire Stream (320) bridging tree apex into crystal star
  const FINIAL_COUNT = 320;
  const finialBaseY = TREE_BASE_Y + TREE_HEIGHT * 0.92;
  const finialTopY = TREE_CROWN_Y - 0.15;
  for (let i = 0; i < FINIAL_COUNT; i++) {
    const s = i / FINIAL_COUNT;
    const spireR = (1.0 - s) * 0.20 + 0.020 + 0.024 * rand();
    const angle = i * GOLDEN_ANGLE + s * Math.PI * 5.0;
    const x = Math.cos(angle) * spireR;
    const z = Math.sin(angle) * spireR;
    const y = finialBaseY + s * (finialTopY - finialBaseY) + (rand() - 0.5) * 0.04;

    const heightNorm = Math.min(1.0, (y - TREE_BASE_Y) / TREE_HEIGHT);
    const size = (0.46 + 0.62 * Math.pow(rand(), 1.8)) * (1.0 - 0.32 * s);
    const sparkle = 0.48 + 0.50 * rand();
    const intensity = (0.052 + 0.092 * Math.pow(rand(), 1.4)) * (1.0 - 0.24 * s);

    pushParticle(
      x,
      y,
      z,
      size,
      0.18 * (1.0 - s),
      heightNorm,
      sparkle,
      0.014 + 0.018 * (1.0 - s),
      0.65 + 0.35 * rand(),
      intensity,
    );
  }

  // LAYER 2: Multi-Layer Spiral Foliage Bough Clusters (40,000)
  const FOLIAGE_COUNT = 40_000;
  const BRANCH_COUNT = 225;

  interface BranchDef {
    t: number;
    angle: number;
    length: number;
    weight: number;
  }

  const branches: BranchDef[] = [];
  let totalBranchWeight = 0;

  for (let b = 0; b < BRANCH_COUNT; b++) {
    const v = (b + 0.5) / BRANCH_COUNT;
    let t = 1.0 - Math.pow(v, 0.58);
    const whorlNudge = Math.sin(t * 15.0 * Math.PI * 2.0) * 0.0085 * (1.0 - t * 0.5);
    t = Math.max(0.008, Math.min(0.982, t + whorlNudge));

    const envR = treeEnvelopeRadius(t);
    const lenScale = 0.82 + 0.34 * rand();
    const length = envR * lenScale;
    const angle = b * GOLDEN_ANGLE + (rand() - 0.5) * 0.22;
    const weight = Math.pow(length, 1.2) + 0.1;

    branches.push({ t, angle, length, weight });
    totalBranchWeight += weight;
  }

  let foliageAllocated = 0;
  for (let b = 0; b < BRANCH_COUNT; b++) {
    const br = branches[b];
    const isLast = b === BRANCH_COUNT - 1;
    const count = isLast
      ? FOLIAGE_COUNT - foliageAllocated
      : Math.max(16, Math.round((br.weight / totalBranchWeight) * FOLIAGE_COUNT));
    foliageAllocated += count;

    const dirX = Math.cos(br.angle);
    const dirZ = Math.sin(br.angle);
    const perpX = -dirZ;
    const perpZ = dirX;

    const baseY = TREE_BASE_Y + br.t * TREE_HEIGHT;
    const droopScale = (0.45 + 0.14 * rand()) * (1.0 - 0.68 * br.t);
    const archScale = 0.085 * (1.0 - 0.45 * br.t);

    for (let p = 0; p < count; p++) {
      const s = Math.pow(rand(), 0.76);
      const radialBase = br.length * (0.12 + 0.88 * s);

      const fanWidth = (0.14 + 0.44 * s * (1.0 - 0.32 * br.t)) * (0.45 + 0.55 * (br.length / TREE_MAX_RADIUS));
      const lateral = gaussianRand(rand) * fanWidth * 0.48;

      const forwardSweep = Math.abs(lateral) * 0.28;
      const tipDissolve = s > 0.72 ? Math.pow(rand(), 2.2) * 0.44 * (1.0 - 0.5 * br.t) : 0.0;

      const alongR = radialBase + forwardSweep + tipDissolve;

      const droopY =
        -droopScale * Math.pow(s, 1.82) +
        archScale * Math.sin(s * Math.PI) +
        gaussianRand(rand) * (0.045 + 0.075 * s) * (1.0 - 0.45 * br.t) -
        Math.abs(lateral) * 0.12;

      const x = dirX * alongR + perpX * lateral;
      const z = dirZ * alongR + perpZ * lateral;
      const y = Math.max(0.14, baseY + droopY);

      const heightNorm = Math.max(0, Math.min(1, (y - TREE_BASE_Y) / TREE_HEIGHT));
      const envAtY = Math.max(0.14, treeEnvelopeRadius(heightNorm));
      const actualR = Math.hypot(x, z);
      const radialNorm = Math.min(1.0, actualR / (envAtY * 1.15));

      const size = 0.42 + 1.12 * Math.pow(rand(), 2.5);
      const driftAmp = 0.030 + 0.082 * Math.pow(radialNorm, 1.25);
      const verticalOffset = droopY - (-droopScale * Math.pow(s, 1.82));
      const snowCrestBias = smoothstep(-0.08, 0.09, verticalOffset);
      const colorVar = Math.max(0.02, Math.min(0.99, 0.10 + 0.58 * snowCrestBias + 0.32 * rand()));
      const needleSparkle = (0.09 + 0.15 * snowCrestBias) * Math.pow(rand(), 2.2);

      const tipFade = 1.0 - 0.44 * smoothstep(0.68, 1.12, radialNorm);
      const spireTaper = 1.0 - 0.34 * smoothstep(0.72, 0.99, heightNorm);
      const intensity = (0.019 + 0.026 * Math.pow(rand(), 1.6)) * tipFade * spireTaper;

      pushParticle(x, y, z, size, radialNorm, heightNorm, needleSparkle, driftAmp, colorVar, intensity);
    }
  }

  // LAYER 3: Ethereal Outer Stardust Halo (6,800)
  const HALO_COUNT = 6_800;
  for (let i = 0; i < HALO_COUNT; i++) {
    const u = rand();
    const t = 1.0 - Math.pow(u, 1.0 / 1.75);
    const envR = treeEnvelopeRadius(t);

    const outerSpread = Math.pow(rand(), 2.1);
    const r = envR * (0.84 + 0.72 * outerSpread) + 0.52 * Math.pow(rand(), 2.6);
    const angle = i * GOLDEN_ANGLE + rand() * Math.PI * 2.0;

    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = Math.max(0.16, TREE_BASE_Y + t * TREE_HEIGHT + (rand() - 0.5) * 0.55);

    const size = 0.48 + 1.42 * Math.pow(rand(), 2.5);
    const radialNorm = 0.76 + 0.24 * Math.min(1.0, outerSpread * 1.4);
    const driftAmp = 0.12 + 0.19 * outerSpread;
    const colorVar = rand();
    const distFade = Math.pow(1.0 - outerSpread, 1.4);
    const intensity = (0.017 + 0.032 * rand()) * (0.35 + 0.65 * distFade);

    pushParticle(x, y, z, size, radialNorm, t, 0.10 * rand(), driftAmp, colorVar, intensity);
  }

  // LAYER 4: Selective-Bloom Star-Core Jewels (4,200)
  const JEWEL_COUNT = TOTAL_PARTICLES - idx;
  for (let i = 0; i < JEWEL_COUNT; i++) {
    const u = rand();
    const t = 1.0 - Math.pow(u, 1.0 / 2.05);
    const envR = treeEnvelopeRadius(t);

    const angle = i * GOLDEN_ANGLE + (rand() - 0.5) * 0.42;
    const radialFactor = 0.26 + 0.74 * Math.pow(rand(), 0.76);
    const r = envR * radialFactor;

    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = Math.max(0.28, TREE_BASE_Y + t * TREE_HEIGHT + (rand() - 0.5) * 0.22);

    const isHeroStar = rand() < 0.14;
    const size = isHeroStar ? 1.25 + 1.05 * Math.pow(rand(), 1.5) : 0.72 + 0.85 * Math.pow(rand(), 1.8);
    const sparkle = isHeroStar ? 0.86 + 0.14 * rand() : 0.52 + 0.24 * rand();
    const spireTaper = 1.0 - 0.25 * smoothstep(0.75, 0.99, t);
    const intensity = (isHeroStar ? 0.62 + 0.64 * Math.pow(rand(), 1.25) : 0.11 + 0.16 * rand()) * spireTaper;
    const driftAmp = 0.020 + 0.052 * radialFactor;

    pushParticle(x, y, z, size, radialFactor * 0.72, t, sparkle, driftAmp, rand(), intensity);
  }

  const { main: constellationText } = resolveOpeningTitle();
  const constellationData = sampleConstellationTargets(TOTAL_PARTICLES, constellationText, createRng(20265577));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aGalaxyPos', new THREE.BufferAttribute(galaxyPositions, 3));
  geometry.setAttribute('aConstellation', new THREE.BufferAttribute(constellationData, 4));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aColorMix', new THREE.BufferAttribute(colorMix, 3));
  geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 4));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, GALAXY_CENTER_Y, 0), 42);

  const material = new THREE.ShaderMaterial({
    vertexShader: TREE_PARTICLE_VERTEX_SHADER,
    fragmentShader: TREE_PARTICLE_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: initialPixelRatio },
      uHueShift: { value: 0.0 },
      uPrevHueShift: { value: 0.0 },
      uHueWaveFront: { value: 2.0 },
      uIsReflection: { value: 0.0 },
      uFogDensity: { value: ATMOSPHERE_FOG_DENSITY },
      uFocusDistance: { value: 20.0 },
      uFocusRange: { value: 3.1 },
      uBokehStrength: { value: 0.85 },
      uIntro: { value: 0.0 },
      uMorph: { value: 0.0 },
      uTextMorph: { value: 0.0 },
      uConstellationYaw: { value: 0.0 },
      uAudioPulse: { value: 0.0 },
      uMousePos: { value: new THREE.Vector3(0, 4, 0) },
      uMouseVel: { value: new THREE.Vector3(0, 0, 0) },
      uMouseStrength: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'LuminaChristmasTreeParticles';
  points.frustumCulled = false;

  return {
    points,
    material,
    update(elapsedTime: number) {
      material.uniforms.uTime.value = elapsedTime;
    },
    setPixelRatio(pixelRatio: number) {
      material.uniforms.uPixelRatio.value = pixelRatio;
    },
    setHueShift(radians: number) {
      material.uniforms.uPrevHueShift.value = radians;
      material.uniforms.uHueShift.value = radians;
      material.uniforms.uHueWaveFront.value = 2.0;
    },
    setHueWave(prevRadians: number, targetRadians: number, waveFront: number) {
      material.uniforms.uPrevHueShift.value = prevRadians;
      material.uniforms.uHueShift.value = targetRadians;
      material.uniforms.uHueWaveFront.value = waveFront;
    },
    setFocusDistance(distance: number) {
      material.uniforms.uFocusDistance.value = distance;
    },
    setFocusRange(range: number) {
      material.uniforms.uFocusRange.value = range;
    },
    setIntroProgress(progress: number) {
      material.uniforms.uIntro.value = progress;
    },
    setMorphProgress(progress: number) {
      material.uniforms.uMorph.value = progress;
    },
    setTextMorph(progress: number) {
      material.uniforms.uTextMorph.value = progress;
    },
    setConstellationYaw(yawRadians: number) {
      material.uniforms.uConstellationYaw.value = yawRadians;
    },
    setAudioPulse(pulse: number) {
      material.uniforms.uAudioPulse.value = pulse;
    },
    setCursorInteraction(pos: THREE.Vector3, vel: THREE.Vector3, strength: number) {
      material.uniforms.uMousePos.value.copy(pos);
      material.uniforms.uMouseVel.value.copy(vel);
      material.uniforms.uMouseStrength.value = strength;
    },
    setReflectionMode(enabled: boolean) {
      material.uniforms.uIsReflection.value = enabled ? 1.0 : 0.0;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
