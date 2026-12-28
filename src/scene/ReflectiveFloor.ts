import * as THREE from 'three';
import { ATMOSPHERE_FOG_DENSITY } from './BackdropAtmosphere';

const REFLECTION_RESOLUTION = 512;
const FLOOR_RADIUS = 16.5;

const FLOOR_VERTEX_SHADER = /* glsl */ `
  uniform mat4 uTextureMatrix;

  varying vec4 vReflectUv;
  varying vec3 vWorldPos;
  varying float vViewDist;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vReflectUv = uTextureMatrix * vec4(position, 1.0);

    vec4 mvPosition = viewMatrix * worldPos;
    vViewDist = max(-mvPosition.z, 0.001);

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FLOOR_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tReflection;
  uniform float uFloorRadius;
  uniform float uFogDensity;
  uniform float uHueShift;
  uniform float uTime;
  uniform float uMorph;
  uniform float uMorphPulse;
  uniform float uImpactPulse;
  uniform float uImpactProgress;
  uniform float uAudioPulse;

  varying vec4 vReflectUv;
  varying vec3 vWorldPos;
  varying float vViewDist;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  float hash21(vec2 p) {
    p += vec2(0.371, 0.719);
    p = fract(p * vec2(234.347, 435.349));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float ditherNoise(vec2 coord) {
    vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
    float n1 = fract(magic.z * fract(dot(coord, magic.xy)));
    float n2 = fract(magic.z * fract(dot(coord + vec2(19.0, 37.0), magic.xy)));
    return (n1 - n2) * (1.0 / 255.0);
  }

  vec3 sampleSafeReflection(vec2 uv) {
    if (uv.x < 0.002 || uv.x > 0.998 || uv.y < 0.002 || uv.y > 0.998) {
      return vec3(0.0);
    }
    return texture2D(tReflection, uv).rgb;
  }

  void main() {
    float distFromCenter = length(vWorldPos.xz);
    float rNorm = distFromCenter / uFloorRadius;
    if (rNorm >= 1.0) discard;

    // 1. Synchronized 5-Second Concentric Liquid-Obsidian Starlight Ripple
    float breathCycle = fract(uTime / 5.0);
    float rippleRadius = 0.5 + breathCycle * 11.8;
    float rippleDelta = distFromCenter - rippleRadius;
    float rippleEnv = exp(-rippleDelta * rippleDelta * 0.72) * (1.0 - breathCycle) * smoothstep(0.0, 0.14, breathCycle);
    float rippleWave = sin(rippleDelta * 3.8) * rippleEnv;

    // Subtle cosmic shockwave ripple during Tree <-> Galaxy morph transition
    float morphWaveRadius = 1.2 + (1.0 - uMorphPulse) * 12.0;
    float morphDelta = distFromCenter - morphWaveRadius;
    float morphRippleEnv = exp(-morphDelta * morphDelta * 0.45) * uMorphPulse;

    // Transient meteor water-strike diamond splash ring (decays completely to 0 after 1.45s)
    float impactRadius = 0.2 + uImpactProgress * 13.5;
    float impactDelta = distFromCenter - impactRadius;
    float impactRing = exp(-impactDelta * impactDelta * 1.1) * uImpactPulse;
    float impactCenterGlow = exp(-distFromCenter * distFromCenter * 0.45) * pow(max(0.0, uImpactPulse), 1.8);

    float totalRipple = rippleWave * 0.0028
                      + sin(morphDelta * 3.2) * morphRippleEnv * 0.0052
                      + sin(impactDelta * 4.5) * impactRing * 0.010;

    // Projective reflection UV with whisper-soft liquid ripple refraction
    vec2 radialDir2 = distFromCenter > 0.001 ? vWorldPos.xz / distFromCenter : vec2(0.0, 1.0);
    vec2 baseUv = vReflectUv.xy / max(vReflectUv.w, 0.0001) + radialDir2 * totalRipple;

    // 2. Contact-Hardened Dual-Layer Reflection: razor-sharp at bough base, silky sheen forward
    float glossSpread = mix(0.0014, 0.0125, smoothstep(0.35, 8.2, distFromCenter));
    float horizSpread = glossSpread * 0.25;

    vec3 sharpSample = sampleSafeReflection(baseUv);
    vec3 glossSample = sharpSample * 0.34;
    glossSample += sampleSafeReflection(baseUv + vec2(0.0,  glossSpread * 0.55)) * 0.16;
    glossSample += sampleSafeReflection(baseUv + vec2(0.0, -glossSpread * 0.55)) * 0.16;
    glossSample += sampleSafeReflection(baseUv + vec2(0.0,  glossSpread * 1.40)) * 0.095;
    glossSample += sampleSafeReflection(baseUv + vec2(0.0, -glossSpread * 1.40)) * 0.095;
    glossSample += sampleSafeReflection(baseUv + vec2( horizSpread, 0.0)) * 0.075;
    glossSample += sampleSafeReflection(baseUv + vec2(-horizSpread, 0.0)) * 0.075;

    vec3 refl = mix(sharpSample, glossSample, smoothstep(0.45, 4.6, distFromCenter) * 0.78 + 0.16);

    // View-dependent Fresnel response
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float NdotV = max(viewDir.y, 0.0);
    float fresnel = mix(0.25, 0.62, pow(1.0 - NdotV, 2.75));

    // Restrained dark obsidian attenuation + silky highlight roll-off (stays crisp, zero floor blow-out)
    vec3 restrainedRefl = refl * (0.72 * fresnel);
    restrainedRefl = restrainedRefl / (vec3(1.0) + restrainedRefl * 0.52);

    // 3. Seamless Radial Edge Fade-Out Mask
    float radialMask = pow(1.0 - smoothstep(0.14, 0.94, rNorm), 1.8);
    float reflTailMask = pow(1.0 - smoothstep(0.18, 0.88, rNorm), 1.42);

    // 4. Pure Serene Dark Liquid-Sapphire Mirror Base (clamped hue so water never turns brown/muddy)
    float floorHue = clamp(uHueShift, -0.52, 0.88) * 0.36;
    vec3 obsidianBase = applyHueShift(vec3(0.0014, 0.0044, 0.0145), floorHue);
    vec3 underGlowTint = applyHueShift(vec3(0.036, 0.088, 0.165), floorHue);
    float treeFloorVis = 1.0 - smoothstep(0.08, 0.82, uMorph);
    float underPool = exp(-distFromCenter * distFromCenter * 0.11) * (0.34 + 0.22 * fresnel + uAudioPulse * 0.14);
    vec3 impactCol = vec3(0.82, 0.92, 1.00);

    // Whisper-subtle organic water ripple crest on 5s breath & morph
    vec3 rippleTint = applyHueShift(vec3(0.18, 0.44, 0.72), floorHue);
    float rippleCrest = (pow(max(0.0, cos(rippleDelta * 2.2)), 4.0) * rippleEnv * 0.035
                      + pow(max(0.0, cos(morphDelta * 1.9)), 4.0) * morphRippleEnv * 0.085)
                      * (0.4 + 0.6 * fresnel);

    // 5. Microscopic Black-Quartz Frost Sparkle Grain right beneath the tree skirt
    vec2 frostGrid = vWorldPos.xz * 7.5;
    vec2 fCell = floor(frostGrid);
    vec2 fUv = fract(frostGrid) - 0.5;
    float fRnd = hash21(fCell);
    float frostSparkle = 0.0;
    if (fRnd > 0.91 && distFromCenter < 6.4) {
      vec2 fOff = vec2(hash21(fCell + 3.1), hash21(fCell + 11.7)) - 0.5;
      float fd = length(fUv - fOff * 0.6);
      float glintPhase = sin(uTime * (0.9 + fRnd * 1.8) + fRnd * 40.0 + dot(viewDir.xz, fOff) * 14.0);
      float spark = smoothstep(0.11, 0.0, fd) * pow(max(0.0, glintPhase), 6.0);
      float skirtPool = exp(-distFromCenter * distFromCenter * 0.095);
      frostSparkle = spark * skirtPool * 0.16;
    }
    vec3 frostCol = applyHueShift(mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.76), fract(fRnd * 19.0)), floorHue);

    // Subtle drifting winter lake surface mist around tree base (borderless C-infinity silk, zero rings or grid seams)
    vec2 mp = vWorldPos.xz * 0.85;
    float m1 = 0.5 + 0.5 * sin(dot(mp, vec2(1.25, -0.95)) + uTime * 0.14);
    float m2 = 0.5 + 0.5 * cos(dot(mp, vec2(-1.65, 1.40)) - uTime * 0.11 + m1 * 0.8);
    float mistNoise = m1 * 0.60 + m2 * 0.40;
    float mistPool = exp(-distFromCenter * distFromCenter * 0.085) * mistNoise * 0.014;
    vec3 mistCol = applyHueShift(vec3(0.45, 0.68, 0.96), floorHue);

    vec3 surfaceColor = obsidianBase
                      + underGlowTint * underPool * treeFloorVis
                      + mistCol * mistPool * treeFloorVis
                      + rippleTint * rippleCrest * treeFloorVis
                      + impactCol * (impactRing * 0.44 + impactCenterGlow * 0.58) * treeFloorVis
                      + frostCol * frostSparkle * treeFloorVis
                      + restrainedRefl * reflTailMask;

    // Exact FogExp2 matching dark midnight studio atmosphere
    float fogFactor = clamp(exp(-pow(uFogDensity * vViewDist, 2.0)), 0.0, 1.0);
    // Floor dissolves completely invisible in Galaxy mode for boundless 360-degree cosmos immersion
    float galaxyFloorFade = 1.0 - smoothstep(0.18, 0.94, uMorph);

    vec3 finalRgb = surfaceColor * radialMask * fogFactor * galaxyFloorFade + ditherNoise(gl_FragCoord.xy) * radialMask * galaxyFloorFade;
    float finalAlpha = radialMask * fogFactor * galaxyFloorFade;

    gl_FragColor = vec4(max(finalRgb, vec3(0.0)), finalAlpha);
  }
`;

export interface ReflectiveFloorHandle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number, morphProgress: number, morphPulse: number, dt?: number) => void;
  updateReflection: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    beforeRender: () => void,
    afterRender: () => void,
  ) => void;
  setHueShift: (radians: number) => void;
  triggerImpactSplash: () => void;
  setAudioPulse: (pulse: number) => void;
  dispose: () => void;
}

/**
 * Circular dark liquid-obsidian specular mirror floor using a 512x512 planar reflection
 * buffer, dual crisp/glossy shading, 5-second breath ripples, frost micro-glints, and
 * radial fade seamlessly dissolving into obsidian black.
 */
export function createReflectiveFloor(): ReflectiveFloorHandle {
  const renderTarget = new THREE.WebGLRenderTarget(REFLECTION_RESOLUTION, REFLECTION_RESOLUTION, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  renderTarget.texture.generateMipmaps = false;

  const textureMatrix = new THREE.Matrix4();
  const virtualCamera = new THREE.PerspectiveCamera();

  const lookDir = new THREE.Vector3();
  const target = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const prevClearColor = new THREE.Color();

  const geometry = new THREE.CircleGeometry(FLOOR_RADIUS, 96);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.ShaderMaterial({
    vertexShader: FLOOR_VERTEX_SHADER,
    fragmentShader: FLOOR_FRAGMENT_SHADER,
    uniforms: {
      tReflection: { value: renderTarget.texture },
      uTextureMatrix: { value: textureMatrix },
      uFloorRadius: { value: FLOOR_RADIUS },
      uFogDensity: { value: ATMOSPHERE_FOG_DENSITY },
      uHueShift: { value: 0.0 },
      uTime: { value: 0.0 },
      uMorph: { value: 0.0 },
      uMorphPulse: { value: 0.0 },
      uImpactPulse: { value: 0.0 },
      uImpactProgress: { value: 1.0 },
      uAudioPulse: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'DarkReflectiveFloor';
  mesh.position.y = 0.0;
  mesh.renderOrder = -10;

  let currentMorph = 0;
  let impactElapsed = 99;
  const IMPACT_DURATION = 2.1;

  const updateReflection = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    beforeRender: () => void,
    afterRender: () => void,
  ): void => {
    // Skip entire 512x512 reflection render pass when camera is below floor or fully in Galaxy mode
    if (camera.position.y <= 0.02 || currentMorph >= 0.95) return;

    camera.updateMatrixWorld();

    virtualCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);

    lookDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
    target.copy(camera.position).add(lookDir);
    target.y = -target.y;

    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    virtualCamera.up.set(-camUp.x, camUp.y, -camUp.z).normalize();
    virtualCamera.lookAt(target);

    virtualCamera.fov = camera.fov;
    virtualCamera.aspect = camera.aspect;
    virtualCamera.near = camera.near;
    virtualCamera.far = camera.far;
    virtualCamera.updateProjectionMatrix();
    virtualCamera.updateMatrixWorld();

    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    textureMatrix.multiply(virtualCamera.projectionMatrix);
    textureMatrix.multiply(virtualCamera.matrixWorldInverse);
    textureMatrix.multiply(mesh.matrixWorld);

    const prevRenderTarget = renderer.getRenderTarget();
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(prevClearColor);
    const prevXrEnabled = renderer.xr.enabled;
    const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;

    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;

    mesh.visible = false;
    beforeRender();

    renderer.setRenderTarget(renderTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(scene, virtualCamera);

    afterRender();
    mesh.visible = true;

    renderer.setRenderTarget(prevRenderTarget);
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.xr.enabled = prevXrEnabled;
    renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
  };

  return {
    mesh,
    update(elapsedTime: number, morphProgress: number, morphPulse: number, dt = 0.016) {
      currentMorph = morphProgress;
      material.uniforms.uTime.value = elapsedTime;
      material.uniforms.uMorph.value = morphProgress;
      material.uniforms.uMorphPulse.value = morphPulse;

      if (impactElapsed < IMPACT_DURATION) {
        impactElapsed = Math.min(IMPACT_DURATION, impactElapsed + Math.max(0, dt));
        const p = impactElapsed / IMPACT_DURATION;
        material.uniforms.uImpactProgress.value = p;
        material.uniforms.uImpactPulse.value = Math.pow(1.0 - p, 1.8);
      } else {
        material.uniforms.uImpactProgress.value = 1.0;
        material.uniforms.uImpactPulse.value = 0.0;
      }

      mesh.visible = currentMorph < 0.96;
    },
    updateReflection,
    setHueShift(radians: number) {
      material.uniforms.uHueShift.value = radians;
    },
    triggerImpactSplash() {
      impactElapsed = 0;
      material.uniforms.uImpactProgress.value = 0.0;
      material.uniforms.uImpactPulse.value = 1.0;
    },
    setAudioPulse(pulse: number) {
      material.uniforms.uAudioPulse.value = pulse;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      renderTarget.dispose();
    },
  };
}
