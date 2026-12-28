import * as THREE from 'three';
import { ATMOSPHERE_FOG_DENSITY } from './BackdropAtmosphere';

// Strictly restrained count so the dark midnight backdrop stays pure, calm, and uncluttered
const DUST_COUNT = 260;
const MIN_Y = 0.25;
const MAX_Y = 13.8;

const DUST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uHueShift;
  uniform float uFogDensity;
  uniform float uFocusDistance;
  uniform float uFocusRange;

  // x: riseSpeed, y: driftAmp, z: phase, w: colorSeed
  attribute vec4 aDustMotion;
  // x: baseSize, y: baseIntensity
  attribute vec2 aDustStyle;

  varying vec3 vColor;
  varying float vBokeh;
  varying float vFogFactor;

  const float MIN_Y = 0.25;
  const float SPAN_Y = 13.55;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  void main() {
    float riseSpeed = aDustMotion.x;
    float driftAmp  = aDustMotion.y;
    float phase     = aDustMotion.z;
    float colorSeed = aDustMotion.w;

    float baseSize      = aDustStyle.x;
    float baseIntensity = aDustStyle.y;

    // Slow meditative upward drift with long seamless top/bottom fade
    float yRel = mod((position.y - MIN_Y) + uTime * riseSpeed, SPAN_Y);
    float yNorm = yRel / SPAN_Y;
    float verticalFade = smoothstep(0.0, 0.16, yNorm) * smoothstep(1.0, 0.80, yNorm);

    float t1 = uTime * 0.16 + phase;
    vec3 pos = vec3(
      position.x + sin(t1 + yNorm * 2.6) * driftAmp,
      MIN_Y + yRel,
      position.z + cos(t1 * 0.86 + yNorm * 2.3) * driftAmp
    );

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float viewDist = max(-mvPosition.z, 0.4);

    // Keep motes gracefully away from the immediate lens
    float nearLensFade = smoothstep(4.2, 8.5, viewDist);

    // Subtle soft-focus expansion (NO oversized polka-dot discs!)
    float depthDelta = viewDist - uFocusDistance;
    float coc = smoothstep(uFocusRange * 0.45, uFocusRange * 2.6, abs(depthDelta));

    float bokehExpand = 1.0 + coc * 1.05;
    float bokehOpacity = 1.0 / (1.0 + coc * coc * 2.4);

    vec3 dustMoonstone = vec3(0.64, 0.80, 1.00);
    vec3 dustLavender  = vec3(0.58, 0.46, 0.96);
    vec3 dustChampagne = vec3(0.98, 0.82, 0.74);

    vec3 col = mix(dustLavender, dustMoonstone, smoothstep(0.15, 0.78, colorSeed));
    col = mix(col, dustChampagne, smoothstep(0.80, 1.0, colorSeed) * 0.78);
    col = applyHueShift(col, uHueShift);

    // Calm, steady breathing luminance (eliminates distracting flashing/popping)
    float gentleBreath = 0.84 + 0.16 * sin(uTime * (0.45 + colorSeed * 0.35) + phase * 2.0);

    vColor = col * baseIntensity * gentleBreath * verticalFade * nearLensFade * bokehOpacity;
    vBokeh = coc;
    vFogFactor = clamp(exp(-pow(uFogDensity * 0.92 * viewDist, 2.0)), 0.0, 1.0);

    // Strictly fine, delicate stardust scale
    float pointSize = baseSize * bokehExpand * uPixelRatio * (135.0 / viewDist);
    float maxPx = mix(5.5, 9.5, coc) * uPixelRatio;
    gl_PointSize = clamp(pointSize, 1.0 * uPixelRatio, maxPx);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vBokeh;
  varying float vFogFactor;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float distSq = dot(uv, uv);
    if (distSq > 0.25) discard;

    float edgeFade = smoothstep(0.25, 0.04, distSq);

    // Pure silky Gaussian starlight glow (softens naturally when out of focus without hard circular rims)
    float sharpDot = exp(-distSq * 36.0) * edgeFade;
    float softMist = exp(-distSq * 11.5) * 0.58 * edgeFade;

    float profile = mix(sharpDot, softMist, smoothstep(0.08, 0.9, vBokeh));
    gl_FragColor = vec4(vColor * profile * vFogFactor, 1.0);
  }
`;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface AmbientDustHandle {
  points: THREE.Points;
  update: (elapsedTime: number) => void;
  setPixelRatio: (pixelRatio: number) => void;
  setHueShift: (radians: number) => void;
  setFocusDistance: (distance: number) => void;
  setFocusRange: (range: number) => void;
  dispose: () => void;
}

/**
 * 260 restrained, whisper-fine atmospheric stardust motes floating silently
 * around the tree with silky Gaussian soft-focus (zero noisy background circles).
 */
export function createAmbientDust(initialPixelRatio: number): AmbientDustHandle {
  const rand = createRng(20260999);

  const positions = new Float32Array(DUST_COUNT * 3);
  const motions = new Float32Array(DUST_COUNT * 4);
  const styles = new Float32Array(DUST_COUNT * 2);

  for (let i = 0; i < DUST_COUNT; i++) {
    const i3 = i * 3;
    const i4 = i * 4;
    const i2 = i * 2;

    const angle = rand() * Math.PI * 2.0;
    const radius = 3.2 + Math.pow(rand(), 1.15) * 14.5;

    positions[i3] = Math.cos(angle) * radius;
    positions[i3 + 1] = MIN_Y + rand() * (MAX_Y - MIN_Y);
    positions[i3 + 2] = Math.sin(angle) * radius;

    motions[i4] = 0.045 + 0.085 * rand();
    motions[i4 + 1] = 0.18 + 0.36 * rand();
    motions[i4 + 2] = rand() * Math.PI * 2.0;
    motions[i4 + 3] = rand();

    styles[i2] = 0.48 + 0.78 * Math.pow(rand(), 2.0);
    styles[i2 + 1] = 0.065 + 0.115 * Math.pow(rand(), 1.5);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aDustMotion', new THREE.BufferAttribute(motions, 4));
  geometry.setAttribute('aDustStyle', new THREE.BufferAttribute(styles, 2));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 6.5, 0), 24);

  const material = new THREE.ShaderMaterial({
    vertexShader: DUST_VERTEX_SHADER,
    fragmentShader: DUST_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: initialPixelRatio },
      uHueShift: { value: 0.0 },
      uFogDensity: { value: ATMOSPHERE_FOG_DENSITY * 0.9 },
      uFocusDistance: { value: 20.0 },
      uFocusRange: { value: 3.4 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'AtmosphericBokehDust';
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
      material.uniforms.uHueShift.value = radians;
    },
    setFocusDistance(distance: number) {
      material.uniforms.uFocusDistance.value = distance;
    },
    setFocusRange(range: number) {
      material.uniforms.uFocusRange.value = range;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
