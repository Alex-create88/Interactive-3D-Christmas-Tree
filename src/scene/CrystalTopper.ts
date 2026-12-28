import * as THREE from 'three';
import { TREE_CROWN_Y } from './ParticleTree';

const GALAXY_HEART_Y = 4.35;

const HALO_VERTEX_SHADER = /* glsl */ `
  uniform float uScale;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mvCenter.xy += position.xy * uScale;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const HALO_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPulse;
  uniform float uHueShift;
  uniform float uOpacity;
  uniform float uIsReflection;

  varying vec2 vUv;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Strictly restrained soft aura so the 5-point star's crisp silhouette & facets are NEVER obscured
    float softCore = exp(-r * r * 11.0) * 0.16;
    float mistHalo = exp(-r * r * 3.2) * 0.068;

    // Whisper-fine horizontal anamorphic starlight streak
    float anamorphicH = exp(-abs(p.y) * 76.0) * exp(-abs(p.x) * 1.85) * 0.30;
    float verticalRay = exp(-abs(p.x) * 46.0) * exp(-abs(p.y) * 4.2) * 0.10;

    float edgeMask = smoothstep(1.0, 0.18, r);
    float rays = (anamorphicH + verticalRay) * (0.85 + 0.22 * uPulse);
    float glow = (softCore + mistHalo + rays) * edgeMask;

    vec3 warmGold  = vec3(1.00, 0.85, 0.52);
    vec3 warmWhite = vec3(1.00, 0.94, 0.80);
    vec3 frostTip  = vec3(0.76, 0.90, 1.00);

    vec3 col = mix(warmWhite, warmGold, smoothstep(0.06, 0.48, r));
    col = mix(col, frostTip, smoothstep(0.35, 0.92, abs(p.x)) * 0.28);
    col = applyHueShift(col, uHueShift);

    float intensity = (0.78 + 0.24 * uPulse) * uOpacity * mix(1.0, 0.68, uIsReflection);
    gl_FragColor = vec4(col * glow * intensity, 1.0);
  }
`;

/**
 * Clean, sculpted 60-facet diamond-cut 3D 5-point optical crystal star:
 * 10-vertex outer/inner perimeter ring at z = 0, raised intermediate crown ridge rings
 * on front (+crownDepth) and back (-crownDepth), and faceted central star tables.
 */
function buildDiamondCutFivePointStarGeometry(
  outerRadius: number,
  innerRadius: number,
  crownRatio: number,
  crownDepth: number,
  apexDepth: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const perimeter: THREE.Vector3[] = [];
  const crownFront: THREE.Vector3[] = [];
  const crownBack: THREE.Vector3[] = [];
  const points = 5;
  const count = points * 2;

  for (let i = 0; i < count; i++) {
    const isOuter = i % 2 === 0;
    const r = isOuter ? outerRadius : innerRadius;
    // Start at +PI/2 so the top spire points straight up (+Y)
    const angle = Math.PI * 0.5 + (i * Math.PI) / points;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    perimeter.push(new THREE.Vector3(px, py, 0));
    crownFront.push(new THREE.Vector3(px * crownRatio, py * crownRatio, crownDepth));
    crownBack.push(new THREE.Vector3(px * crownRatio, py * crownRatio, -crownDepth));
  }

  const frontApex = new THREE.Vector3(0, 0, apexDepth);
  const backApex = new THREE.Vector3(0, 0, -apexDepth);

  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    const pA = perimeter[i];
    const pB = perimeter[next];
    const cfA = crownFront[i];
    const cfB = crownFront[next];
    const cbA = crownBack[i];
    const cbB = crownBack[next];

    // Front outer bevels (CCW outward toward +Z)
    positions.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z, cfB.x, cfB.y, cfB.z);
    positions.push(pA.x, pA.y, pA.z, cfB.x, cfB.y, cfB.z, cfA.x, cfA.y, cfA.z);
    // Front central star table (CCW outward toward +Z)
    positions.push(frontApex.x, frontApex.y, frontApex.z, cfA.x, cfA.y, cfA.z, cfB.x, cfB.y, cfB.z);

    // Back outer bevels (CCW outward toward -Z)
    positions.push(pA.x, pA.y, pA.z, cbB.x, cbB.y, cbB.z, pB.x, pB.y, pB.z);
    positions.push(pA.x, pA.y, pA.z, cbA.x, cbA.y, cbA.z, cbB.x, cbB.y, cbB.z);
    // Back central star table (CCW outward toward -Z)
    positions.push(backApex.x, backApex.y, backApex.z, cbB.x, cbB.y, cbB.z, cbA.x, cbA.y, cbA.z);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function createCrystalStudioEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x050c1c);

  const panelGeo = new THREE.PlaneGeometry(1, 1);

  const addSoftbox = (
    colorHex: number,
    intensity: number,
    pos: [number, number, number],
    scale: [number, number],
  ): void => {
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], 1);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  addSoftbox(0xffe8b8, 5.2, [-5.5, 4.2, 5.2], [2.8, 7.0]);
  addSoftbox(0x98d8ff, 4.2, [5.8, 2.5, -4.5], [2.8, 6.2]);
  addSoftbox(0xffffff, 5.6, [0.4, 7.0, 1.2], [6.0, 1.5]);
  addSoftbox(0xffc2d0, 2.6, [-4.5, -2.5, -5.0], [3.5, 2.5]);
  addSoftbox(0xffe2a8, 3.4, [4.2, -1.8, 5.2], [2.6, 3.6]);
  addSoftbox(0xffffff, 5.8, [-2.2, 5.2, 4.0], [0.85, 0.85]);
  addSoftbox(0x9be0ff, 4.8, [2.6, 3.8, -3.6], [0.9, 0.9]);

  const envRT = pmremGenerator.fromScene(envScene, 0.035);

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
      obj.material.dispose();
    }
  });
  panelGeo.dispose();
  pmremGenerator.dispose();

  return envRT.texture;
}

export function rotateColorHue(base: THREE.Color, angle: number, out: THREE.Color): THREE.Color {
  if (Math.abs(angle) < 0.0001) {
    return out.copy(base);
  }
  const k = 0.57735027;
  const c = Math.cos(angle);
  const s = sinSafe(angle);
  const r = base.r;
  const g = base.g;
  const b = base.b;
  const dot = k * (r + g + b);
  const crossR = k * (b - g);
  const crossG = k * (r - b);
  const crossB = k * (g - r);

  out.setRGB(
    Math.max(0, r * c + crossR * s + k * dot * (1 - c)),
    Math.max(0, g * c + crossG * s + k * dot * (1 - c)),
    Math.max(0, b * c + crossB * s + k * dot * (1 - c)),
    THREE.LinearSRGBColorSpace,
  );
  return out;
}

function sinSafe(angle: number): number {
  return Math.sin(angle);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export interface CrystalTopperHandle {
  group: THREE.Group;
  envMap: THREE.Texture;
  update: (elapsedTime: number, cameraAzimuth?: number) => void;
  setHueShift: (radians: number) => void;
  setIntroProgress: (progress: number) => void;
  setMorphProgress: (progress: number) => void;
  setAudioPulse: (pulse: number) => void;
  setReflectionMode: (enabled: boolean) => void;
  dispose: () => void;
}

/**
 * Clean, single sculpted 20-facet beveled 3D Warm Champagne-Gold 5-Point Star:
 * - Crisp, legible golden facets with controlled glow (never overexposed or washed out)
 * - Gentle poised shimmer sway so the iconic 5-point silhouette always reads cleanly
 * - In Galaxy mode, glides to the cosmic heart, scales up gracefully (1.62x), and shines
 *   softly brighter than the dimmed surrounding Milky Way while keeping every facet sharp
 */
export function createCrystalTopper(renderer: THREE.WebGLRenderer): CrystalTopperHandle {
  const group = new THREE.Group();
  group.name = 'GoldenFivePointStarTopper';
  group.position.set(0, TREE_CROWN_Y, 0);

  const envMap = createCrystalStudioEnvMap(renderer);

  const baseStarColor = new THREE.Color(0xf6fbff);
  const baseStarAttenuation = new THREE.Color(0xfff1d0);
  const baseStarEmissive = new THREE.Color(0xf5cf86);
  const baseInnerCoreColor = new THREE.Color(0xfff0c4);
  const baseKeyLightColor = new THREE.Color(0xfff2d6);
  const baseRimLightColor = new THREE.Color(0xbce4ff);
  const baseBackRimLightColor = new THREE.Color(0xdcf0ff);

  // Clean classic golden-ratio 5-point star with 60 crisp diamond-cut optical crystal facets
  const starGeo = buildDiamondCutFivePointStarGeometry(0.44, 0.19, 0.46, 0.105, 0.155);
  const innerCoreGeo = buildDiamondCutFivePointStarGeometry(0.155, 0.068, 0.48, 0.044, 0.072);

  const starMaterial = new THREE.MeshPhysicalMaterial({
    color: baseStarColor.clone(),
    emissive: baseStarEmissive.clone(),
    emissiveIntensity: 0.09,
    roughness: 0.024,
    metalness: 0.04,
    transmission: 0.86,
    thickness: 0.82,
    ior: 2.24,
    dispersion: 0.92,
    attenuationColor: baseStarAttenuation.clone(),
    attenuationDistance: 1.75,
    reflectivity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.020,
    iridescence: 0.72,
    iridescenceIOR: 1.48,
    iridescenceThicknessRange: [180, 480],
    specularIntensity: 1.0,
    specularColor: new THREE.Color(0xffffff),
    envMap,
    envMapIntensity: 2.45,
    flatShading: true,
  });

  // Opaque faceted champagne-diamond jewel nucleus so transmission physically refracts & disperses it
  const innerCoreMat = new THREE.MeshPhysicalMaterial({
    color: baseInnerCoreColor.clone(),
    emissive: baseStarEmissive.clone(),
    emissiveIntensity: 0.28,
    roughness: 0.035,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMap,
    envMapIntensity: 2.2,
    flatShading: true,
  });

  const starPivot = new THREE.Group();
  starPivot.name = 'CrystalStarPivot';

  const starMesh = new THREE.Mesh(starGeo, starMaterial);
  const innerCoreMesh = new THREE.Mesh(innerCoreGeo, innerCoreMat);

  // Ultra-fine optical prism edge highlight tracing the 60 diamond-cut crystal bevel ridges
  const edgeGeo = new THREE.EdgesGeometry(starGeo, 14);
  const baseEdgeColor = new THREE.Color(0xfffaf0);
  const edgeMat = new THREE.LineBasicMaterial({
    color: baseEdgeColor.clone(),
    transparent: true,
    opacity: 0.17,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);

  starPivot.add(starMesh, innerCoreMesh, edgeLines);
  group.add(starPivot);

  // Subtle restrained halo & whisper horizontal starlight streak (kept behind star so facets stay crisp)
  const haloGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const haloMaterial = new THREE.ShaderMaterial({
    vertexShader: HALO_VERTEX_SHADER,
    fragmentShader: HALO_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uPulse: { value: 0 },
      uScale: { value: 2.35 },
      uHueShift: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uIsReflection: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const haloMesh = new THREE.Mesh(haloGeo, haloMaterial);
  haloMesh.name = 'GoldenStarAuraHalo';
  haloMesh.renderOrder = 2;
  group.add(haloMesh);

  // Sculptural warm key + cool rim + back kicker lighting rotating with camera azimuth
  const lightRig = new THREE.Group();
  lightRig.name = 'CrystalStarLightRig';
  group.add(lightRig);

  const keyLight = new THREE.PointLight(baseKeyLightColor.getHex(), 4.8, 5.2, 1.8);
  keyLight.position.set(-1.35, 1.1, 1.65);
  lightRig.add(keyLight);

  const rimLight = new THREE.PointLight(baseRimLightColor.getHex(), 3.4, 5.2, 1.8);
  rimLight.position.set(1.45, -0.25, 1.15);
  lightRig.add(rimLight);

  const backRimLight = new THREE.PointLight(baseBackRimLightColor.getHex(), 3.2, 5.2, 1.8);
  backRimLight.position.set(0.0, 0.85, -1.35);
  lightRig.add(backRimLight);

  let introProgress = 0;
  let morphProgress = 0;
  let audioPulse = 0;
  let smoothCamAzimuth = 0;
  let hasInitAzimuth = false;

  return {
    group,
    envMap,
    update(elapsedTime: number, cameraAzimuth?: number) {
      if (cameraAzimuth !== undefined) {
        if (!hasInitAzimuth) {
          smoothCamAzimuth = cameraAzimuth;
          hasInitAzimuth = true;
        } else {
          const diff = Math.atan2(
            Math.sin(cameraAzimuth - smoothCamAzimuth),
            Math.cos(cameraAzimuth - smoothCamAzimuth),
          );
          smoothCamAzimuth += diff * 0.16;
        }
      }
      lightRig.rotation.y = smoothCamAzimuth;

      const introReveal = smoothstep(0.54, 0.98, introProgress);
      const introEaseOut = 1.0 - Math.pow(1.0 - introReveal, 3.0);

      const morphEase = morphProgress * morphProgress * (3.0 - 2.0 * morphProgress);
      const morphSwirl = Math.sin(morphEase * Math.PI);

      const introYOffset = (1.0 - introEaseOut) * -0.55;
      const targetY = TREE_CROWN_Y * (1.0 - morphEase) + GALAXY_HEART_Y * morphEase + introYOffset;
      group.position.y = targetY + Math.sin(elapsedTime * 0.72) * 0.022;

      // Tree mode: refined crown scale (1.0x) -> Galaxy mode: commanding focal star (2.05x) at wide cosmic pullback
      const morphScale = 1.0 + 1.05 * morphEase;
      const finalScale = Math.max(0.001, introEaseOut * morphScale);
      starPivot.scale.setScalar(finalScale);
      starPivot.visible = introReveal > 0.01;

      // Poised gentle crystalline shimmer sway (±21 deg) facing camera azimuth so 5-point silhouette stays iconic from any 360 deg orbit angle
      const introSpin = (1.0 - introEaseOut) * Math.PI * 1.5;
      const morphSpin = morphSwirl * Math.PI * 0.65;
      starPivot.rotation.y = smoothCamAzimuth + Math.sin(elapsedTime * 0.48) * 0.36 + introSpin + morphSpin;
      starPivot.rotation.z = Math.sin(elapsedTime * 0.36) * 0.032;
      starPivot.rotation.x = Math.cos(elapsedTime * 0.42) * 0.05;
      innerCoreMesh.rotation.z = Math.sin(elapsedTime * 0.65) * 0.085;

      const breathCycle = (elapsedTime / 5.0) % 1.0;
      const pulseCenter = breathCycle * 1.48 - 0.24;
      const distToApex = 1.0 - pulseCenter;
      const waveWidth = distToApex < 0 ? 0.26 : 0.16;
      const apexArrival = Math.exp(-Math.pow(distToApex / waveWidth, 2.0));
      const gentleBaseBreath = 0.5 + 0.5 * Math.sin(elapsedTime * ((Math.PI * 2) / 5.0) - Math.PI * 0.4);
      const pulse = Math.min(1.0, apexArrival * 0.75 + gentleBaseBreath * 0.25);

      // Carefully calibrated restrained crystal luminance:
      // Outer shell stays crystal-clear sparkling glass; inner champagne core softly lifts in Galaxy mode
      const baseEmissive = 0.08 + 0.09 * morphEase;
      starMaterial.emissiveIntensity = (baseEmissive + 0.05 * pulse + 0.14 * audioPulse) * introEaseOut;
      starMaterial.envMapIntensity = 2.45 + 0.25 * morphEase + 0.28 * audioPulse;

      innerCoreMat.emissiveIntensity = (0.24 + 0.22 * morphEase + 0.14 * pulse + 0.22 * audioPulse) * introEaseOut;
      edgeMat.opacity = (0.16 + 0.10 * morphEase + 0.06 * pulse + 0.08 * audioPulse) * introEaseOut;

      keyLight.intensity = (2.8 + 0.75 * morphEase) * introEaseOut;
      rimLight.intensity = (2.0 + 0.60 * morphEase) * introEaseOut;
      backRimLight.intensity = (2.2 + 0.65 * morphEase) * introEaseOut;

      haloMaterial.uniforms.uTime.value = elapsedTime;
      haloMaterial.uniforms.uPulse.value = pulse;
      haloMaterial.uniforms.uScale.value = (2.20 + 0.18 * pulse + 0.16 * audioPulse) * (1.0 + 0.68 * morphEase);
      haloMaterial.uniforms.uOpacity.value = introEaseOut * (0.62 + 0.16 * morphEase + 0.22 * audioPulse);
    },
    setHueShift(radians: number) {
      // Damp hue rotation on the diamond crystal star so it always stays crisp crystal/champagne metal
      const starRad = Math.max(-0.55, Math.min(0.9, radians)) * 0.22;
      haloMaterial.uniforms.uHueShift.value = starRad;

      rotateColorHue(baseStarAttenuation, starRad, starMaterial.attenuationColor);
      rotateColorHue(baseStarEmissive, starRad, starMaterial.emissive);
      rotateColorHue(baseInnerCoreColor, starRad, innerCoreMat.color);
      rotateColorHue(baseStarEmissive, starRad, innerCoreMat.emissive);
      rotateColorHue(baseEdgeColor, starRad, edgeMat.color);
      rotateColorHue(baseKeyLightColor, starRad, keyLight.color);
      rotateColorHue(baseRimLightColor, starRad, rimLight.color);
      rotateColorHue(baseBackRimLightColor, starRad, backRimLight.color);
    },
    setIntroProgress(progress: number) {
      introProgress = progress;
    },
    setMorphProgress(progress: number) {
      morphProgress = progress;
    },
    setAudioPulse(pulse: number) {
      audioPulse = pulse;
    },
    setReflectionMode(enabled: boolean) {
      haloMaterial.uniforms.uIsReflection.value = enabled ? 1.0 : 0.0;
    },
    dispose() {
      starGeo.dispose();
      innerCoreGeo.dispose();
      edgeGeo.dispose();
      haloGeo.dispose();
      starMaterial.dispose();
      innerCoreMat.dispose();
      edgeMat.dispose();
      haloMaterial.dispose();
      envMap.dispose();
    },
  };
}
