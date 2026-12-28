import * as THREE from 'three';
import {
  TREE_BASE_Y,
  TREE_HEIGHT,
  treeEnvelopeRadius,
} from './ParticleTree';
import { rotateColorHue } from './CrystalTopper';

const BAUBLE_COUNT = 118;
const TEARDROP_COUNT = 68;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const GALAXY_CENTER_Y = 4.35;
const GALAXY_TILT_X = 0.44;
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

function buildCrownedBaubleGeometry(): THREE.BufferGeometry {
  // Precious finely-faceted jewel sphere + fluted 6-sided crown finial cap + tiny top eyelet ring
  const sphere = new THREE.IcosahedronGeometry(0.056, 1).toNonIndexed();
  const cap = new THREE.CylinderGeometry(0.011, 0.019, 0.022, 6).toNonIndexed();
  cap.translate(0, 0.058, 0);
  const eyelet = new THREE.TorusGeometry(0.009, 0.0028, 6, 12).toNonIndexed();
  eyelet.translate(0, 0.072, 0);

  const sPos = sphere.attributes.position.array as Float32Array;
  const cPos = cap.attributes.position.array as Float32Array;
  const ePos = eyelet.attributes.position.array as Float32Array;
  const merged = new Float32Array(sPos.length + cPos.length + ePos.length);
  merged.set(sPos, 0);
  merged.set(cPos, sPos.length);
  merged.set(ePos, sPos.length + cPos.length);

  const sVerts = sPos.length / 3;
  const cVerts = cPos.length / 3;
  const eVerts = ePos.length / 3;
  const isCapArr = new Float32Array(sVerts + cVerts + eVerts);
  isCapArr.fill(0.0, 0, sVerts);
  isCapArr.fill(1.0, sVerts, sVerts + cVerts + eVerts);

  sphere.dispose();
  cap.dispose();
  eyelet.dispose();

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  geometry.setAttribute('aIsCap', new THREE.BufferAttribute(isCapArr, 1));
  geometry.computeVertexNormals();
  return geometry;
}

function buildCrystalTeardropGeometry(): THREE.BufferGeometry {
  // Multi-tier 8-sided diamond briolette (32 outward-wound crystal facets) + 24K gold bail cap & micro eyelet
  const sides = 8;
  const topApex = new THREE.Vector3(0, 0.070, 0);
  const botApex = new THREE.Vector3(0, -0.108, 0);

  const makeRing = (radius: number, y: number): THREE.Vector3[] => {
    const ring: THREE.Vector3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      ring.push(new THREE.Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius));
    }
    return ring;
  };

  const crownRing = makeRing(0.019, 0.040);
  const girdleRing = makeRing(0.038, -0.010);
  const pavilionRing = makeRing(0.025, -0.064);

  const positions: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  for (let i = 0; i < sides; i++) {
    const n = (i + 1) % sides;
    // Outward CCW winding matching the previous ring order (top -> n -> i)
    pushTri(topApex, crownRing[n], crownRing[i]);
    pushTri(crownRing[i], crownRing[n], girdleRing[n]);
    pushTri(crownRing[i], girdleRing[n], girdleRing[i]);
    pushTri(girdleRing[i], girdleRing[n], pavilionRing[n]);
    pushTri(girdleRing[i], pavilionRing[n], pavilionRing[i]);
    pushTri(botApex, pavilionRing[i], pavilionRing[n]);
  }

  const crystalPos = new Float32Array(positions);
  const bail = new THREE.CylinderGeometry(0.008, 0.014, 0.018, 6).toNonIndexed();
  bail.translate(0, 0.074, 0);
  const eyelet = new THREE.TorusGeometry(0.0075, 0.0024, 6, 12).toNonIndexed();
  eyelet.translate(0, 0.086, 0);

  const bPos = bail.attributes.position.array as Float32Array;
  const ePos = eyelet.attributes.position.array as Float32Array;
  const merged = new Float32Array(crystalPos.length + bPos.length + ePos.length);
  merged.set(crystalPos, 0);
  merged.set(bPos, crystalPos.length);
  merged.set(ePos, crystalPos.length + bPos.length);

  const cVerts = crystalPos.length / 3;
  const bVerts = bPos.length / 3;
  const eVerts = ePos.length / 3;
  const isCapArr = new Float32Array(cVerts + bVerts + eVerts);
  isCapArr.fill(0.0, 0, cVerts);
  isCapArr.fill(1.0, cVerts, cVerts + bVerts + eVerts);

  bail.dispose();
  eyelet.dispose();

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  geometry.setAttribute('aIsCap', new THREE.BufferAttribute(isCapArr, 1));
  geometry.computeVertexNormals();
  return geometry;
}

interface OrnamentDatum {
  treePos: THREE.Vector3;
  galaxyPos: THREE.Vector3;
  heightNorm: number;
  baseScale: number;
  spinSpeed: number;
  phase: number;
  tintIndex: number;
  swayX: number;
  swayZ: number;
  velX: number;
  velZ: number;
}

export interface CrystalOrnamentsHandle {
  mesh: THREE.Group;
  update: (elapsedTime: number, dt: number) => void;
  setHueShift: (radians: number) => void;
  setIntroProgress: (progress: number) => void;
  setMorphProgress: (progress: number) => void;
  setCursorInteraction: (pos: THREE.Vector3, vel: THREE.Vector3, strength: number) => void;
  dispose: () => void;
}

/**
 * 152 Haute-Jewelry Tree Ornaments in 2 lightweight InstancedMesh draw calls:
 * - 96 Faceted Jewel Baubles (Cartier Pigeon-Blood Ruby Crystal, Champagne Gold & Glacier Pearl)
 * - 56 Suspended Micro-Faceted Diamond Crystal Teardrops
 */
export function createCrystalOrnaments(studioEnvMap: THREE.Texture): CrystalOrnamentsHandle {
  const rand = createRng(20264444);
  const group = new THREE.Group();
  group.name = 'HauteJewelryCrystalOrnaments';

  // 1. Crowned Faceted Ruby-Garnet, Champagne-Gold, Rose-Gold & Frosted Silver Jewel Baubles
  const baubleGeo = buildCrownedBaubleGeometry();
  const baseBaubleEmissive = new THREE.Color(0x5a1828);
  const baseGoldCapColor = new THREE.Color(0xffdf94);
  const goldCapUniform = { value: baseGoldCapColor.clone() };
  const baubleMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff),
    emissive: baseBaubleEmissive.clone(),
    emissiveIntensity: 0.36,
    metalness: 0.42,
    roughness: 0.055,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    iridescence: 0.42,
    iridescenceIOR: 1.4,
    reflectivity: 0.98,
    specularIntensity: 1.0,
    specularColor: new THREE.Color(0xfff6e8),
    envMap: studioEnvMap,
    envMapIntensity: 2.8,
    flatShading: true,
  });

  // Render every bauble's crown cap & eyelet loop in gleaming 24K champagne gold in 1 draw call
  baubleMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGoldCapColor = goldCapUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aIsCap;\nvarying float vIsCap;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvIsCap = aIsCap;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uGoldCapColor;\nvarying float vIsCap;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uGoldCapColor, smoothstep(0.4, 0.6, vIsCap));',
      );
  };
  baubleMat.customProgramCacheKey = () => 'bauble-24k-gold-cap-v1';

  const baubleMesh = new THREE.InstancedMesh(baubleGeo, baubleMat, BAUBLE_COUNT);
  baubleMesh.name = 'RubyGoldJewelBaubles';
  baubleMesh.frustumCulled = false;
  group.add(baubleMesh);

  // 2. Suspended Elongated Frosted Ice-Diamond Teardrops
  const dropGeo = buildCrystalTeardropGeometry();
  const baseDropEmissive = new THREE.Color(0x5292d8);
  const dropMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xeef7ff),
    emissive: baseDropEmissive.clone(),
    emissiveIntensity: 0.32,
    metalness: 0.28,
    roughness: 0.045,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.65,
    iridescenceIOR: 1.42,
    reflectivity: 0.98,
    specularIntensity: 1.0,
    specularColor: new THREE.Color(0xffffff),
    envMap: studioEnvMap,
    envMapIntensity: 2.9,
    flatShading: true,
  });

  // Render every briolette's bail cap & eyelet loop in gleaming 24K champagne gold in 1 draw call
  dropMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGoldCapColor = goldCapUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aIsCap;\nvarying float vIsCap;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvIsCap = aIsCap;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uGoldCapColor;\nvarying float vIsCap;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uGoldCapColor, smoothstep(0.4, 0.6, vIsCap));',
      );
  };
  dropMat.customProgramCacheKey = () => 'drop-24k-gold-bail-v1';

  const dropMesh = new THREE.InstancedMesh(dropGeo, dropMat, TEARDROP_COUNT);
  dropMesh.name = 'SuspendedCrystalTeardrops';
  dropMesh.frustumCulled = false;
  group.add(dropMesh);

  // Full-tree sculptural jeweler's lighting so lower & mid-bough ornaments sparkle crisply
  const baseKeyLightCol = new THREE.Color(0xfff1d6);
  const ornamentKeyLight = new THREE.DirectionalLight(baseKeyLightCol.getHex(), 1.75);
  ornamentKeyLight.position.set(-4.5, 7.5, 6.5);
  ornamentKeyLight.target.position.set(0, 4.2, 0);
  group.add(ornamentKeyLight, ornamentKeyLight.target);

  const baseRimLightCol = new THREE.Color(0x8ecbff);
  const ornamentRimLight = new THREE.DirectionalLight(baseRimLightCol.getHex(), 1.2);
  ornamentRimLight.position.set(5.0, 4.0, -5.5);
  ornamentRimLight.target.position.set(0, 4.2, 0);
  group.add(ornamentRimLight, ornamentRimLight.target);

  const baseHeartLightCol = new THREE.Color(0xffdfa8);
  const treeHeartLight = new THREE.PointLight(baseHeartLightCol.getHex(), 2.2, 11.5, 1.5);
  treeHeartLight.position.set(0, 4.2, 0);
  group.add(treeHeartLight);

  const cosTX = Math.cos(GALAXY_TILT_X);
  const sinTX = Math.sin(GALAXY_TILT_X);
  const cosTZ = Math.cos(GALAXY_TILT_Z);
  const sinTZ = Math.sin(GALAXY_TILT_Z);

  const makeItems = (count: number, radialMin: number, radialSpan: number, seedOffset: number): OrnamentDatum[] => {
    const arr: OrnamentDatum[] = [];
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      // Richer coverage across lower-to-upper boughs right along the silhouette edge
      const t = 0.04 + (1.0 - Math.pow(1.0 - u, 0.76)) * 0.87;
      const envR = treeEnvelopeRadius(t);

      const angle = (i + seedOffset) * GOLDEN_ANGLE + (rand() - 0.5) * 0.14;
      const r = envR * (radialMin + radialSpan * rand());

      const tx = Math.cos(angle) * r;
      const tz = Math.sin(angle) * r;
      const ty = TREE_BASE_Y + t * TREE_HEIGHT - 0.06 * (1.0 - t);

      const arm = i % 3;
      const gu = Math.pow((i + 1) / count, 0.78);
      const gr = 4.2 + gu * 17.5;
      const ga = (arm / 3) * Math.PI * 2 + Math.log(gr * 0.45 + 1.0) * 2.25 + (rand() - 0.5) * 0.4;
      const lx = Math.cos(ga) * gr;
      const lz = Math.sin(ga) * gr;
      const ly = (rand() - 0.5) * (1.4 + 2.0 * gu);

      const y1 = ly * cosTX - lz * sinTX;
      const z1 = ly * sinTX + lz * cosTX;
      const gx = lx * cosTZ - y1 * sinTZ;
      const gy = Math.max(0.7, lx * sinTZ + y1 * cosTZ + GALAXY_CENTER_Y);
      const gz = z1;

      // Haute-jewelry distribution: 48% Ruby Garnet, 26% Champagne Gold, 14% Whisper Rose Gold, 12% Glacier Pearl
      const p = rand();
      const tintIndex = p < 0.48 ? 0 : p < 0.74 ? 1 : p < 0.88 ? 2 : 3;

      arr.push({
        treePos: new THREE.Vector3(tx, ty, tz),
        galaxyPos: new THREE.Vector3(gx, gy, gz),
        heightNorm: t,
        baseScale: (0.78 + 0.48 * rand()) * (1.0 - 0.34 * t),
        spinSpeed: (0.28 + 0.42 * rand()) * (rand() < 0.5 ? 1 : -1),
        phase: rand() * Math.PI * 2,
        tintIndex,
        swayX: 0,
        swayZ: 0,
        velX: 0,
        velZ: 0,
      });
    }
    return arr;
  };

  const baubles = makeItems(BAUBLE_COUNT, 0.84, 0.18, 0);
  const drops = makeItems(TEARDROP_COUNT, 0.76, 0.22, 137);

  // Cartier Pigeon-Blood Ruby Crystal, Liquid Champagne Gold, Whisper Rose Gold, Glacier Silver-Blue
  const baublePalette = [
    new THREE.Color(0xdc2242),
    new THREE.Color(0xffd67c),
    new THREE.Color(0xf6b2bc),
    new THREE.Color(0xbce6ff),
  ];
  const dropPalette = [
    new THREE.Color(0xd8f0ff),
    new THREE.Color(0xffe6b8),
    new THREE.Color(0xf2d6ff),
    new THREE.Color(0xaed8ff),
  ];

  // Curated haute-jewelry amethyst, champagne-pearl, sakura rose-diamond & moonstone suite for lavender hues
  const lavenderBaublePalette = [
    new THREE.Color(0xb85cff),
    new THREE.Color(0xffe6c2),
    new THREE.Color(0xff96d0),
    new THREE.Color(0xd8d2ff),
  ];
  const lavenderBaubleEmissive = new THREE.Color(0x4a1d6e);

  const smooth01 = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  const colorScratch = new THREE.Color();

  const applyInstanceColors = (hueShift: number): void => {
    const lavBlend = smooth01(0.14, 0.82, hueShift) * (1.0 - smooth01(1.35, 2.2, hueShift));
    for (let i = 0; i < BAUBLE_COUNT; i++) {
      const ti = baubles[i].tintIndex;
      if (lavBlend > 0.001) {
        colorScratch.copy(baublePalette[ti]).lerp(lavenderBaublePalette[ti], lavBlend);
      } else {
        rotateColorHue(baublePalette[ti], hueShift, colorScratch);
      }
      baubleMesh.setColorAt(i, colorScratch);
    }
    if (baubleMesh.instanceColor) baubleMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < TEARDROP_COUNT; i++) {
      const ti = drops[i].tintIndex;
      const dropHue = ti === 1 ? hueShift * 0.18 : hueShift;
      rotateColorHue(dropPalette[ti], dropHue, colorScratch);
      dropMesh.setColorAt(i, colorScratch);
    }
    if (dropMesh.instanceColor) dropMesh.instanceColor.needsUpdate = true;
  };
  applyInstanceColors(0);

  const dummyObj = new THREE.Object3D();
  const posScratch = new THREE.Vector3();

  let introProgress = 0;
  let morphProgress = 0;
  const cursorPos = new THREE.Vector3();
  const cursorVel = new THREE.Vector3();
  let cursorStrength = 0;

  const updateSet = (
    items: OrnamentDatum[],
    instanced: THREE.InstancedMesh,
    elapsedTime: number,
    dt: number,
    morphEase: number,
    morphSwirl: number,
    gCos: number,
    gSin: number,
    pulseCenter: number,
  ): number => {
    const safeDt = Math.min(0.05, Math.max(0.0, dt));
    let maxWave = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const introStart = 0.26 + it.heightNorm * 0.34;
      const introRaw = Math.max(0, Math.min(1, (introProgress - introStart) / 0.38));
      const introEase = 1.0 - Math.pow(1.0 - introRaw, 3.0);

      if (introEase <= 0.001) {
        dummyObj.position.set(0, -100, 0);
        dummyObj.scale.setScalar(0.0001);
        dummyObj.updateMatrix();
        instanced.setMatrixAt(i, dummyObj.matrix);
        continue;
      }

      const gx = it.galaxyPos.x * gCos - it.galaxyPos.z * gSin;
      const gz = it.galaxyPos.x * gSin + it.galaxyPos.z * gCos;

      posScratch.set(
        it.treePos.x + (gx - it.treePos.x) * morphEase,
        it.treePos.y + (it.galaxyPos.y - it.treePos.y) * morphEase,
        it.treePos.z + (gz - it.treePos.z) * morphEase,
      );

      if (morphSwirl > 0.001) {
        const sa = morphSwirl * (1.85 + 0.65 * it.heightNorm);
        const sc = Math.cos(sa);
        const ss = Math.sin(sa);
        const px = posScratch.x;
        const pz = posScratch.z;
        posScratch.x = px * sc - pz * ss;
        posScratch.z = px * ss + pz * sc;
      }

      posScratch.y += Math.sin(elapsedTime * 0.85 + it.phase) * 0.022;

      // Damped physical pendulum sway triggered when the cursor brushes near the ornament
      let fx = 0;
      let fz = 0;
      if (cursorStrength > 0.001) {
        const dx = posScratch.x - cursorPos.x;
        const dy = posScratch.y - cursorPos.y;
        const dz = posScratch.z - cursorPos.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const sigma2 = 2.0 + 2.4 * morphEase;
        if (d2 < sigma2 * 4.5) {
          const inf = Math.exp(-d2 / sigma2) * cursorStrength;
          fx = (dx * 1.45 + cursorVel.x * 0.58) * inf;
          fz = (dz * 1.45 + cursorVel.z * 0.58) * inf;
        }
      }
      if (safeDt > 0) {
        it.velX += (fx - it.swayX * 18.0 - it.velX * 4.2) * safeDt;
        it.velZ += (fz - it.swayZ * 18.0 - it.velZ * 4.2) * safeDt;
        it.swayX = Math.max(-0.42, Math.min(0.42, it.swayX + it.velX * safeDt));
        it.swayZ = Math.max(-0.42, Math.min(0.42, it.swayZ + it.velZ * safeDt));
      }
      posScratch.x += it.swayX * 0.14;
      posScratch.z += it.swayZ * 0.14;

      const dWave = it.heightNorm - pulseCenter;
      const wave = Math.exp(-Math.pow(dWave / (dWave < 0 ? 0.24 : 0.14), 2.0));
      if (wave > maxWave) maxWave = wave;

      const pulseScale = 1.0 + wave * 0.12 * (1.0 - morphEase);
      const galaxyScale = 1.0 + 0.34 * morphEase;

      dummyObj.position.copy(posScratch);
      dummyObj.rotation.set(
        Math.sin(elapsedTime * 0.62 + it.phase) * 0.05 + morphEase * 0.35 + it.swayZ * 0.85,
        elapsedTime * it.spinSpeed + it.phase + morphSwirl * 2.5,
        Math.cos(elapsedTime * 0.54 + it.phase) * 0.04 - it.swayX * 0.85,
      );
      dummyObj.scale.setScalar(it.baseScale * introEase * pulseScale * galaxyScale);
      dummyObj.updateMatrix();
      instanced.setMatrixAt(i, dummyObj.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    return maxWave;
  };

  return {
    mesh: group,
    update(elapsedTime: number, dt: number) {
      const morphEase = morphProgress * morphProgress * (3.0 - 2.0 * morphProgress);
      const morphSwirl = Math.sin(morphEase * Math.PI);
      const galaxySpin = elapsedTime * 0.016 * morphEase;
      const gCos = Math.cos(galaxySpin);
      const gSin = Math.sin(galaxySpin);

      const breathCycle = (elapsedTime / 5.0) % 1.0;
      const pulseCenter = breathCycle * 1.48 - 0.24;

      const maxWaveA = updateSet(baubles, baubleMesh, elapsedTime, dt, morphEase, morphSwirl, gCos, gSin, pulseCenter);
      const maxWaveB = updateSet(drops, dropMesh, elapsedTime, dt, morphEase, morphSwirl, gCos, gSin, pulseCenter);
      const maxWave = Math.max(maxWaveA, maxWaveB);

      // Gently soften ornament emissive & directional lights in Galaxy mode so the central 5-point star stays crisp
      const galaxyDim = 1.0 - 0.42 * morphEase;
      baubleMat.emissiveIntensity = (0.32 + 0.22 * maxWave) * galaxyDim;
      dropMat.emissiveIntensity = (0.28 + 0.18 * maxWave) * galaxyDim;
      ornamentKeyLight.intensity = 1.75 * (1.0 - 0.34 * morphEase);
      ornamentRimLight.intensity = 1.2 * (1.0 - 0.30 * morphEase);
      treeHeartLight.intensity = (1.8 + 0.85 * maxWave) * (1.0 - 0.55 * morphEase) * Math.min(1, introProgress * 1.4);
    },
    setHueShift(radians: number) {
      const goldRad = Math.max(-0.55, Math.min(0.9, radians)) * 0.18;
      const lightRad = Math.max(-0.55, Math.min(0.9, radians)) * 0.35;
      const lavBlend = smooth01(0.14, 0.82, radians) * (1.0 - smooth01(1.35, 2.2, radians));
      if (lavBlend > 0.001) {
        baubleMat.emissive.copy(baseBaubleEmissive).lerp(lavenderBaubleEmissive, lavBlend);
      } else {
        rotateColorHue(baseBaubleEmissive, radians, baubleMat.emissive);
      }
      rotateColorHue(baseDropEmissive, radians, dropMat.emissive);
      rotateColorHue(baseGoldCapColor, goldRad, goldCapUniform.value);
      rotateColorHue(baseKeyLightCol, lightRad, ornamentKeyLight.color);
      rotateColorHue(baseRimLightCol, lightRad, ornamentRimLight.color);
      rotateColorHue(baseHeartLightCol, lightRad, treeHeartLight.color);
      applyInstanceColors(radians);
    },
    setIntroProgress(progress: number) {
      introProgress = progress;
    },
    setMorphProgress(progress: number) {
      morphProgress = progress;
    },
    setCursorInteraction(pos: THREE.Vector3, vel: THREE.Vector3, strength: number) {
      cursorPos.copy(pos);
      cursorVel.copy(vel);
      cursorStrength = strength;
    },
    dispose() {
      baubleGeo.dispose();
      baubleMat.dispose();
      dropGeo.dispose();
      dropMat.dispose();
    },
  };
}
