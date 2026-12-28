import * as THREE from 'three';
import { TREE_BASE_Y, TREE_HEIGHT } from './ParticleTree';

const VOLUMETRIC_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying float vHeightNorm;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vHeightNorm = clamp(uv.y, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const VOLUMETRIC_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHueShift;
  uniform float uIntro;
  uniform float uMorph;
  uniform float uIsReflection;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying float vHeightNorm;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    // High-power NdotV edge dissolve guarantees ZERO visible geometric silhouette from any angle
    float ndotv = abs(dot(normalize(vNormalWorld), viewDir));
    float volumetricDepth = pow(ndotv, 3.2);

    // Smooth vertical fade at base and apex
    float verticalEnv = smoothstep(0.0, 0.24, vHeightNorm) * smoothstep(1.0, 0.68, vHeightNorm);

    // Soft rising 3D continuous internal nebula wisps (zero grid cells or azimuth seams)
    float w1 = 0.5 + 0.5 * sin(dot(vWorldPos, vec3(1.65, 2.10, -1.45)) - uTime * 0.42);
    float w2 = 0.5 + 0.5 * cos(dot(vWorldPos, vec3(-2.35, 3.40, 1.95)) - uTime * 0.58 + w1 * 0.9);
    float mistTex = 0.58 + 0.42 * (w1 * 0.62 + w2 * 0.38);

    // Synchronized 5-second ascending breathing light pulse from tree base to crown
    float breathCycle = fract(uTime / 5.0);
    float pulseCenter = breathCycle * 1.48 - 0.24;
    float distToWave = vHeightNorm - pulseCenter;
    float waveWidth = distToWave < 0.0 ? 0.26 : 0.16;
    float breathPulse = exp(-pow(distToWave / waveWidth, 2.0));

    // Frosted glacial ice-blue & snow-silver volumetric core glow
    vec3 snowSilver   = vec3(0.74, 0.88, 1.00);
    vec3 glacierBlue  = vec3(0.24, 0.58, 0.98);
    vec3 warmStarCore = vec3(1.00, 0.88, 0.66);

    vec3 col = mix(glacierBlue, snowSilver, smoothstep(0.12, 0.78, vHeightNorm));
    col = mix(col, warmStarCore, breathPulse * 0.28);
    col = applyHueShift(col, uHueShift);

    float introFade = smoothstep(0.22, 0.95, uIntro);
    float morphFade = 1.0 - smoothstep(0.05, 0.85, uMorph) * 0.82;
    float reflScale = mix(1.0, 0.65, uIsReflection);

    // Whisper-subtle atmospheric volumetric density (strictly below bloom threshold)
    float density = volumetricDepth * verticalEnv * mistTex * (0.048 + 0.038 * breathPulse) * introFade * morphFade * reflScale;

    gl_FragColor = vec4(col * density, 1.0);
  }
`;

export interface VolumetricCoreAuraHandle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number) => void;
  setHueShift: (radians: number) => void;
  setIntroProgress: (progress: number) => void;
  setMorphProgress: (progress: number) => void;
  setReflectionMode: (enabled: boolean) => void;
  dispose: () => void;
}

/**
 * Borderless volumetric internal starlight aura inside the tree heart.
 * Uses high-power NdotV smooth dissolution + rising mist noise so zero hard geometry
 * ever appears while infusing the tree core with velvety, dreamy illuminated depth.
 */
export function createVolumetricCoreAura(): VolumetricCoreAuraHandle {
  // Smooth organic teardrop/fir-core lathe profile (no flat base cap or sharp tip)
  const points: THREE.Vector2[] = [];
  const segments = 28;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const y = TREE_BASE_Y + 0.15 + t * (TREE_HEIGHT - 0.1);
    const domeCap = Math.sin(Math.min(1, t * 5.0) * (Math.PI * 0.5));
    const taper = Math.pow(1.0 - t, 1.12);
    const radius = Math.max(0.02, 2.05 * taper * domeCap);
    points.push(new THREE.Vector2(radius, y));
  }

  const geometry = new THREE.LatheGeometry(points, 36);
  const material = new THREE.ShaderMaterial({
    vertexShader: VOLUMETRIC_VERTEX_SHADER,
    fragmentShader: VOLUMETRIC_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uHueShift: { value: 0.0 },
      uIntro: { value: 0.0 },
      uMorph: { value: 0.0 },
      uIsReflection: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'VolumetricStarlightCoreAura';
  mesh.renderOrder = -2;

  return {
    mesh,
    update(elapsedTime: number) {
      material.uniforms.uTime.value = elapsedTime;
    },
    setHueShift(radians: number) {
      material.uniforms.uHueShift.value = radians;
    },
    setIntroProgress(progress: number) {
      material.uniforms.uIntro.value = progress;
    },
    setMorphProgress(progress: number) {
      material.uniforms.uMorph.value = progress;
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
