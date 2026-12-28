export const SPIRAL_RIBBON_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uHueShift;
  uniform float uPrevHueShift;
  uniform float uHueWaveFront;
  uniform float uIsReflection;
  uniform float uFogDensity;
  uniform float uFocusDistance;
  uniform float uFocusRange;
  uniform float uBokehStrength;

  uniform float uIntro;
  uniform float uMorph;
  uniform float uAudioPulse;
  uniform vec3 uMousePos;
  uniform vec3 uMouseVel;
  uniform float uMouseStrength;

  attribute vec4 aRibbon; // x: s0, y: ribbonId (0..2), z: crossU, w: crossV
  attribute vec4 aFlow;   // x: flowSpeed, y: baseSize, z: crestWeight, w: seed

  varying vec3 vColor;
  varying float vFogFactor;
  varying float vBokeh;
  varying float vCrest;

  const float PI = 3.14159265359;
  const float TWO_PI = 6.28318530718;
  const float TREE_BASE_Y = 0.24;
  const float TREE_HEIGHT = 8.75;
  const float TREE_MAX_RADIUS = 3.05;
  const float GALAXY_CENTER_Y = 4.35;

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  float envelopeRadius(float t) {
    float ct = clamp(t, 0.0, 1.0);
    float powerDecay = pow(1.0 - ct, 1.18);
    float tierWave = 1.0 + 0.075 * sin(ct * PI * 11.5 - 0.55) * (1.0 - 0.55 * ct);
    float baseSweep = 0.88 + 0.12 * smoothstep(0.0, 0.08, ct);
    return TREE_MAX_RADIUS * powerDecay * tierWave * baseSweep;
  }

  void main() {
    float s0 = aRibbon.x;
    float ribbonId = aRibbon.y;
    float crossU = aRibbon.z;
    float crossV = aRibbon.w;

    float flowSpeed = aFlow.x;
    float baseSize = aFlow.y;
    float crestWeight = aFlow.z;
    float seed = aFlow.w;

    float t = fract(s0 + uTime * flowSpeed);
    float endFade = smoothstep(0.0, 0.085, t) * smoothstep(1.0, 0.88, t);
    float introReveal = smoothstep(0.28, 0.96, uIntro) * smoothstep(t - 0.14, t + 0.12, uIntro * 1.18 - 0.12);

    float isFiligree = step(1.5, ribbonId);
    float turns = mix(2.75, 3.35, isFiligree);
    float ribbonPhase = ribbonId * (TWO_PI / 3.0);

    // 1. Razor-Graceful Haute-Couture Silk Filament Trajectory
    float envR = envelopeRadius(t);
    float radialBreath = 1.0 + 0.072 * sin(t * 7.2 + ribbonId * 2.1 - uTime * 0.35);
    float radialClearance = mix(0.15, 0.06, isFiligree) * (1.0 - 0.72 * t);
    float baseR = envR * (mix(0.99, 0.91, isFiligree) * radialBreath) + radialClearance;

    float silkFlutter = sin(t * 19.0 - uTime * 1.1 + ribbonId * 2.4);
    float flutterAmp = (0.038 + 0.030 * (1.0 - t)) * mix(1.0, 0.65, isFiligree);

    float theta = t * TWO_PI * turns + ribbonPhase + silkFlutter * 0.06;

    // Razor-fine scalloped catenary pearl-chain & filigree silk cross-section
    float bandWidth = mix(0.095, 0.048, isFiligree) * (1.0 - 0.60 * t);
    float radialThick = mix(0.036, 0.020, isFiligree) * (1.0 - 0.55 * t);

    // Delicate scalloped catenary swag drape between bough anchor points
    float swagPhase = t * 24.0 + ribbonId * 2.1;
    float catenarySwag = -0.15 * (1.0 - 0.65 * t) * pow(abs(sin(swagPhase)), 1.35) * (1.0 - 0.5 * isFiligree);

    float edgeLag = abs(crossU) * 0.036;
    float finalTheta = theta - edgeLag;

    float r = max(0.06, baseR + crossV * radialThick + silkFlutter * flutterAmp * 0.45);
    float y = TREE_BASE_Y + t * TREE_HEIGHT + catenarySwag + crossU * bandWidth + cos(t * 16.0 - uTime * 0.95 + ribbonId) * flutterAmp * 0.7;
    vec3 treeSilkPos = vec3(cos(finalTheta) * r, y, sin(finalTheta) * r);

    // 2. Cosmic Galaxy Aurora Ribbon Coordinate
    float mDelay = seed * 0.18;
    float mRaw = clamp((uMorph - mDelay) / 0.82, 0.0, 1.0);
    float mEase = mRaw * mRaw * (3.0 - 2.0 * mRaw);
    float mSwirl = sin(mEase * PI);

    vec3 worldPos = treeSilkPos;
    if (mEase > 0.001) {
      float galaxyR = 4.6 + (1.0 - t) * 16.5 + crossV * 0.75 + sin(t * 10.0 + ribbonId * 2.0) * 1.1;
      float galaxyTheta = t * TWO_PI * 1.65 + ribbonPhase + uTime * 0.065 - edgeLag * 1.8;
      float lx = cos(galaxyTheta) * galaxyR;
      float lz = sin(galaxyTheta) * galaxyR;
      float ly = crossU * (1.1 + 0.65 * (1.0 - t)) + sin(t * 12.0 - uTime * 0.7 + ribbonId) * 0.55;

      float cosTX = 0.90475;
      float sinTX = 0.42594;
      float cosTZ = 0.97590;
      float sinTZ = -0.21823;
      float y1 = ly * cosTX - lz * sinTX;
      float z1 = ly * sinTX + lz * cosTX;
      vec3 galaxySilkPos = vec3(
        lx * cosTZ - y1 * sinTZ,
        max(0.35, lx * sinTZ + y1 * cosTZ + GALAXY_CENTER_Y),
        z1
      );

      worldPos = mix(treeSilkPos, galaxySilkPos, mEase);
      if (mSwirl > 0.001) {
        float sa = mSwirl * 1.65;
        float cs = cos(sa);
        float sn = sin(sa);
        worldPos.xz = mat2(cs, -sn, sn, cs) * worldPos.xz;
      }
    }

    // 3. Restrained Cursor Spatial Ripple Perturbation
    float cursorShimmer = 0.0;
    if (uMouseStrength > 0.001 && uIsReflection < 0.5) {
      vec3 toP = worldPos - uMousePos;
      float d = length(toP);
      float cursorRadius = mix(3.15, 5.0, mEase);
      float sigmaSq = mix(2.55, 6.0, mEase);
      float influence = exp(-(d * d) / sigmaSq) * smoothstep(cursorRadius, 0.35, d) * uMouseStrength;

      if (influence > 0.001) {
        vec3 repulseDir = toP / max(d, 0.08);
        vec3 swirlDir = normalize(cross(vec3(0.0, 1.0, 0.0), repulseDir) + vec3(0.0001, 0.0, 0.0));
        float ripple = 0.80 + 0.20 * sin(d * 4.4 - uTime * 3.8);
        worldPos += (repulseDir * 0.38 * ripple + swirlDir * 0.28 + uMouseVel * 0.16) * influence;
        cursorShimmer = influence;
      }
    }

    // 4. Flowing Liquid-Silk Wave Packets with Silky Asymmetric Wake Decay
    float wavePhase = fract(t * 2.15 - uTime * 0.15 + ribbonId * 0.37);
    float leadingHead = smoothstep(1.0, 0.86, wavePhase);
    float trailingWake = pow(clamp(wavePhase / 0.86, 0.0, 1.0), 3.3);
    float trailEnvelope = leadingHead * trailingWake;

    // Tighter luminous pearl-necklace spine with delicate micro-bead cadence
    float spineFocus = exp(-crossU * crossU * 9.5);
    float beadCadence = 0.72 + 0.28 * pow(0.5 + 0.5 * sin(t * 150.0 + ribbonId * 4.0), 3.0);

    float breathCycle = fract(uTime / 5.0);
    float pulseCenter = breathCycle * 1.48 - 0.24;
    float distToBreath = t - pulseCenter;
    float breathPulse = exp(-pow(distToBreath / (distToBreath < 0.0 ? 0.24 : 0.14), 2.0)) * (1.0 - mEase * 0.65);

    // Frosted Glacial Ice-Blue & Liquid Champagne-Gold Couture Silk Garlands
    vec3 silkWarmGold   = vec3(1.00, 0.86, 0.58);
    vec3 silkIceBlue    = vec3(0.42, 0.78, 1.00);
    vec3 silkFrostWhite = vec3(0.86, 0.95, 1.00);

    // Couture palette ascending shockwave crest (synchronized with ParticleTree)
    float waveCoord = mix(t, clamp(length(worldPos.xz) / 22.0, 0.0, 1.0), mEase);
    float waveBlend = smoothstep(uHueWaveFront + 0.11, uHueWaveFront - 0.11, waveCoord);
    float activeHue = mix(uPrevHueShift, uHueShift, waveBlend);
    float waveCrest = exp(-pow((waveCoord - uHueWaveFront) / 0.075, 2.0))
                    * step(-0.15, uHueWaveFront) * step(uHueWaveFront, 1.25);

    vec3 fringeCol = applyHueShift(mix(silkIceBlue, silkFrostWhite, 0.35 + 0.45 * seed), activeHue);
    vec3 silkAccent = mix(silkWarmGold, vec3(0.98, 0.89, 1.00), smoothstep(0.18, 0.92, activeHue) * 0.54);
    vec3 col = mix(fringeCol, silkAccent, clamp(trailEnvelope * 0.75 + spineFocus * 0.25 + cursorShimmer * 0.25, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.96, 0.90), waveCrest * 0.45);

    // Calibrated restrained HDR so silk ribbons shimmer like liquid gold/lavender without blowing out white
    float shimmer = 0.84 + 0.16 * sin(uTime * (1.8 + seed * 1.4) + seed * TWO_PI);
    float crestPower = trailEnvelope * spineFocus * crestWeight;
    float bodyEnergy = (0.032 + 0.056 * spineFocus) * (0.42 + 0.58 * trailingWake);
    float crestEnergy = 0.44 * pow(crestPower, 1.25);
    float spireBalance = 1.0 - 0.32 * smoothstep(0.70, 0.98, t);

    // Soften cosmic aurora ribbons in Galaxy mode so the central 5-point star leads the visual hierarchy
    float galaxyRibbonScale = mix(1.0, 0.62, mEase);
    float intensity = (bodyEnergy + crestEnergy) * beadCadence * (1.0 + 0.24 * breathPulse + cursorShimmer * 0.28 + waveCrest * 0.50 + uAudioPulse * 0.38)
                    * shimmer * endFade * spireBalance * introReveal * galaxyRibbonScale;

    vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
    float viewDist = max(-mvPosition.z, 0.3);

    float nearLensFade = mix(1.0, smoothstep(1.8, 5.2, viewDist), mEase);

    float activeFocusRange = uFocusRange * mix(1.0, 1.35, mEase);
    float depthDelta = viewDist - uFocusDistance;
    float foreBias = depthDelta < 0.0 ? 1.34 : 1.0;
    float coc = smoothstep(activeFocusRange * 0.36, activeFocusRange * 2.50, abs(depthDelta) * foreBias);
    coc = mix(coc, coc * 0.25, uIsReflection);

    float bokehExpand = 1.0 + coc * uBokehStrength * 1.42;
    float bokehEnergyAtten = 1.0 / (1.0 + coc * coc * 3.5);
    float reflectionGain = mix(1.0, 0.98, uIsReflection);

    vColor = col * intensity * bokehEnergyAtten * reflectionGain * nearLensFade;
    float effectiveFog = uFogDensity * mix(1.0, 0.46, mEase);
    vFogFactor = clamp(exp(-pow(effectiveFog * viewDist, 2.0)), 0.0, 1.0);
    vBokeh = coc;
    vCrest = crestPower;

    float sizeBoost = (1.0 + 0.44 * crestPower) * mix(1.0, 1.18, mEase);
    float pointSize = baseSize * sizeBoost * bokehExpand * uPixelRatio * (120.0 / viewDist);
    float maxPx = mix(6.4, 14.5, max(crestPower, coc * 0.72)) * uPixelRatio;
    float minPx = 1.05 * uPixelRatio;

    if (uIsReflection > 0.5) {
      pointSize *= 0.68;
      maxPx *= 0.58;
      minPx = 1.0;
    }

    gl_PointSize = clamp(pointSize, minPx, maxPx);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const SPIRAL_RIBBON_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vFogFactor;
  varying float vBokeh;
  varying float vCrest;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float distSq = dot(uv, uv);

    if (distSq > 0.25) discard;

    float edgeFade = smoothstep(0.25, 0.05, distSq);

    float sharpCore = exp(-distSq * 52.0);
    float sharpHalo = exp(-distSq * 14.0) * 0.18;
    float sharpProfile = (sharpCore + sharpHalo) * edgeFade;

    // Silky Gaussian soft-focus blur when defocused (zero hard disc rings)
    float bokehProfile = exp(-distSq * 11.5) * 0.56 * edgeFade;

    float profile = mix(sharpProfile, bokehProfile, smoothstep(0.05, 0.92, vBokeh));

    float focusClarity = 1.0 - smoothstep(0.1, 0.52, vBokeh);
    if (vCrest > 0.52 && focusClarity > 0.05) {
      float sheen = exp(-abs(uv.y) * 32.0) * exp(-abs(uv.x) * 7.5) * (vCrest - 0.52) * 0.55 * edgeFade * focusClarity;
      profile += sheen;
    }

    gl_FragColor = vec4(vColor * profile * vFogFactor, 1.0);
  }
`;
