import * as THREE from 'three';
import { ATMOSPHERE_FOG_DENSITY } from './BackdropAtmosphere';

const ARC_PARTICLE_COUNT = 900;
const ICE_CRYSTAL_COUNT = 110;
const METEOR_POOL_SIZE = 2;
const METEOR_SEGMENTS = 28;
const FIREWORK_POOL_SIZE = 2;
const FIREWORK_SPARKS_PER_BURST = 92;
const FIREWORK_TRAIL_STEPS = 13;
const FIREWORK_TOTAL_PARTICLES = FIREWORK_POOL_SIZE * FIREWORK_SPARKS_PER_BURST * FIREWORK_TRAIL_STEPS;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// =========================================================================
// 1. Distant Ethereal Constellation Arcs Shader
// =========================================================================
const STAR_ARC_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uHueShift;
  uniform float uMorph;

  // x: radius, y: baseAngle, z: speed, w: ringIndex
  attribute vec4 aArc;
  // x: tiltX, y: tiltZ, z: size, w: seed
  attribute vec4 aArcStyle;

  varying vec3 vColor;
  varying float vAlpha;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  void main() {
    float radius = aArc.x;
    float angle = aArc.y + uTime * aArc.z;
    float tiltX = aArcStyle.x;
    float tiltZ = aArcStyle.y;
    float size = aArcStyle.z;
    float seed = aArcStyle.w;

    // Position along wide celestial orbit ring with whisper vertical undulation
    float lx = cos(angle) * radius;
    float lz = sin(angle) * radius;
    float ly = sin(angle * 3.0 + seed * 6.283) * 0.45 + (seed - 0.5) * 0.55;

    float cX = cos(tiltX);
    float sX = sin(tiltX);
    float cZ = cos(tiltZ);
    float sZ = sin(tiltZ);

    float y1 = ly * cX - lz * sX;
    float z1 = ly * sX + lz * cX;
    vec3 worldPos = vec3(
      lx * cZ - y1 * sZ,
      lx * sZ + y1 * cZ + 5.2,
      z1
    );

    // Subtle visibility mask keeping arcs gracefully above floor horizon
    float aboveHorizon = smoothstep(0.6, 4.5, worldPos.y);

    // Dreamy intermittent dashed constellation rhythm along each orbital arc
    float arcWave = pow(0.5 + 0.5 * sin(angle * 2.0 + seed * 4.0), 1.6);
    float twinkle = 0.65 + 0.35 * sin(uTime * (0.6 + seed * 1.1) + seed * 25.0);

    vec3 moonstone = vec3(0.54, 0.72, 1.00);
    vec3 lavender  = vec3(0.58, 0.46, 0.96);
    vec3 champagne = vec3(0.96, 0.82, 0.72);

    vec3 col = mix(lavender, moonstone, seed);
    col = mix(col, champagne, smoothstep(0.84, 1.0, seed) * 0.7);
    col = applyHueShift(col, uHueShift);

    float morphLift = 1.0 + 0.75 * uMorph;
    float intensity = (0.042 + 0.088 * arcWave) * twinkle * aboveHorizon * morphLift;

    vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
    float viewDist = max(-mvPosition.z, 1.0);

    vColor = col * intensity;
    vAlpha = clamp(exp(-pow(0.011 * viewDist, 2.0)), 0.0, 1.0);

    gl_PointSize = clamp(size * uPixelRatio * (185.0 / viewDist), 1.0, 4.8 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_ARC_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d2 = dot(uv, uv);
    if (d2 > 0.25) discard;
    float profile = exp(-d2 * 30.0) * smoothstep(0.25, 0.05, d2);
    gl_FragColor = vec4(vColor * profile * vAlpha, 1.0);
  }
`;

// =========================================================================
// 2. Weightless Micro-Ice-Crystal Drift Shader (6-point sparkle + bokeh)
// =========================================================================
const ICE_CRYSTAL_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uHueShift;
  uniform float uFogDensity;
  uniform float uFocusDistance;
  uniform float uFocusRange;

  // x: fallSpeed, y: swayAmp, z: phase, w: seed
  attribute vec4 aCrystal;

  varying vec3 vColor;
  varying float vBokeh;
  varying float vFogFactor;
  varying float vAngle;
  varying float vGlint;

  const float MIN_Y = 0.22;
  const float SPAN_Y = 17.8;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  void main() {
    float fallSpeed = aCrystal.x;
    float swayAmp   = aCrystal.y;
    float phase     = aCrystal.z;
    float seed      = aCrystal.w;

    // Gentle descending breeze drift with seamless top/bottom wrap fade
    float yRel = mod((position.y - MIN_Y) - uTime * fallSpeed, SPAN_Y);
    float yNorm = yRel / SPAN_Y;
    float vertFade = smoothstep(0.0, 0.12, yNorm) * smoothstep(1.0, 0.86, yNorm);

    // Subtle diagonal winter air current
    float t = uTime * 0.32 + phase;
    vec3 pos = vec3(
      position.x + sin(t + yNorm * 4.2) * swayAmp + cos(uTime * 0.14 + phase) * 0.45,
      MIN_Y + yRel,
      position.z + cos(t * 0.85 + yNorm * 3.6) * swayAmp
    );

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float viewDist = max(-mvPosition.z, 0.3);
    float nearFade = smoothstep(2.4, 5.6, viewDist);

    // Subtle soft-focus expansion (delicate ice sparkles, zero giant circular blotches)
    float depthDelta = viewDist - uFocusDistance;
    float coc = smoothstep(uFocusRange * 0.42, uFocusRange * 2.5, abs(depthDelta));

    float bokehExpand = 1.0 + coc * 0.95;
    float bokehAtten = 1.0 / (1.0 + coc * coc * 2.4);

    // Gentle crystal specular shimmer
    float tumble = sin(uTime * (0.85 + seed * 1.1) + phase * 3.0);
    float specGlint = pow(max(0.0, tumble), 5.0);

    vec3 iceBlue   = vec3(0.72, 0.88, 1.00);
    vec3 icePearl  = vec3(0.98, 0.93, 0.98);
    vec3 iceViolet = vec3(0.72, 0.64, 1.00);

    vec3 col = mix(iceBlue, iceViolet, seed * 0.65);
    col = mix(col, icePearl, specGlint * 0.85);
    col = applyHueShift(col, uHueShift);

    float intensity = (0.075 + 0.28 * specGlint) * vertFade * nearFade * bokehAtten;

    vColor = col * intensity;
    vBokeh = coc;
    vFogFactor = clamp(exp(-pow(uFogDensity * 0.85 * viewDist, 2.0)), 0.0, 1.0);
    vAngle = phase + uTime * (0.30 + seed * 0.35) * (seed > 0.5 ? 1.0 : -1.0);
    vGlint = specGlint;

    float baseSize = 0.62 + 0.72 * pow(seed, 2.0) + specGlint * 0.45;
    float pointSize = baseSize * bokehExpand * uPixelRatio * (145.0 / viewDist);
    float maxPx = mix(8.0, 10.5, coc) * uPixelRatio;
    gl_PointSize = clamp(pointSize, 1.1 * uPixelRatio, maxPx);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const ICE_CRYSTAL_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vBokeh;
  varying float vFogFactor;
  varying float vAngle;
  varying float vGlint;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d2 = dot(uv, uv);
    if (d2 > 0.25) discard;

    float edgeFade = smoothstep(0.25, 0.05, d2);
    float c = cos(vAngle);
    float s = sin(vAngle);
    vec2 r = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c);

    // Delicate 6-pointed microscopic ice crystal star in focus (0, 60, 120 deg axes)
    vec2 r60  = vec2(r.x * 0.5 - r.y * 0.866025, r.x * 0.866025 + r.y * 0.5);
    vec2 r120 = vec2(-r.x * 0.5 - r.y * 0.866025, r.x * 0.866025 - r.y * 0.5);

    float arm1 = exp(-abs(r.y) * 34.0) * exp(-abs(r.x) * 6.5);
    float arm2 = exp(-abs(r60.y) * 34.0) * exp(-abs(r60.x) * 6.5);
    float arm3 = exp(-abs(r120.y) * 34.0) * exp(-abs(r120.x) * 6.5);
    float hexStar = (arm1 + arm2 + arm3) * (0.38 + 0.55 * vGlint);
    float coreDot = exp(-d2 * 44.0) * 0.9;
    float sharpCrystal = (coreDot + hexStar) * edgeFade;

    // Feather-soft Gaussian mist when out of focus (no harsh polka-dot rings)
    float softMist = exp(-d2 * 12.0) * 0.52 * edgeFade;

    float profile = mix(sharpCrystal, softMist, smoothstep(0.08, 0.85, vBokeh));
    gl_FragColor = vec4(vColor * profile * vFogFactor, 1.0);
  }
`;

// =========================================================================
// 3. Celestial Shooting Star Ribbon Shader
// =========================================================================
const METEOR_VERTEX_SHADER = /* glsl */ `
  uniform float uWidth;
  attribute vec3 aTangent;
  attribute float aSide;
  attribute float aProgress; // 0 = faint tail tip, 1 = luminous star head

  varying float vProgress;
  varying float vSide;

  void main() {
    vProgress = aProgress;
    vSide = aSide;

    vec3 viewDir = normalize(cameraPosition - position);
    vec3 sideDir = normalize(cross(aTangent, viewDir) + vec3(0.0001, 0.0, 0.0));

    // Taper smoothly from slender head to whisper-thin vanishing tail
    float taper = pow(aProgress, 1.55) * (1.0 - smoothstep(0.95, 1.0, aProgress) * 0.35);
    vec3 worldPos = position + sideDir * (aSide * uWidth * taper);

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const METEOR_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uHueShift;

  varying float vProgress;
  varying float vSide;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  void main() {
    // Razor-silky Gaussian ribbon cross-profile
    float across = exp(-vSide * vSide * 5.2);
    float lengthFade = pow(clamp(vProgress, 0.0, 1.0), 2.6);
    float headSpark = smoothstep(0.86, 1.0, vProgress) * 1.45;

    vec3 tailCol = vec3(0.54, 0.72, 1.00);
    vec3 midCol  = vec3(0.76, 0.62, 1.00);
    vec3 headCol = vec3(1.00, 0.90, 0.80);

    vec3 col = mix(tailCol, midCol, smoothstep(0.15, 0.72, vProgress));
    col = mix(col, headCol, smoothstep(0.68, 0.98, vProgress));
    col = applyHueShift(col, uHueShift);

    float intensity = across * (lengthFade * 0.75 + headSpark) * uOpacity;
    gl_FragColor = vec4(col * intensity, 1.0);
  }
`;

// =========================================================================
// 4. Delicate Distant 3D Chrysanthemum Stardust Fireworks Shader
// =========================================================================
const FIREWORK_VERTEX_SHADER = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uHueShift;

  attribute vec3 aColor;
  attribute vec2 aFwStyle;

  varying vec3 vColor;
  varying float vAlpha;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  void main() {
    float alpha = aFwStyle.y;
    if (alpha <= 0.002) {
      gl_PointSize = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float viewDist = max(-mvPosition.z, 1.0);

    vColor = applyHueShift(aColor, uHueShift) * alpha;
    vAlpha = clamp(exp(-pow(0.012 * viewDist, 2.0)), 0.0, 1.0);

    gl_PointSize = clamp(aFwStyle.x * uPixelRatio * (190.0 / viewDist), 1.1, 6.2 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FIREWORK_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d2 = dot(uv, uv);
    if (d2 > 0.25) discard;
    float profile = (exp(-d2 * 38.0) + exp(-d2 * 11.0) * 0.25) * smoothstep(0.25, 0.04, d2);
    gl_FragColor = vec4(vColor * profile * vAlpha, 1.0);
  }
`;

interface MeteorSlot {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  posAttr: THREE.BufferAttribute;
  tanAttr: THREE.BufferAttribute;
  active: boolean;
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  arcDrop: number;
  tailSpan: number;
}

export interface CelestialTheaterHandle {
  group: THREE.Group;
  update: (elapsedTime: number, dt: number) => void;
  setPixelRatio: (pixelRatio: number) => void;
  setHueShift: (radians: number) => void;
  setFocusDistance: (distance: number) => void;
  setFocusRange: (range: number) => void;
  setMorphProgress: (progress: number) => void;
  setReflectionMode: (enabled: boolean) => void;
  setCameraAzimuth: (azimuth: number) => void;
  triggerHeroMeteor: () => void;
  triggerImpactMeteor: () => void;
  triggerCelebrationSalvo: () => void;
  dispose: () => void;
}

/**
 * Macro-celestial dreamscape surrounding the tree:
 * - 3 distant softly-rotating constellation star arcs
 * - 360 weightless 6-point micro-ice-crystal bokeh sparkles
 * - Occasional graceful celestial shooting stars gliding across the midnight aurora sky
 */
export function createCelestialTheater(initialPixelRatio: number): CelestialTheaterHandle {
  const rand = createRng(20269911);
  const group = new THREE.Group();
  group.name = 'CelestialDreamTheater';

  // --- 1. Distant Constellation Star Arcs ---
  const arcPositions = new Float32Array(ARC_PARTICLE_COUNT * 3);
  const arcData = new Float32Array(ARC_PARTICLE_COUNT * 4);
  const arcStyles = new Float32Array(ARC_PARTICLE_COUNT * 4);

  const ringConfigs = [
    { radius: 24.5, tiltX: 0.42, tiltZ: -0.24, speed: 0.012 },
    { radius: 34.5, tiltX: -0.34, tiltZ: 0.31, speed: -0.009 },
    { radius: 46.0, tiltX: 0.26, tiltZ: 0.16, speed: 0.007 },
  ];

  for (let i = 0; i < ARC_PARTICLE_COUNT; i++) {
    const i4 = i * 4;
    const ringIdx = i % ringConfigs.length;
    const cfg = ringConfigs[ringIdx];

    arcData[i4] = cfg.radius + (rand() - 0.5) * 1.8;
    arcData[i4 + 1] = rand() * Math.PI * 2;
    arcData[i4 + 2] = cfg.speed * (0.85 + 0.3 * rand());
    arcData[i4 + 3] = ringIdx;

    arcStyles[i4] = cfg.tiltX;
    arcStyles[i4 + 1] = cfg.tiltZ;
    arcStyles[i4 + 2] = 0.55 + 1.15 * Math.pow(rand(), 2.1);
    arcStyles[i4 + 3] = rand();
  }

  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
  arcGeo.setAttribute('aArc', new THREE.BufferAttribute(arcData, 4));
  arcGeo.setAttribute('aArcStyle', new THREE.BufferAttribute(arcStyles, 4));
  arcGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5, 0), 55);

  const arcMat = new THREE.ShaderMaterial({
    vertexShader: STAR_ARC_VERTEX_SHADER,
    fragmentShader: STAR_ARC_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: initialPixelRatio },
      uHueShift: { value: 0.0 },
      uMorph: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const arcPoints = new THREE.Points(arcGeo, arcMat);
  arcPoints.name = 'DistantConstellationArcs';
  arcPoints.frustumCulled = false;
  group.add(arcPoints);

  // --- 2. Weightless Micro-Ice-Crystal Drift ---
  const icePos = new Float32Array(ICE_CRYSTAL_COUNT * 3);
  const iceData = new Float32Array(ICE_CRYSTAL_COUNT * 4);

  for (let i = 0; i < ICE_CRYSTAL_COUNT; i++) {
    const i3 = i * 3;
    const i4 = i * 4;

    const angle = rand() * Math.PI * 2;
    const radius = 3.2 + Math.pow(rand(), 0.92) * 20.5;
    icePos[i3] = Math.cos(angle) * radius;
    icePos[i3 + 1] = 0.3 + rand() * 17.5;
    icePos[i3 + 2] = Math.sin(angle) * radius;

    iceData[i4] = 0.14 + 0.24 * rand();         // Gentle fallSpeed
    iceData[i4 + 1] = 0.35 + 0.65 * rand();     // Horizontal swayAmp
    iceData[i4 + 2] = rand() * Math.PI * 2;     // Phase
    iceData[i4 + 3] = rand();                   // Seed
  }

  const iceGeo = new THREE.BufferGeometry();
  iceGeo.setAttribute('position', new THREE.BufferAttribute(icePos, 3));
  iceGeo.setAttribute('aCrystal', new THREE.BufferAttribute(iceData, 4));
  iceGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, 0), 28);

  const iceMat = new THREE.ShaderMaterial({
    vertexShader: ICE_CRYSTAL_VERTEX_SHADER,
    fragmentShader: ICE_CRYSTAL_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: initialPixelRatio },
      uHueShift: { value: 0.0 },
      uFogDensity: { value: ATMOSPHERE_FOG_DENSITY },
      uFocusDistance: { value: 20.0 },
      uFocusRange: { value: 3.1 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const icePoints = new THREE.Points(iceGeo, iceMat);
  icePoints.name = 'WeightlessMicroIceCrystals';
  icePoints.frustumCulled = false;
  group.add(icePoints);

  // --- 3. Occasional Celestial Shooting Stars ---
  const meteors: MeteorSlot[] = [];
  const meteorIndices: number[] = [];
  for (let s = 0; s < METEOR_SEGMENTS; s++) {
    const base = s * 2;
    meteorIndices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  const createMeteorSlot = (): MeteorSlot => {
    const vertCount = (METEOR_SEGMENTS + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const tangents = new Float32Array(vertCount * 3);
    const sides = new Float32Array(vertCount);
    const progresses = new Float32Array(vertCount);

    for (let s = 0; s <= METEOR_SEGMENTS; s++) {
      const p = s / METEOR_SEGMENTS;
      sides[s * 2] = -1;
      sides[s * 2 + 1] = 1;
      progresses[s * 2] = p;
      progresses[s * 2 + 1] = p;
    }

    const geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const tanAttr = new THREE.BufferAttribute(tangents, 3);
    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('aTangent', tanAttr);
    geometry.setAttribute('aSide', new THREE.BufferAttribute(sides, 1));
    geometry.setAttribute('aProgress', new THREE.BufferAttribute(progresses, 1));
    geometry.setIndex(meteorIndices);

    const material = new THREE.ShaderMaterial({
      vertexShader: METEOR_VERTEX_SHADER,
      fragmentShader: METEOR_FRAGMENT_SHADER,
      uniforms: {
        uWidth: { value: 0.085 },
        uOpacity: { value: 0.0 },
        uHueShift: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    group.add(mesh);

    return {
      mesh,
      geometry,
      material,
      posAttr,
      tanAttr,
      active: false,
      elapsed: 0,
      duration: 1.35,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      arcDrop: 2.2,
      tailSpan: 0.34,
    };
  };

  for (let i = 0; i < METEOR_POOL_SIZE; i++) {
    meteors.push(createMeteorSlot());
  }

  // --- 4. Delicate Distant 3D Chrysanthemum Stardust Fireworks ---
  const fwPositions = new Float32Array(FIREWORK_TOTAL_PARTICLES * 3);
  const fwColors = new Float32Array(FIREWORK_TOTAL_PARTICLES * 3);
  const fwStyles = new Float32Array(FIREWORK_TOTAL_PARTICLES * 2);

  const fwPosAttr = new THREE.BufferAttribute(fwPositions, 3);
  const fwColAttr = new THREE.BufferAttribute(fwColors, 3);
  const fwStyleAttr = new THREE.BufferAttribute(fwStyles, 2);
  fwPosAttr.setUsage(THREE.DynamicDrawUsage);
  fwColAttr.setUsage(THREE.DynamicDrawUsage);
  fwStyleAttr.setUsage(THREE.DynamicDrawUsage);

  const fwGeo = new THREE.BufferGeometry();
  fwGeo.setAttribute('position', fwPosAttr);
  fwGeo.setAttribute('aColor', fwColAttr);
  fwGeo.setAttribute('aFwStyle', fwStyleAttr);
  fwGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, -16), 42);

  const fwMat = new THREE.ShaderMaterial({
    vertexShader: FIREWORK_VERTEX_SHADER,
    fragmentShader: FIREWORK_FRAGMENT_SHADER,
    uniforms: {
      uPixelRatio: { value: initialPixelRatio },
      uHueShift: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const fwPoints = new THREE.Points(fwGeo, fwMat);
  fwPoints.name = 'DistantStardustFireworks';
  fwPoints.frustumCulled = false;
  group.add(fwPoints);

  interface FireworkBurst {
    active: boolean;
    elapsed: number;
    launchDuration: number;
    burstDuration: number;
    duration: number;
    launchStart: THREE.Vector3;
    center: THREE.Vector3;
    dirs: THREE.Vector3[];
    speeds: number[];
    tintA: THREE.Color;
    tintB: THREE.Color;
    isDoubleRing: boolean;
  }

  const fwPalettes: Array<[number, number]> = [
    [0xffe6b0, 0x86ccff],
    [0xdcf2ff, 0xffd0dc],
    [0xffe2a0, 0xc8b8ff],
  ];

  const fireworks: FireworkBurst[] = Array.from({ length: FIREWORK_POOL_SIZE }, () => ({
    active: false,
    elapsed: 0,
    launchDuration: 0.55,
    burstDuration: 2.35,
    duration: 2.9,
    launchStart: new THREE.Vector3(),
    center: new THREE.Vector3(),
    dirs: Array.from({ length: FIREWORK_SPARKS_PER_BURST }, () => new THREE.Vector3()),
    speeds: new Array<number>(FIREWORK_SPARKS_PER_BURST).fill(2.5),
    tintA: new THREE.Color(0xffe6b0),
    tintB: new THREE.Color(0x86ccff),
    isDoubleRing: false,
  }));

  let nextFireworkCountdown = 2.6;
  let fireworkSideToggle = -1;
  let currentMorph = 0;
  let cameraAzimuth = 0;

  const toSkyWorld = (lateral: number, depthBehindTree: number, y: number, out: THREE.Vector3): void => {
    const rightX = Math.cos(cameraAzimuth);
    const rightZ = -Math.sin(cameraAzimuth);
    const backX = -Math.sin(cameraAzimuth);
    const backZ = -Math.cos(cameraAzimuth);
    out.set(rightX * lateral + backX * depthBehindTree, y, rightZ * lateral + backZ * depthBehindTree);
  };

  const spawnFirework = (): void => {
    const slot = fireworks.find((f) => !f.active);
    if (!slot) return;

    fireworkSideToggle *= -1;
    const lat = fireworkSideToggle * (3.8 + rand() * 4.4);
    const y = 7.2 + rand() * 3.6;
    const depth = 10.5 + rand() * 7.5;
    const sideDrift = fireworkSideToggle * (0.45 + rand() * 0.55);

    toSkyWorld(lat, depth, y, slot.center);
    toSkyWorld(lat - sideDrift, depth, y - 3.8, slot.launchStart);
    slot.launchDuration = 0.55;
    slot.burstDuration = 2.25 + rand() * 0.55;
    slot.duration = slot.launchDuration + slot.burstDuration;
    slot.elapsed = 0;
    slot.isDoubleRing = rand() < 0.55;

    const pal = fwPalettes[Math.floor(rand() * fwPalettes.length)];
    slot.tintA.setHex(pal[0]);
    slot.tintB.setHex(pal[1]);

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < FIREWORK_SPARKS_PER_BURST; i++) {
      const yy = 1 - (i / (FIREWORK_SPARKS_PER_BURST - 1)) * 2;
      const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
      const theta = goldenAngle * i + (rand() - 0.5) * 0.14;
      slot.dirs[i].set(Math.cos(theta) * rad, yy, Math.sin(theta) * rad);

      const isInnerRing = slot.isDoubleRing && i % 3 === 0;
      const feather = 0.84 + 0.34 * rand();
      slot.speeds[i] = (isInnerRing ? 1.32 + rand() * 0.26 : 2.12 + rand() * 0.40) * feather;
    }

    slot.active = true;
  };

  let nextMeteorCountdown = 6.2; // First serene shooting star arrives gracefully right after intro
  const pScratch = new THREE.Vector3();
  const nextScratch = new THREE.Vector3();
  const tanScratch = new THREE.Vector3();

  const sampleMeteorPath = (slot: MeteorSlot, u: number, out: THREE.Vector3): void => {
    const cu = Math.max(0, Math.min(1, u));
    out.lerpVectors(slot.startPos, slot.endPos, cu);
    // Gentle celestial horizon curvature
    out.y += Math.sin(cu * Math.PI) * slot.arcDrop;
  };

  const spawnMeteor = (): void => {
    const slot = meteors.find((m) => !m.active);
    if (!slot) return;

    // Choose a high sweeping diagonal arc across the nocturnal sky
    const skyAzimuth = rand() * Math.PI * 2;
    const dist = 34 + rand() * 14;
    const spanAngle = (0.42 + rand() * 0.28) * (rand() < 0.5 ? 1 : -1);

    const startY = 17.5 + rand() * 10.5;
    const endY = startY - (5.8 + rand() * 5.6);

    slot.startPos.set(Math.cos(skyAzimuth) * dist, startY, Math.sin(skyAzimuth) * dist);
    slot.endPos.set(
      Math.cos(skyAzimuth + spanAngle) * dist,
      endY,
      Math.sin(skyAzimuth + spanAngle) * dist,
    );
    slot.arcDrop = 1.6 + rand() * 1.4;
    slot.duration = 1.25 + rand() * 0.45;
    slot.tailSpan = 0.28 + rand() * 0.14;
    slot.elapsed = 0;
    slot.active = true;
    slot.mesh.visible = true;
  };

  return {
    group,
    update(elapsedTime: number, dt: number) {
      arcMat.uniforms.uTime.value = elapsedTime;
      iceMat.uniforms.uTime.value = elapsedTime;

      nextMeteorCountdown -= dt;
      if (nextMeteorCountdown <= 0) {
        spawnMeteor();
        nextMeteorCountdown = 7.2 + rand() * 5.8;
      }

      // Update distant delicate 2-stage rising-launch silky willow fireworks
      nextFireworkCountdown -= dt;
      if (nextFireworkCountdown <= 0) {
        spawnFirework();
        nextFireworkCountdown = 3.8 + rand() * 3.4;
      }

      const morphAtten = 1.0 - 0.55 * currentMorph;
      let fwNeedUpload = false;
      for (let b = 0; b < FIREWORK_POOL_SIZE; b++) {
        const fw = fireworks[b];
        const baseParticleIdx = b * FIREWORK_SPARKS_PER_BURST * FIREWORK_TRAIL_STEPS;
        const totalInBurst = FIREWORK_SPARKS_PER_BURST * FIREWORK_TRAIL_STEPS;

        if (!fw.active) {
          for (let k = 0; k < totalInBurst; k++) {
            fwStyles[(baseParticleIdx + k) * 2 + 1] = 0;
          }
          continue;
        }

        fwNeedUpload = true;
        fw.elapsed += dt;
        if (fw.elapsed < 0) {
          for (let k = 0; k < totalInBurst; k++) {
            fwStyles[(baseParticleIdx + k) * 2 + 1] = 0;
          }
          continue;
        }
        if (fw.elapsed >= fw.duration) {
          fw.active = false;
          for (let k = 0; k < totalInBurst; k++) {
            fwStyles[(baseParticleIdx + k) * 2 + 1] = 0;
          }
          continue;
        }

        if (fw.elapsed < fw.launchDuration) {
          // Stage A: delicate rising golden-champagne comet leading up to burst apex
          const apexFade = 1.0 - Math.pow(Math.max(0, (fw.elapsed / fw.launchDuration - 0.72) / 0.28), 2.0);
          for (let step = 0; step < FIREWORK_TRAIL_STEPS; step++) {
            const idx = baseParticleIdx + step;
            const i3 = idx * 3;
            const i2 = idx * 2;
            const uSample = Math.max(0, (fw.elapsed - step * 0.022) / fw.launchDuration);
            const easedU = 1.0 - Math.pow(1.0 - uSample, 2.2);

            fwPositions[i3] = fw.launchStart.x + (fw.center.x - fw.launchStart.x) * easedU;
            fwPositions[i3 + 1] = fw.launchStart.y + (fw.center.y - fw.launchStart.y) * easedU;
            fwPositions[i3 + 2] = fw.launchStart.z + (fw.center.z - fw.launchStart.z) * easedU;

            fwColors[i3] = 1.0;
            fwColors[i3 + 1] = 0.90;
            fwColors[i3 + 2] = 0.68;

            const tailAtten = Math.pow(1.0 - step / FIREWORK_TRAIL_STEPS, 1.4);
            fwStyles[i2] = 1.18 - (step / (FIREWORK_TRAIL_STEPS - 1)) * 0.76;
            fwStyles[i2 + 1] = tailAtten * apexFade * 0.85 * morphAtten;
          }
          // Zero out remaining burst particles during launch stage
          for (let k = FIREWORK_TRAIL_STEPS; k < totalInBurst; k++) {
            fwStyles[(baseParticleIdx + k) * 2 + 1] = 0;
          }
          continue;
        }

        // Stage B: continuous silky weeping-willow filaments (13 progressively lagged trail beads per ray)
        const burstElapsed = fw.elapsed - fw.launchDuration;
        const normT = Math.min(1.0, burstElapsed / fw.burstDuration);
        const dragK = 0.92;
        const gravity = 0.56;

        for (let i = 0; i < FIREWORK_SPARKS_PER_BURST; i++) {
          const dir = fw.dirs[i];
          const spd = fw.speeds[i];
          const isInner = fw.isDoubleRing && i % 3 === 0;
          const col = isInner ? fw.tintB : fw.tintA;

          for (let step = 0; step < FIREWORK_TRAIL_STEPS; step++) {
            const idx = baseParticleIdx + i * FIREWORK_TRAIL_STEPS + step;
            const i3 = idx * 3;
            const i2 = idx * 2;
            const stepFrac = step / (FIREWORK_TRAIL_STEPS - 1);

            const lag = Math.pow(stepFrac, 1.12) * 0.32;
            const tSample = Math.max(0, burstElapsed - lag);
            const dist = (spd / dragK) * (1.0 - Math.exp(-dragK * tSample));
            const drop = 0.5 * gravity * tSample * tSample;

            fwPositions[i3] = fw.center.x + dir.x * dist;
            fwPositions[i3 + 1] = fw.center.y + dir.y * dist - drop;
            fwPositions[i3 + 2] = fw.center.z + dir.z * dist;

            fwColors[i3] = col.r;
            fwColors[i3 + 1] = col.g;
            fwColors[i3 + 2] = col.b;

            const tailAtten = Math.pow(1.0 - step / FIREWORK_TRAIL_STEPS, 1.38);
            const lifeEnv = Math.sin(Math.min(1, normT * 3.0) * (Math.PI * 0.5)) * Math.pow(1.0 - normT, 1.55);
            const tipTwinkle =
              step <= 2 && normT > 0.45
                ? 0.72 + 0.46 * Math.sin(elapsedTime * 18.0 + i * 3.7 + step)
                : 0.84 + 0.16 * Math.sin(elapsedTime * 10.0 + i * 2.1);

            fwStyles[i2] = (1.26 - stepFrac * 0.80) * (1.0 - 0.30 * normT);
            fwStyles[i2 + 1] = lifeEnv * tailAtten * tipTwinkle * 0.88 * morphAtten;
          }
        }
      }

      if (fwNeedUpload) {
        fwPosAttr.needsUpdate = true;
        fwColAttr.needsUpdate = true;
        fwStyleAttr.needsUpdate = true;
      }

      for (const slot of meteors) {
        if (!slot.active) continue;

        slot.elapsed += dt;
        const t = slot.elapsed / slot.duration;
        if (t >= 1.0) {
          slot.active = false;
          slot.mesh.visible = false;
          continue;
        }

        // Smooth acceleration & poetic burn-out envelope
        const headU = Math.min(1.0, t * 1.15);
        const tailU = Math.max(0.0, headU - slot.tailSpan * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.85));
        const fade = Math.sin(Math.min(1, t) * Math.PI);
        slot.material.uniforms.uOpacity.value = Math.pow(fade, 0.72) * 0.95;

        const posArr = slot.posAttr.array as Float32Array;
        const tanArr = slot.tanAttr.array as Float32Array;

        for (let s = 0; s <= METEOR_SEGMENTS; s++) {
          const frac = s / METEOR_SEGMENTS;
          const u = tailU + (headU - tailU) * frac;
          sampleMeteorPath(slot, u, pScratch);
          sampleMeteorPath(slot, Math.min(1.0, u + 0.015), nextScratch);
          tanScratch.subVectors(nextScratch, pScratch);
          if (tanScratch.lengthSq() < 1e-6) {
            tanScratch.set(1, 0, 0);
          } else {
            tanScratch.normalize();
          }

          const baseIdx = s * 6;
          posArr[baseIdx] = pScratch.x;
          posArr[baseIdx + 1] = pScratch.y;
          posArr[baseIdx + 2] = pScratch.z;
          posArr[baseIdx + 3] = pScratch.x;
          posArr[baseIdx + 4] = pScratch.y;
          posArr[baseIdx + 5] = pScratch.z;

          tanArr[baseIdx] = tanScratch.x;
          tanArr[baseIdx + 1] = tanScratch.y;
          tanArr[baseIdx + 2] = tanScratch.z;
          tanArr[baseIdx + 3] = tanScratch.x;
          tanArr[baseIdx + 4] = tanScratch.y;
          tanArr[baseIdx + 5] = tanScratch.z;
        }

        slot.posAttr.needsUpdate = true;
        slot.tanAttr.needsUpdate = true;
      }
    },
    setPixelRatio(pixelRatio: number) {
      arcMat.uniforms.uPixelRatio.value = pixelRatio;
      iceMat.uniforms.uPixelRatio.value = pixelRatio;
      fwMat.uniforms.uPixelRatio.value = pixelRatio;
    },
    setHueShift(radians: number) {
      const skyFxHue = Math.max(-0.85, Math.min(1.15, radians));
      arcMat.uniforms.uHueShift.value = skyFxHue;
      iceMat.uniforms.uHueShift.value = skyFxHue;
      fwMat.uniforms.uHueShift.value = skyFxHue;
      for (const slot of meteors) {
        slot.material.uniforms.uHueShift.value = skyFxHue;
      }
    },
    setFocusDistance(distance: number) {
      iceMat.uniforms.uFocusDistance.value = distance;
    },
    setFocusRange(range: number) {
      iceMat.uniforms.uFocusRange.value = range;
    },
    setMorphProgress(progress: number) {
      currentMorph = progress;
      arcMat.uniforms.uMorph.value = progress;
    },
    setReflectionMode(enabled: boolean) {
      // Keep distant shooting stars visible in reflection for magical water shimmer,
      // while skipping sparse foreground ice crystals in the 512x512 reflection buffer
      icePoints.visible = !enabled;
      arcPoints.visible = !enabled;
    },
    setCameraAzimuth(azimuth: number) {
      cameraAzimuth = azimuth;
    },
    triggerHeroMeteor() {
      const slot = meteors.find((m) => !m.active) ?? meteors[0];
      if (!slot) return;
      toSkyWorld(-9.4, 14.5, 13.8, slot.startPos);
      toSkyWorld(1.4, 9.5, 3.8, slot.endPos);
      slot.arcDrop = 1.35;
      slot.duration = 1.18;
      slot.tailSpan = 0.36;
      slot.elapsed = 0;
      slot.active = true;
      slot.mesh.visible = true;
      nextMeteorCountdown = 6.5;
    },
    triggerImpactMeteor() {
      const slot = meteors.find((m) => !m.active) ?? meteors[0];
      if (!slot) return;
      toSkyWorld(-7.8, 4.2, 14.8, slot.startPos);
      slot.endPos.set(0.0, 0.08, 0.0);
      slot.arcDrop = 0.78;
      slot.duration = 1.05;
      slot.tailSpan = 0.42;
      slot.elapsed = 0;
      slot.active = true;
      slot.mesh.visible = true;
      nextMeteorCountdown = 7.8;
    },
    triggerCelebrationSalvo() {
      const configs: Array<{
        lat: number;
        depth: number;
        y: number;
        launchLat: number;
        launchY: number;
        delay: number;
        palette: [number, number];
      }> = [
        {
          lat: -4.5,
          depth: 12.4,
          y: 8.3,
          launchLat: -3.9,
          launchY: 4.4,
          delay: 0,
          palette: [0xffe6b0, 0x86ccff],
        },
        {
          lat: 4.7,
          depth: 13.0,
          y: 9.0,
          launchLat: 4.1,
          launchY: 5.0,
          delay: -0.18,
          palette: [0xdcf2ff, 0xffd0dc],
        },
      ];

      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let b = 0; b < Math.min(FIREWORK_POOL_SIZE, configs.length); b++) {
        const slot = fireworks[b];
        const cfg = configs[b];
        toSkyWorld(cfg.lat, cfg.depth, cfg.y, slot.center);
        toSkyWorld(cfg.launchLat, cfg.depth, cfg.launchY, slot.launchStart);
        slot.launchDuration = 0.55;
        slot.burstDuration = 2.45;
        slot.duration = slot.launchDuration + slot.burstDuration;
        slot.elapsed = cfg.delay;
        slot.isDoubleRing = true;
        slot.tintA.setHex(cfg.palette[0]);
        slot.tintB.setHex(cfg.palette[1]);

        for (let i = 0; i < FIREWORK_SPARKS_PER_BURST; i++) {
          const yy = 1 - (i / (FIREWORK_SPARKS_PER_BURST - 1)) * 2;
          const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
          const theta = goldenAngle * i + (rand() - 0.5) * 0.14;
          slot.dirs[i].set(Math.cos(theta) * rad, yy, Math.sin(theta) * rad);
          const isInnerRing = i % 3 === 0;
          const feather = 0.84 + 0.34 * rand();
          slot.speeds[i] = (isInnerRing ? 1.32 + rand() * 0.26 : 2.12 + rand() * 0.40) * feather;
        }
        slot.active = true;
      }
      nextFireworkCountdown = 5.2;
    },
    dispose() {
      arcGeo.dispose();
      arcMat.dispose();
      iceGeo.dispose();
      iceMat.dispose();
      fwGeo.dispose();
      fwMat.dispose();
      for (const slot of meteors) {
        slot.geometry.dispose();
        slot.material.dispose();
      }
    },
  };
}
