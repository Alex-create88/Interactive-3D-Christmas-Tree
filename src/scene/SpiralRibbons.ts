import * as THREE from 'three';
import {
  SPIRAL_RIBBON_FRAGMENT_SHADER,
  SPIRAL_RIBBON_VERTEX_SHADER,
} from '../shaders/spiralRibbon.glsl';
import { ATMOSPHERE_FOG_DENSITY } from './BackdropAtmosphere';
import { TREE_BASE_Y, TREE_HEIGHT } from './ParticleTree';

const RIBBON_PARTICLE_COUNT = 8_000;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianRand(rand: () => number): number {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

export interface SpiralRibbonsHandle {
  points: THREE.Points;
  update: (elapsedTime: number) => void;
  setPixelRatio: (pixelRatio: number) => void;
  setHueShift: (radians: number) => void;
  setHueWave: (prevRadians: number, targetRadians: number, waveFront: number) => void;
  setFocusDistance: (distance: number) => void;
  setFocusRange: (range: number) => void;
  setIntroProgress: (progress: number) => void;
  setMorphProgress: (progress: number) => void;
  setAudioPulse: (pulse: number) => void;
  setCursorInteraction: (pos: THREE.Vector3, vel: THREE.Vector3, strength: number) => void;
  setReflectionMode: (enabled: boolean) => void;
  dispose: () => void;
}

export function createSpiralRibbons(initialPixelRatio: number): SpiralRibbonsHandle {
  const rand = createRng(20260777);

  const positions = new Float32Array(RIBBON_PARTICLE_COUNT * 3);
  const ribbons = new Float32Array(RIBBON_PARTICLE_COUNT * 4);
  const flows = new Float32Array(RIBBON_PARTICLE_COUNT * 4);

  for (let i = 0; i < RIBBON_PARTICLE_COUNT; i++) {
    const i4 = i * 4;
    const ribbonId = i < 3_000 ? 0.0 : i < 6_000 ? 1.0 : 2.0;

    const u = rand();
    const s0 = 1.0 - Math.pow(u, 1.0 / 1.32);

    const crossU = Math.max(-1.6, Math.min(1.6, gaussianRand(rand) * 0.44));
    const crossV = Math.max(-1.4, Math.min(1.4, gaussianRand(rand) * 0.48));

    const baseSpeed = ribbonId < 1.5 ? 0.032 : 0.039;
    const speed = baseSpeed * (1.0 - Math.min(0.28, Math.abs(crossU) * 0.14)) * (0.94 + 0.12 * rand());

    const isSpineHighlight = Math.abs(crossU) < 0.32 && rand() < 0.22;
    const size = isSpineHighlight ? 1.15 + 0.95 * Math.pow(rand(), 1.5) : 0.55 + 0.85 * Math.pow(rand(), 2.0);
    const crestWeight = isSpineHighlight ? 0.85 + 0.45 * rand() : 0.18 + 0.36 * rand();
    const seed = rand();

    ribbons[i4] = s0;
    ribbons[i4 + 1] = ribbonId;
    ribbons[i4 + 2] = crossU;
    ribbons[i4 + 3] = crossV;

    flows[i4] = speed;
    flows[i4 + 1] = size;
    flows[i4 + 2] = crestWeight;
    flows[i4 + 3] = seed;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aRibbon', new THREE.BufferAttribute(ribbons, 4));
  geometry.setAttribute('aFlow', new THREE.BufferAttribute(flows, 4));
  geometry.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, TREE_BASE_Y + TREE_HEIGHT * 0.5, 0),
    36,
  );

  const material = new THREE.ShaderMaterial({
    vertexShader: SPIRAL_RIBBON_VERTEX_SHADER,
    fragmentShader: SPIRAL_RIBBON_FRAGMENT_SHADER,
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
  points.name = 'SpiralSilkLightRibbons';
  points.frustumCulled = false;

  return {
    points,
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
