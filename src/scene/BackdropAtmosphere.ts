import * as THREE from 'three';

export const ATMOSPHERE_FOG_COLOR = new THREE.Color(0x040b1a);
export const ATMOSPHERE_FOG_DENSITY = 0.019;

const BACKDROP_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDirection;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDirection = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const BACKDROP_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHueShift;
  uniform float uMorph;

  varying vec3 vWorldDirection;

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
    p = fract(p * vec2(123.347, 456.213));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // 100% C-infinity continuous 3D spherical silk wave field (zero floor/fract cells, zero azimuth seams)
  float silkWaveField(vec3 d, float t) {
    float w1 = sin(dot(d, vec3(2.15, 3.40, -1.85)) + t * 0.11);
    float w2 = cos(dot(d, vec3(-2.90, 2.65, 2.35)) - t * 0.08 + w1 * 0.85);
    float w3 = sin(dot(d, vec3(1.45, -4.10, 3.10)) + t * 0.06 + w2 * 0.65);
    return (w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.5 + 0.5;
  }

  float ditherNoise(vec2 coord) {
    vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
    float n1 = fract(magic.z * fract(dot(coord, magic.xy)));
    float n2 = fract(magic.z * fract(dot(coord + vec2(17.0, 31.0), magic.xy)));
    return (n1 - n2) * (1.0 / 255.0);
  }

  // Soft distant alpine ridge silhouette
  float ridgeHeight(float az, float freq1, float freq2, float phase) {
    float h = sin(az * freq1 + phase) * 0.48
            + sin(az * freq2 - phase * 1.3) * 0.28
            + sin(az * (freq2 * 2.0) + phase * 0.7) * 0.14
            + cos(az * (freq1 * 3.0) - phase) * 0.10;
    return 0.5 + 0.5 * h;
  }

  void main() {
    vec3 dir = normalize(vWorldDirection);
    float y = dir.y;
    float azimuth = atan(dir.z, dir.x);

    // Keep night sky strictly within pure cool midnight-sapphire / twilight-indigo (never brown/yellow)
    float skyHue = clamp(uHueShift, -0.52, 0.88) * 0.34;
    float starHue = clamp(uHueShift, -0.65, 1.05) * 0.45;

    // 1. Deep Winter Midnight Sapphire Sky Gradient (darkening slightly in Galaxy mode)
    vec3 pureObsidian  = vec3(0.0005, 0.0014, 0.0052);
    vec3 deepSapphire  = applyHueShift(vec3(0.0038, 0.0115, 0.0355), skyHue);
    vec3 twilightFrost = applyHueShift(vec3(0.0095, 0.0255, 0.0660), skyHue);

    float horizonBand = exp(-pow((y - 0.045) * 3.5, 2.0));
    float upperFalloff = smoothstep(0.75, -0.04, y);

    vec3 col = mix(pureObsidian, deepSapphire, upperFalloff * 0.85);
    col = mix(col, twilightFrost, horizonBand * (0.85 - 0.35 * uMorph));

    // 2. Whisper-Soft Polar Silk Aurora Veils & Distant Starfield
    if (y > -0.05) {
      float curtain1 = silkWaveField(dir, uTime);
      float wave1 = sin(dot(dir, vec3(2.6, 1.2, -2.1)) + curtain1 * 3.0 - uTime * 0.05) * 0.5 + 0.5;
      float band1 = exp(-pow((y - (0.24 + 0.11 * curtain1)) * 4.8, 2.0)) * pow(wave1, 1.8);

      float curtain2 = silkWaveField(dir.zyx * vec3(-1.0, 1.0, 1.0) + vec3(0.35), uTime * 0.85 + 11.3);
      float wave2 = sin(dot(dir, vec3(-3.1, 1.5, 2.4)) - curtain2 * 2.5 + uTime * 0.04) * 0.5 + 0.5;
      float band2 = exp(-pow((y - (0.35 + 0.12 * curtain2)) * 4.4, 2.0)) * pow(wave2, 2.1);

      float auroraMask = smoothstep(-0.02, 0.15, y) * smoothstep(0.78, 0.25, y);

      vec3 glacierSilk = applyHueShift(vec3(0.0065, 0.0210, 0.0385), skyHue);
      vec3 sapphireVeil = applyHueShift(vec3(0.0105, 0.0135, 0.0365), skyHue);

      float morphAtmosphere = 1.0 + 0.55 * uMorph;
      col += (glacierSilk * band1 + sapphireVeil * band2 * 0.85) * auroraMask * morphAtmosphere;

      // Whisper-subtle diagonal nocturnal moonbeams drifting softly behind the alpine horizon
      float beam1 = 0.5 + 0.5 * sin(dot(dir, vec3(2.4, 3.8, -1.9)) - uTime * 0.016);
      float beam2 = 0.5 + 0.5 * sin(dot(dir, vec3(-1.3, 1.9, 1.6)) - uTime * 0.011 + 1.2);
      float beamWave = pow(beam1, 4.0) * pow(beam2, 2.0);
      float beamMask = smoothstep(0.02, 0.22, y) * smoothstep(0.72, 0.16, y) * (1.0 - 0.6 * uMorph);
      vec3 moonbeamCol = applyHueShift(vec3(0.0045, 0.0135, 0.0290), skyHue);
      col += moonbeamCol * beamWave * beamMask;

      // Delicate distant pin-starfield
      const float INV_TAU = 0.15915494309;
      vec2 starGrid = vec2((azimuth * INV_TAU + 0.5) * 188.0, y * 60.0);
      vec2 cell = floor(starGrid);
      vec2 cellUv = fract(starGrid) - 0.5;
      float rnd = hash21(cell);
      if (rnd > 0.942) {
        vec2 starOffset = vec2(hash21(cell + 7.1), hash21(cell + 19.3)) - 0.5;
        float d = length(cellUv - starOffset * 0.65);
        float starDot = smoothstep(0.085, 0.0, d);
        float twinkle = 0.55 + 0.45 * sin(uTime * (0.7 + rnd * 1.6) + rnd * 62.8);
        float skyFade = smoothstep(0.06, 0.26, y);
        vec3 starTint = applyHueShift(mix(vec3(0.65, 0.82, 1.0), vec3(1.0, 0.90, 0.76), fract(rnd * 17.3)), starHue);
        col += starTint * starDot * twinkle * skyFade * (0.065 + 0.085 * uMorph);
      }
    }

    // 3. Soft Misty Distant Alpine Mountain Silhouette along the horizon (dissolves cleanly in Galaxy mode)
    float mountainVis = 1.0 - smoothstep(0.15, 0.85, uMorph);
    if (mountainVis > 0.001 && y < 0.14 && y > -0.18) {
      float farRidge = 0.012 + 0.072 * ridgeHeight(azimuth, 3.0, 7.0, 0.9);
      float nearRidge = -0.006 + 0.048 * ridgeHeight(azimuth, 4.0, 9.0, 2.7);

      float farMask = smoothstep(farRidge + 0.016, farRidge - 0.006, y);
      float nearMask = smoothstep(nearRidge + 0.012, nearRidge - 0.005, y);

      vec3 farMountainCol  = applyHueShift(vec3(0.0042, 0.0128, 0.0345), skyHue);
      vec3 nearMountainCol = applyHueShift(vec3(0.0022, 0.0072, 0.0215), skyHue);

      // Soft snow-mist atmospheric veil hugging the mountain base
      float baseMist = exp(-pow((y - 0.005) * 18.0, 2.0)) * 0.35;
      col = mix(col, farMountainCol + twilightFrost * baseMist, farMask * 0.78 * mountainVis);
      col = mix(col, nearMountainCol + twilightFrost * baseMist * 0.55, nearMask * 0.88 * mountainVis);
    }

    // Below horizon, transition smoothly into deep winter night navy matching the reflective floor
    float belowMask = smoothstep(0.01, -0.22, y);
    vec3 floorHorizonNavy = applyHueShift(vec3(0.0016, 0.0052, 0.0165), skyHue);
    col = mix(col, mix(floorHorizonNavy, pureObsidian, uMorph), belowMask * 0.92);

    col += ditherNoise(gl_FragCoord.xy);
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

export interface BackdropAtmosphereHandle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number) => void;
  setHueShift: (radians: number) => void;
  setMorphProgress: (progress: number) => void;
  dispose: () => void;
}

/**
 * Winter midnight sapphire dome with subtle polar silk aurora, distant pin-stars,
 * and misty alpine mountain silhouettes along the far horizon.
 */
export function createBackdropAtmosphere(): BackdropAtmosphereHandle {
  const geometry = new THREE.SphereGeometry(72, 40, 28);
  const material = new THREE.ShaderMaterial({
    vertexShader: BACKDROP_VERTEX_SHADER,
    fragmentShader: BACKDROP_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uHueShift: { value: 0.0 },
      uMorph: { value: 0.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });

  const dome = new THREE.Mesh(geometry, material);
  dome.name = 'WinterSapphireBackdropDome';
  dome.renderOrder = -100;
  dome.frustumCulled = false;

  return {
    mesh: dome,
    update(elapsedTime: number) {
      material.uniforms.uTime.value = elapsedTime;
    },
    setHueShift(radians: number) {
      material.uniforms.uHueShift.value = radians;
    },
    setMorphProgress(progress: number) {
      material.uniforms.uMorph.value = progress;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
