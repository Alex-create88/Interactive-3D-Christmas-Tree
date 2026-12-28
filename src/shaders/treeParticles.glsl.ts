export const TREE_PARTICLE_VERTEX_SHADER = /* glsl */ `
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
  uniform float uTextMorph;
  uniform float uConstellationYaw;
  uniform float uAudioPulse;
  uniform vec3 uMousePos;
  uniform vec3 uMouseVel;
  uniform float uMouseStrength;

  attribute vec3 aGalaxyPos;
  attribute vec4 aConstellation; // xyz: local text/heart target, w: role (1.0 text, 0.5 heart, 0.0 milky way)
  attribute float aSize;
  attribute vec3 aColorMix; // x: radialNorm (0 core -> 1 outer), y: heightNorm (0 base -> 1 apex), z: sparkleFactor (0..1)
  attribute vec4 aRandom;   // x: phase (0..2PI), y: driftAmp, z: colorVar (0..1), w: intensity

  varying vec3 vColor;
  varying float vSparkle;
  varying float vFogFactor;
  varying float vRotation;
  varying float vBokeh;

  const float PI = 3.14159265359;

  // --- Analytic-Gradient 3D Simplex Noise (Gustavson / Ashima) ---
  vec4 mod289(vec4 x) {
    return x - floor(x * (1.0 / 289.0)) * 289.0;
  }

  vec3 mod289(vec3 x) {
    return x - floor(x * (1.0 / 289.0)) * 289.0;
  }

  vec4 permute(vec4 x) {
    return mod289(((x * 34.0) + 10.0) * x);
  }

  vec4 taylorInvSqrt(vec4 r) {
    return 1.79284291400159 - 0.85373472095314 * r;
  }

  vec3 snoiseGrad(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);

    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);

    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;

    i = mod289(i);
    vec4 p = permute(
      permute(
        permute(i.z + vec4(0.0, i1.z, i2.z, 1.0))
        + i.y + vec4(0.0, i1.y, i2.y, 1.0)
      )
      + i.x + vec4(0.0, i1.x, i2.x, 1.0)
    );

    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);

    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);

    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);

    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;

    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    vec4 m2 = m * m;
    vec4 m3 = m2 * m;
    vec4 m4 = m2 * m2;

    vec4 px = vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3));
    vec4 temp = -8.0 * m3 * px;

    vec3 grad = temp.x * x0 + m4.x * p0
              + temp.y * x1 + m4.y * p1
              + temp.z * x2 + m4.z * p2
              + temp.w * x3 + m4.w * p3;

    return grad * 14.0;
  }

  vec3 curlDrift(vec3 p) {
    vec3 g1 = snoiseGrad(p);
    vec3 g2 = snoiseGrad(p + vec3(31.416, -47.853, 12.793));
    return cross(g1, g2);
  }

  vec3 applyHueShift(vec3 col, float angle) {
    if (abs(angle) < 0.0001) return col;
    const vec3 axis = vec3(0.57735027);
    float c = cos(angle);
    float s = sin(angle);
    vec3 rotated = col * c + cross(axis, col) * s + axis * dot(axis, col) * (1.0 - c);
    return max(rotated, vec3(0.0));
  }

  void main() {
    float radNorm = aColorMix.x;
    float heightNorm = aColorMix.y;
    float sparkle = aColorMix.z;

    float phase = aRandom.x;
    float driftAmp = aRandom.y;
    float colorVar = aRandom.z;
    float baseIntensity = aRandom.w;

    // 1. Opening Narrative Spiral Assembly (floor stardust vortex -> sacred tree)
    float introStart = heightNorm * 0.28 + colorVar * 0.14;
    float introRaw = clamp((uIntro - introStart) / 0.58, 0.0, 1.0);
    float invI = 1.0 - introRaw;
    float introEase = 1.0 - invI * invI * invI * invI;

    vec3 treePos = position;
    if (introEase < 0.9999) {
      float baseAngle = atan(position.z, position.x);
      float baseRad = length(position.xz);
      float spiralTwist = (1.0 - introEase) * (3.6 + heightNorm * 2.9);
      float floorRad = mix(baseRad * (1.35 + 0.65 * heightNorm) + 0.55 * (1.0 - radNorm * 0.3), baseRad, introEase);
      float floorY = 0.14 + 0.42 * (1.0 - radNorm) + 0.18 * sin(baseAngle * 3.0 + phase);
      treePos = vec3(
        cos(baseAngle + spiralTwist) * floorRad,
        mix(floorY, position.y, introEase),
        sin(baseAngle + spiralTwist) * floorRad
      );
    }
    float introFade = smoothstep(0.0, 0.16, uIntro) * (0.38 + 0.62 * introEase);

    // 2. Climax Morph: Sacred Tree <-> Surrounding 3D Star Galaxy
    float mDelay = colorVar * 0.22;
    float mRaw = clamp((uMorph - mDelay) / 0.78, 0.0, 1.0);
    float mEase = mRaw * mRaw * (3.0 - 2.0 * mRaw);
    float mSwirl = sin(mEase * PI);

    vec3 galaxyPos = aGalaxyPos;
    if (mEase > 0.001) {
      float gAngle = uTime * 0.016 * mEase;
      float gc = cos(gAngle);
      float gs = sin(gAngle);
      galaxyPos.xz = mat2(gc, -gs, gs, gc) * galaxyPos.xz;
    }

    vec3 morphedPos = mix(treePos, galaxyPos, mEase);

    if (mSwirl > 0.001) {
      float swirlAngle = mSwirl * (1.85 + 1.35 * radNorm + 0.42 * heightNorm);
      float cs = cos(swirlAngle);
      float sn = sin(swirlAngle);
      morphedPos.xz = mat2(cs, -sn, sn, cs) * morphedPos.xz;
      morphedPos.y += mSwirl * 0.75 * sin(phase + radNorm * 3.8);
    }

    // 2B. Viral Climax Morph: Milky Way <-> 3D Constellation Name & Diamond Heart (camera-yaw-locked, never mirrored)
    float cRole = aConstellation.w;
    float isText = step(0.75, cRole);
    float isHeart = step(0.25, cRole) * (1.0 - isText);
    float cEase = 0.0;
    float cSwirl = 0.0;
    if (uTextMorph > 0.001 && cRole > 0.1) {
      float cDelay = colorVar * 0.20;
      float cRaw = clamp((uTextMorph - cDelay) / 0.80, 0.0, 1.0);
      cEase = cRaw * cRaw * (3.0 - 2.0 * cRaw);
      cSwirl = sin(cEase * PI);
      float cy = cos(uConstellationYaw);
      float sy = sin(uConstellationYaw);
      vec3 cWorld = vec3(
        aConstellation.x * cy + aConstellation.z * sy,
        aConstellation.y,
        -aConstellation.x * sy + aConstellation.z * cy
      );
      morphedPos = mix(morphedPos, cWorld, cEase);
      if (cSwirl > 0.001) {
        float ca = cSwirl * 1.15;
        float cs2 = cos(ca);
        float sn2 = sin(ca);
        morphedPos.xz = mat2(cs2, -sn2, sn2, cs2) * morphedPos.xz;
      }
    }

    // 3. Ethereal 3D divergence-free curl drift on GPU
    vec3 noisePos = morphedPos * mix(0.35, 0.14, mEase) + vec3(uTime * 0.050, -uTime * 0.068, uTime * 0.040);
    vec3 flow = curlDrift(noisePos);

    // 4. 5-second ascending breathing light pulse sweeping gracefully from base to crown
    float breathCycle = fract(uTime / 5.0);
    float pulseCenter = breathCycle * 1.48 - 0.24;
    float distToWave = heightNorm - pulseCenter;
    float waveWidth = distToWave < 0.0 ? 0.24 : 0.14;
    float breathPulse = exp(-pow(distToWave / waveWidth, 2.0)) * (1.0 - mEase * 0.65);

    float breatheShift = (breathPulse * 0.024 + sin(uTime * 0.62 - heightNorm * 2.4 + phase * 0.2) * 0.014) * (1.0 - mEase);
    vec3 radialDir = normalize(vec3(morphedPos.x, 0.0, morphedPos.z) + vec3(0.0001, 0.0, 0.0));

    float activeDrift = (driftAmp * mix(1.0, 1.55, mEase) + mSwirl * 0.26)
                      * mix(1.0, 0.10, cEase * (isText + isHeart * 0.7));
    vec3 displaced = morphedPos + flow * activeDrift + radialDir * (breatheShift * (0.3 + radNorm * 0.85));
    displaced += radialDir * (uAudioPulse * 0.045 * (1.0 - cEase * isText));
    displaced.y += sin(uTime * 0.60 + phase) * (0.010 + driftAmp * 0.12) * mix(1.0, 0.18, cEase * isText);

    // Couture palette ascending shockwave crest (0 -> 1 along tree height or galaxy radius)
    float waveCoord = mix(heightNorm, clamp(length(morphedPos.xz) / 24.0, 0.0, 1.0), mEase);
    float waveBlend = smoothstep(uHueWaveFront + 0.11, uHueWaveFront - 0.11, waveCoord);
    float activeHue = mix(uPrevHueShift, uHueShift, waveBlend);
    float waveCrest = exp(-pow((waveCoord - uHueWaveFront) / 0.075, 2.0))
                    * step(-0.15, uHueWaveFront) * step(uHueWaveFront, 1.25);
    displaced += radialDir * (waveCrest * 0.065 * (1.0 - mEase * 0.5));

    // 5. Restrained Cursor Spatial Perturbation
    float cursorShimmer = 0.0;
    if (uMouseStrength > 0.001 && uIsReflection < 0.5) {
      vec3 toP = displaced - uMousePos;
      float d = length(toP);
      float cursorRadius = mix(3.15, 5.2, mEase);
      float sigmaSq = mix(2.55, 6.2, mEase);
      float influence = exp(-(d * d) / sigmaSq) * smoothstep(cursorRadius, 0.35, d) * uMouseStrength;

      if (influence > 0.001) {
        vec3 repulseDir = toP / max(d, 0.08);
        vec3 swirlDir = normalize(cross(vec3(0.0, 1.0, 0.0), repulseDir) + vec3(0.0001, 0.0, 0.0));
        float ripple = 0.80 + 0.20 * sin(d * 4.4 - uTime * 3.8);
        float ampScale = mix(1.0, 1.35, mEase);
        vec3 cursorOffset = (repulseDir * 0.36 * ripple + swirlDir * 0.25 + uMouseVel * 0.14) * influence * ampScale;
        displaced += cursorOffset;
        cursorShimmer = influence;
      }
    }

    // 6. Frosted Glacial Ice-Blue, Snow-Silver & Champagne-Gold Couture Palette
    vec3 coreSnowSilver   = vec3(0.92, 0.96, 1.00);
    vec3 coreIceBlue      = vec3(0.36, 0.74, 1.00);
    vec3 outerSapphire    = vec3(0.16, 0.48, 0.95);
    vec3 outerFrostWhite  = vec3(0.80, 0.93, 1.00);
    vec3 starWarmGold     = vec3(1.00, 0.85, 0.54);

    // Subtle view-dependent ice-crystal iridescence
    vec3 viewToP = normalize(displaced - cameraPosition);
    float opalescence = 0.5 + 0.5 * sin(dot(viewToP, radialDir) * 3.6 + heightNorm * 4.2 + colorVar * 3.0 + uTime * 0.22);

    vec3 innerCol = mix(coreSnowSilver, coreIceBlue, smoothstep(0.12, 0.88, colorVar * 0.72 + (1.0 - heightNorm) * 0.28));
    vec3 outerCol = mix(outerSapphire, outerFrostWhite, smoothstep(0.15, 0.86, colorVar * 0.58 + opalescence * 0.42));
    vec3 color = mix(innerCol, outerCol, smoothstep(0.08, 0.82, radNorm));

    // Virtual 3D directional studio sculpting + organic bough-tier chiaroscuro
    vec3 keyDir = normalize(vec3(-0.52, 0.55, 0.65));
    float sideLight = 0.78 + 0.26 * (0.5 + 0.5 * dot(radialDir, keyDir));
    float tierRelief = 0.80 + 0.24 * (0.5 + 0.5 * sin(heightNorm * 15.0 * 6.2831853));
    color *= mix(sideLight * tierRelief, 1.0, mEase);

    // Chiaroscuro vertical studio grading (radiant snow-dusted crown, deep sapphire base)
    color *= mix(0.86, 1.08, smoothstep(0.0, 0.92, heightNorm));
    color = applyHueShift(color, activeHue);
    color = mix(color, coreSnowSilver * 1.12, breathPulse * 0.22 * (1.0 - radNorm * 0.35));
    color = mix(color, starWarmGold, cursorShimmer * 0.28);

    // High-luminance star-cores stay pure champagne-pearl / frost-diamond (never rotate into lime-green)
    vec3 jewelGold = mix(starWarmGold, vec3(0.98, 0.90, 1.00), smoothstep(0.18, 0.92, activeHue) * 0.48);
    vec3 jewelFrost = applyHueShift(outerFrostWhite, activeHue * 0.45);
    vec3 jewelCol = mix(jewelGold, jewelFrost, smoothstep(0.35, 0.85, colorVar));
    color = mix(color, jewelCol, smoothstep(0.60, 0.98, sparkle));
    color = mix(color, vec3(1.0, 0.95, 0.88), waveCrest * 0.44);
    color = mix(color, vec3(1.00, 0.94, 0.82), cEase * isText * 0.78);
    color = mix(color, vec3(1.00, 0.72, 0.92), cEase * isHeart * 0.72);

    // 7. Asynchronous diamond shimmer + 5-second breathing pulse + galaxy energy balance
    float softWave = 0.5 + 0.5 * sin(uTime * (0.85 + colorVar * 0.78) + phase);
    float twinkle = mix(
      0.85 + 0.15 * softWave,
      0.48 + 0.62 * pow(softWave, 2.5),
      smoothstep(0.50, 1.0, sparkle)
    );
    float pulseBoost = 1.0 + breathPulse * mix(0.28, 0.45, sparkle) + cursorShimmer * 0.30 + mSwirl * 0.34 + waveCrest * 0.55 + uAudioPulse * 0.34;

    // In Galaxy mode, keep the surrounding Milky Way slightly dimmer & deeper so the central 5-point star shines as the clear focal centerpiece
    float galaxyEnergy = mix(1.0, mix(1.72, 0.68, smoothstep(0.58, 1.0, sparkle)), mEase);
    galaxyEnergy = mix(galaxyEnergy, 1.0, cEase * (isText + isHeart * 0.85));

    float textIntensity = mix(baseIntensity, 0.135 + 0.115 * colorVar, cEase * isText);
    float heartIntensity = mix(textIntensity, 0.062 + 0.058 * colorVar, cEase * isHeart);

    vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
    float viewDist = max(-mvPosition.z, 0.3);

    float nearLensFade = mix(1.0, smoothstep(1.8, 5.2, viewDist), mEase);

    // 8. Cinema Prime-Lens Shader Bokeh
    float activeFocusRange = uFocusRange * mix(1.0, 1.35, mEase);
    float depthDelta = viewDist - uFocusDistance;
    float foreBias = depthDelta < 0.0 ? 1.34 : 1.0;
    float coc = smoothstep(activeFocusRange * 0.36, activeFocusRange * 2.50, abs(depthDelta) * foreBias);
    coc = mix(coc, coc * 0.25, uIsReflection);
    coc *= mix(1.0, 0.14, cEase * isText);

    float bokehExpand = 1.0 + coc * uBokehStrength * mix(1.55, 1.25, sparkle);
    float bokehEnergyAtten = 1.0 / (1.0 + coc * coc * 3.5);

    float distEnergy = clamp(mix(0.76, 1.08, smoothstep(26.0, 8.5, viewDist)), 0.76, 1.08);
    float reflectionGain = mix(1.0, 1.08, uIsReflection);

    // Slightly lower bulk energy keeps rich rose-champagne & amethyst hues vivid with zero white washout
    float colorPreservation = mix(0.90, 1.06, smoothstep(0.65, 1.0, sparkle));

    vColor = color * heartIntensity * colorPreservation * twinkle * pulseBoost * galaxyEnergy * distEnergy * bokehEnergyAtten * reflectionGain * introFade * nearLensFade;
    vSparkle = sparkle;
    vBokeh = coc;
    vRotation = phase * 0.5 + uTime * 0.06 * (colorVar - 0.5);

    float effectiveFog = uFogDensity * mix(1.0, 0.46, mEase);
    vFogFactor = clamp(exp(-pow(effectiveFog * viewDist, 2.0)), 0.0, 1.0);

    // Ultra-fine, razor-crisp crushed-diamond frost scale (2x perceived resolution)
    float galaxySizeBoost = mix(1.0, 1.24, mEase);
    float baseScaleFactor = mix(122.0, 152.0, smoothstep(0.68, 1.0, sparkle));
    float pointSize = aSize * galaxySizeBoost * bokehExpand * uPixelRatio * (baseScaleFactor / viewDist);
    float maxPx = mix(6.2, 17.5, max(smoothstep(0.66, 1.0, sparkle), coc * 0.72)) * uPixelRatio;
    float minPx = mix(mix(1.05, 1.75, sparkle), 1.35, cEase * isText) * uPixelRatio;

    if (uIsReflection > 0.5) {
      pointSize *= 0.68;
      maxPx *= 0.58;
      minPx = 1.0;
    }

    gl_PointSize = clamp(pointSize, minPx, maxPx);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const TREE_PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vSparkle;
  varying float vFogFactor;
  varying float vRotation;
  varying float vBokeh;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float distSq = dot(uv, uv);

    if (distSq > 0.25) discard;

    float edgeFade = smoothstep(0.25, 0.05, distSq);
    // Razor-crisp microscopic crushed-diamond frost core + delicate whisper halo
    float sharpCore = exp(-distSq * 62.0);
    float sharpHalo = exp(-distSq * 18.5) * mix(0.092, 0.175, vSparkle);
    float sharpProfile = (sharpCore + sharpHalo) * edgeFade;

    // Silky Gaussian soft-focus glow when defocused (smooth cinema blur without hard circular edges)
    float bokehProfile = exp(-distSq * 11.5) * 0.58 * edgeFade;

    float profile = mix(sharpProfile, bokehProfile, smoothstep(0.05, 0.92, vBokeh));

    // Delicate optical diffraction star-cross on sharp high-luminance star cores
    float focusClarity = 1.0 - smoothstep(0.08, 0.52, vBokeh);
    if (vSparkle > 0.78 && focusClarity > 0.02) {
      float c = cos(vRotation);
      float s = sin(vRotation);
      vec2 ruv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c);
      float rayX = exp(-abs(ruv.y) * 36.0) * exp(-abs(ruv.x) * 6.2);
      float rayY = exp(-abs(ruv.x) * 36.0) * exp(-abs(ruv.y) * 8.2);
      float starCross = (rayX * 0.44 + rayY * 0.34) * smoothstep(0.78, 1.0, vSparkle) * edgeFade * focusClarity;
      profile += starCross;
    }

    vec3 finalColor = vColor * profile * vFogFactor;
    // Whisper-subtle diamond prism edge tint on sharpest hero star-cross tips
    float focusClarity2 = 1.0 - smoothstep(0.08, 0.52, vBokeh);
    if (vSparkle > 0.82 && focusClarity2 > 0.05) {
      float prismEdge = smoothstep(0.02, 0.16, distSq) * smoothstep(0.82, 1.0, vSparkle) * focusClarity2;
      finalColor *= mix(vec3(1.0), vec3(0.92, 0.98, 1.08), prismEdge * 0.55);
    }
    gl_FragColor = vec4(finalColor, 1.0);
  }
`;
