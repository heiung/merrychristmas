import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityTier } from '../../types/scene';
import { createBarkTextures, createNeedleTextures } from '../textures/proceduralTextures';
import { applyAlpineSpruceSnowShader } from '../textures/snowShader';
import { getSnowGroundHeight } from './WinterEnvironment';

export interface AlpineSpruceForestProps {
  tier: QualityTier;
  reducedMotion: boolean;
  snowDriftMaterial: THREE.MeshStandardMaterial;
}

interface SprucePrototype {
  foliageGeo: THREE.BufferGeometry;
  snowGeo: THREE.BufferGeometry;
  fairyOffsets: Array<[number, number, number]>;
}

interface SpruceInstance {
  x: number;
  y: number;
  z: number;
  h: number;
  scaleY: number;
  widthVar: number;
  rotY: number;
  variant: 0 | 1;
  isInner: boolean;
  tint: string;
}

const GOLDEN_ANGLE = 2.399963229728653;
const PROTO_HEIGHT = 6.7;
const PROTO_BASE_RADIUS = 2.42;
const MIN_WHORL_Y = 0.38;
const MAX_WHORL_Y = 6.32;

const COLOR_CORE = new THREE.Color('#041009');
const COLOR_DARK = new THREE.Color('#0d361f');
const COLOR_MID = new THREE.Color('#1a5533');
const COLOR_OUTER = new THREE.Color('#2d7a4a');
const COLOR_TIP = new THREE.Color('#42945f');

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function theoreticalSpruceRadius(y: number): number {
  const t = Math.max(0, Math.min(1, (y - MIN_WHORL_Y) / (PROTO_HEIGHT - MIN_WHORL_Y)));
  const tierPulse = 1.0 + 0.05 * Math.sin(t * Math.PI * 14.0);
  const skirtFlare = t < 0.28 ? 1.0 + (0.28 - t) * 0.3 : 1.0;
  return Math.max(0.08, PROTO_BASE_RADIUS * Math.pow(1.0 - t * 0.94, 0.88) * skirtFlare * tierPulse);
}

function sampleSpruceColor(radialRatio: number, shade: number, out: THREE.Color): void {
  const r = Math.max(0, Math.min(1, radialRatio));
  if (r < 0.24) {
    out.lerpColors(COLOR_CORE, COLOR_DARK, r / 0.24);
  } else if (r < 0.54) {
    out.lerpColors(COLOR_DARK, COLOR_MID, (r - 0.24) / 0.3);
  } else if (r < 0.82) {
    out.lerpColors(COLOR_MID, COLOR_OUTER, (r - 0.54) / 0.28);
  } else {
    out.lerpColors(COLOR_OUTER, COLOR_TIP, (r - 0.82) / 0.18);
  }
  const ao = 0.32 + 0.68 * Math.pow(r, 1.25);
  out.multiplyScalar(ao * shade);
}

function prepForMerge(input: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = input.index ? input.toNonIndexed() : input.clone();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const posAttr = g.getAttribute('position');
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(posAttr.count * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  input.dispose();
  return g;
}

function buildMiniSnowPillowGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 6, 4);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const lump = 1 + Math.sin(x * 3.2 + z * 2.5) * 0.16 + Math.cos(z * 4.1 - x * 2.1) * 0.1;
    x *= lump;
    z *= lump;
    y = y < 0 ? y * 0.22 : Math.pow(y, 0.78) * 0.85;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function evalBoughPoint(
  origin: THREE.Vector3,
  dirX: number,
  dirZ: number,
  length: number,
  pitchRad: number,
  sag: number,
  curlUp: number,
  u: number,
  out: THREE.Vector3,
): void {
  const c = Math.cos(pitchRad);
  const s = Math.sin(pitchRad);
  const archDrop = Math.sin(u * Math.PI) * sag * length;
  const tipLift = Math.pow(u, 2.2) * curlUp * length;
  const horiz = u * length * (c * (1 - 0.04 * u));
  out.set(
    origin.x + dirX * horiz,
    origin.y + u * length * s - archDrop + tipLift,
    origin.z + dirZ * horiz,
  );
}

/**
 * Generates a lush, true 1:1 metric Nordmann/Norway spruce prototype
 * (height = 6.7m, base radius = 2.42m) matching the hero tree's full feathered
 * silhouette and color DNA while staying understated:
 * - 22 authentic whorls + 16 upward crown leader shoots
 * - ~1,020 opaque 3-blade diamond-tapered 3D needle sprays (~6,120 tris/tree, NO alphaTest)
 * - Rich interior core foliage so sky never cuts through bare gaps to the trunk
 * - Pixel-calibrated blade bellies (0.18–0.26m) so fronds stay crisp & lush at 28–72m
 * - ~26 delicate snow pillows nestled right on thick outer boughs
 * - 26 understated inner-ring warm fairy pinpoint anchors on outer bough tips
 */
function buildAlpineSprucePrototype(seed: number): SprucePrototype {
  const rand = seededRand(seed);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const tips: number[] = [];

  const snowParts: THREE.BufferGeometry[] = [];
  const baseSnowGeo = buildMiniSnowPillowGeometry();
  const fairyCandidates: Array<{ pos: [number, number, number]; y: number; az: number }> = [];

  const vUp = new THREE.Vector3(0, 1, 0);
  const vAxis = new THREE.Vector3();
  const vRight = new THREE.Vector3();
  const vLocalUp = new THREE.Vector3();
  const vBladeDir = new THREE.Vector3();
  const vBladeSide = new THREE.Vector3();
  const vBase = new THREE.Vector3();
  const vMidL = new THREE.Vector3();
  const vMidR = new THREE.Vector3();
  const vTip = new THREE.Vector3();
  const vEdgeA = new THREE.Vector3();
  const vEdgeB = new THREE.Vector3();
  const vNormal = new THREE.Vector3();
  const vPt = new THREE.Vector3();
  const vNext = new THREE.Vector3();
  const vForkOrigin = new THREE.Vector3();
  const vTmp = new THREE.Vector3();
  const cBase = new THREE.Color();
  const cMid = new THREE.Color();
  const cTip = new THREE.Color();
  const qRot = new THREE.Quaternion();
  const qEuler = new THREE.Euler();
  const tmpMat = new THREE.Matrix4();
  const tmpScl = new THREE.Vector3();

  const pushTri = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    ca: THREE.Color,
    cb: THREE.Color,
    cc: THREE.Color,
    ta: number,
    tb: number,
    tc: number,
    upBias = 0.28,
  ) => {
    vEdgeA.subVectors(b, a);
    vEdgeB.subVectors(c, a);
    vNormal.crossVectors(vEdgeA, vEdgeB);
    if (vNormal.lengthSq() < 1e-10) {
      vNormal.set(0, 1, 0);
    } else {
      vNormal.normalize();
    }
    if (vNormal.y < 0) {
      vNormal.negate();
    }
    vNormal.lerp(vUp, upBias).normalize();

    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    normals.push(
      vNormal.x, vNormal.y, vNormal.z,
      vNormal.x, vNormal.y, vNormal.z,
      vNormal.x, vNormal.y, vNormal.z,
    );
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    colors.push(
      ca.r, ca.g, ca.b,
      cb.r, cb.g, cb.b,
      cc.r, cc.g, cc.b,
    );
    tips.push(ta, tb, tc);
  };

  // Emit one lush 3-blade diamond-tapered 3D feathered spruce needle spray (6 tris)
  const addNeedleSpray = (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    bladeLen: number,
    halfWidth: number,
    tierT: number,
    shadeMul: number,
    rollJitter = 0,
  ) => {
    vAxis.copy(dir).normalize();
    if (Math.abs(vAxis.y) > 0.94) {
      vRight.set(1, 0, 0);
    } else {
      vRight.crossVectors(vAxis, vUp).normalize();
    }
    vLocalUp.crossVectors(vRight, vAxis).normalize();
    if (Math.abs(rollJitter) > 0.001) {
      qRot.setFromAxisAngle(vAxis, rollJitter);
      vRight.applyQuaternion(qRot);
      vLocalUp.applyQuaternion(qRot);
    }

    const rBase = Math.hypot(origin.x, origin.z);
    const maxRBase = Math.max(0.24, theoreticalSpruceRadius(origin.y));
    const ratioBase = Math.max(0.0, Math.min(1.0, rBase / maxRBase));

    const blades: Array<{
      yawDeg: number;
      pitchDeg: number;
      lenMul: number;
      hwMul: number;
      shade: number;
      upBias: number;
    }> = [
      { yawDeg: -42 + (rand() - 0.5) * 12, pitchDeg: 4 + (rand() - 0.5) * 12, lenMul: 0.98, hwMul: 1.05, shade: 0.85, upBias: 0.24 },
      { yawDeg: 42 + (rand() - 0.5) * 12, pitchDeg: 4 + (rand() - 0.5) * 12, lenMul: 0.98, hwMul: 1.05, shade: 0.83, upBias: 0.24 },
      { yawDeg: (rand() - 0.5) * 16, pitchDeg: 26 + (rand() - 0.5) * 12, lenMul: 1.08, hwMul: 0.96, shade: 1.05, upBias: 0.34 },
    ];

    for (const blade of blades) {
      const yaw = THREE.MathUtils.degToRad(blade.yawDeg);
      const pit = THREE.MathUtils.degToRad(blade.pitchDeg);
      vBladeDir
        .copy(vAxis)
        .multiplyScalar(Math.cos(yaw) * Math.cos(pit))
        .addScaledVector(vRight, Math.sin(yaw) * Math.cos(pit))
        .addScaledVector(vLocalUp, Math.sin(pit))
        .normalize();

      vBladeSide.crossVectors(vBladeDir, vLocalUp);
      if (vBladeSide.lengthSq() < 1e-6) {
        vBladeSide.copy(vRight);
      } else {
        vBladeSide.normalize();
      }

      const len = bladeLen * blade.lenMul * (0.9 + rand() * 0.2);
      const hw = halfWidth * blade.hwMul;

      // Offset diamond/kite silhouette: full feathered belly at u=0.38 tapering sharply to tip at u=1.0
      vBase.copy(origin);
      vTmp.copy(origin).addScaledVector(vBladeDir, len * 0.38);
      vMidL.copy(vTmp).addScaledVector(vBladeSide, -hw);
      vMidR.copy(vTmp).addScaledVector(vBladeSide, hw);
      // Slight subtle arch ridge lifts the tip naturally so moonlight catches individual bough tiers
      vTip.copy(origin).addScaledVector(vBladeDir, len).addScaledVector(vLocalUp, len * 0.04);

      const rMid = Math.hypot(vTmp.x, vTmp.z);
      const rTip = Math.hypot(vTip.x, vTip.z);
      const maxRTip = Math.max(0.24, theoreticalSpruceRadius(vTip.y));
      const ratioMid = Math.max(0.0, Math.min(1.0, Math.max(ratioBase, rMid / Math.max(0.24, theoreticalSpruceRadius(vTmp.y)))));
      const ratioTip = Math.max(0.0, Math.min(1.0, Math.max(ratioMid, rTip / maxRTip)));

      const crownBoost = 0.94 + tierT * 0.1;
      sampleSpruceColor(ratioBase * 0.85, shadeMul * blade.shade * 0.78 * crownBoost, cBase);
      sampleSpruceColor(ratioMid, shadeMul * blade.shade * 0.95 * crownBoost, cMid);
      sampleSpruceColor(ratioTip, shadeMul * blade.shade * 1.05 * crownBoost, cTip);

      // 2-triangle lanceolate diamond blade — zero flat blunt edge, zero sub-pixel dropout
      pushTri(vBase, vMidR, vMidL, [0.5, 0], [1, 0.38], [0, 0.38], cBase, cMid, cMid, ratioBase, ratioMid, ratioMid, blade.upBias);
      pushTri(vMidL, vMidR, vTip, [0, 0.38], [1, 0.38], [0.5, 1], cMid, cMid, cTip, ratioMid, ratioMid, ratioTip, blade.upBias);
    }
  };

  // 22 lush Nordmann whorls matching the hero tree's full tiered bell silhouette
  const whorlCount = 22;
  for (let w = 0; w < whorlCount; w += 1) {
    const t = w / (whorlCount - 1);
    const baseY = MIN_WHORL_Y + Math.pow(t, 0.94) * (MAX_WHORL_Y - MIN_WHORL_Y);
    const tierRhythm = w % 2 === 0 ? 1.06 : 0.92;
    const baseReach = Math.max(0.22, theoreticalSpruceRadius(baseY) * tierRhythm);

    let boughs: number;
    if (t < 0.28) boughs = 10;
    else if (t < 0.72) boughs = w % 2 === 0 ? 9 : 8;
    else boughs = t < 0.88 ? 6 : 5;

    const whorlAz = w * GOLDEN_ANGLE + (rand() - 0.5) * 0.26;
    for (let b = 0; b < boughs; b += 1) {
      const az = whorlAz + (b / boughs) * Math.PI * 2 + (rand() - 0.5) * 0.22;
      const dirX = Math.sin(az);
      const dirZ = Math.cos(az);
      const length = Math.max(0.26, baseReach * (0.86 + rand() * 0.22));

      let pitchDeg: number;
      let sag: number;
      let curlUp: number;
      if (t < 0.28) {
        pitchDeg = -14 - rand() * 8; // gentle Nordmann skirt sweep
        sag = 0.12;
        curlUp = 0.2 + rand() * 0.08;
      } else if (t < 0.72) {
        const mt = (t - 0.28) / 0.44;
        pitchDeg = -12 + mt * 24 + (rand() - 0.5) * 6; // -12° -> +12°
        sag = 0.08 * (1 - mt * 0.65);
        curlUp = 0.14 * (1 - mt * 0.55);
      } else {
        const tt = (t - 0.72) / 0.28;
        pitchDeg = 18 + tt * 22 + (rand() - 0.5) * 6; // +18°..+40°
        sag = 0.02;
        curlUp = 0.05;
      }
      const pitchRad = THREE.MathUtils.degToRad(pitchDeg);
      const origin = new THREE.Vector3(dirX * 0.08, baseY + (rand() - 0.5) * (t < 0.7 ? 0.09 : 0.04), dirZ * 0.08);

      // Dense primary spine needle sprays
      const spineUs = t < 0.72 ? [0.3, 0.62, 0.94] : [0.44, 0.9];
      for (const u of spineUs) {
        evalBoughPoint(origin, dirX, dirZ, length, pitchRad, sag, curlUp, u, vPt);
        evalBoughPoint(origin, dirX, dirZ, length, pitchRad, sag, curlUp, Math.min(1, u + 0.08), vNext);
        vTmp.subVectors(vNext, vPt).normalize();
        const bladeLen = (0.58 - t * 0.26) * (0.88 + rand() * 0.28);
        const halfWidth = (0.105 - t * 0.032) * (0.88 + rand() * 0.24);
        const shadeMul = u < 0.42 ? 0.78 : 1.0;
        addNeedleSpray(vPt, vTmp, bladeLen, halfWidth, t, shadeMul, (rand() - 0.5) * 0.34);
      }

      // Rich lateral forked needle sprays giving layered horizontal bough width
      const forkSpecs = t < 0.28 ? [0.38, 0.6, 0.8] : t < 0.72 ? [0.45, 0.72] : [0.6];
      for (let f = 0; f < forkSpecs.length; f += 1) {
        const u = forkSpecs[f];
        const side = (f + b + w) % 2 === 0 ? 1 : -1;
        evalBoughPoint(origin, dirX, dirZ, length, pitchRad, sag, curlUp, u, vForkOrigin);
        const forkAz = az + side * THREE.MathUtils.degToRad(36 + rand() * 16);
        const forkLen = Math.min(0.62, length * (0.36 - u * 0.1));
        const forkDir = new THREE.Vector3(
          Math.sin(forkAz),
          Math.sin(pitchRad) * 0.42 + 0.08,
          Math.cos(forkAz),
        ).normalize();
        vPt.copy(vForkOrigin).addScaledVector(forkDir, forkLen * 0.48);
        const bladeLen = (0.54 - t * 0.22) * (0.86 + rand() * 0.26);
        const halfWidth = (0.098 - t * 0.028) * (0.88 + rand() * 0.22);
        addNeedleSpray(vPt, forkDir, bladeLen, halfWidth, t, 0.9, (rand() - 0.5) * 0.35);
      }

      // Thick dark evergreen interior core foliage wrapping the trunk so zero bare pole gaps appear
      if (t < 0.28 || b % 2 === 0) {
        const coreU = 0.12 + rand() * 0.1;
        evalBoughPoint(origin, dirX, dirZ, length, pitchRad, sag, curlUp, coreU, vPt);
        vTmp.set(dirX * 0.88, 0.14 + rand() * 0.22, dirZ * 0.88).normalize();
        const coreLen = 0.48 - t * 0.16;
        const coreHW = 0.12 - t * 0.03;
        addNeedleSpray(vPt, vTmp, coreLen, coreHW, t, 0.72, (rand() - 0.5) * 0.5);
      }

      // Subtle snow pillows nestled directly inside thick outer horizontal boughs (~26 max)
      const snowChance = t > 0.3 ? 0.22 : 0.16;
      if (snowParts.length < 26 && t < 0.86 && rand() < snowChance) {
        const cushion = baseSnowGeo.clone();
        const u = 0.52 + rand() * 0.28;
        evalBoughPoint(origin, dirX, dirZ, length, pitchRad, sag, curlUp, u, vPt);
        vPt.y += 0.03 + (1 - t) * 0.015;
        const sx = 0.22 + rand() * 0.14;
        const sy = 0.045 + rand() * 0.028;
        const sz = 0.2 + rand() * 0.12;
        tmpScl.set(sx, sy, sz);
        qEuler.set(0.06 * (1 - t), az + (rand() - 0.5) * 0.5, (rand() - 0.5) * 0.12);
        qRot.setFromEuler(qEuler);
        tmpMat.compose(vPt, qRot, tmpScl);
        cushion.applyMatrix4(tmpMat);
        snowParts.push(prepForMerge(cushion));
      }

      if (t >= 0.12 && t <= 0.88) {
        evalBoughPoint(origin, dirX, dirZ, length, pitchRad, sag, curlUp, 0.94, vPt);
        fairyCandidates.push({
          pos: [vPt.x + dirX * 0.06, vPt.y + 0.04, vPt.z + dirZ * 0.06],
          y: vPt.y,
          az,
        });
      }
    }
  }

  // 16 upward crown leader shoots tapering into a lush, full evergreen spire (y = 5.75..6.68)
  for (let i = 0; i < 16; i += 1) {
    const uCrown = i / 15;
    const az = i * GOLDEN_ANGLE + (rand() - 0.5) * 0.25;
    const y = 5.75 + uCrown * 0.93;
    const radial = (1 - uCrown) * 0.22;
    const origin = new THREE.Vector3(Math.sin(az) * radial, y, Math.cos(az) * radial);
    const tilt = THREE.MathUtils.degToRad(52 + uCrown * 30);
    const dir = new THREE.Vector3(
      Math.sin(az) * Math.cos(tilt),
      Math.sin(tilt),
      Math.cos(az) * Math.cos(tilt),
    ).normalize();
    const bladeLen = 0.22 + (1 - uCrown * 0.58) * 0.14;
    const halfWidth = 0.066 + (1 - uCrown) * 0.022;
    addNeedleSpray(origin, dir, bladeLen, halfWidth, 0.96, 1.0, (rand() - 0.5) * 0.3);
  }

  const foliageGeo = new THREE.BufferGeometry();
  foliageGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  foliageGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  foliageGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  foliageGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  foliageGeo.setAttribute('aTipFactor', new THREE.Float32BufferAttribute(tips, 1));
  foliageGeo.computeBoundingSphere();

  const snowGeo = mergeGeometries(snowParts, false);
  snowParts.forEach((p) => p.dispose());
  baseSnowGeo.dispose();
  if (!snowGeo) {
    throw new Error('Failed to merge alpine spruce snow pillows');
  }
  snowGeo.computeBoundingSphere();

  // Select 26 spiraled outer-bough-tip fairy pinpoint anchors (inner ring only)
  fairyCandidates.sort((a, b) => a.y - b.y);
  const fairyOffsets: Array<[number, number, number]> = [];
  const desiredLights = 26;
  for (let i = 0; i < desiredLights && fairyCandidates.length > 0; i += 1) {
    const idx = Math.min(
      fairyCandidates.length - 1,
      Math.floor(((i + 0.5) / desiredLights) * fairyCandidates.length),
    );
    fairyOffsets.push(fairyCandidates[idx].pos);
  }

  return { foliageGeo, snowGeo, fairyOffsets };
}

/**
 * Renders the 360° surrounding alpine spruce forest using true 1:1 metric 3D needle-spray
 * prototypes matching the hero tree silhouette and color DNA while staying understated
 * (gentle inner-ring warm fairy pinpoints only; zero stars, baubles, bows, or extra pointLights).
 * Total GPU cost: 6 instanced draw calls.
 */
export function AlpineSpruceForest({
  tier,
  reducedMotion,
  snowDriftMaterial,
}: AlpineSpruceForestProps) {
  const trunksRef = useRef<THREE.InstancedMesh>(null);
  const foliageARef = useRef<THREE.InstancedMesh>(null);
  const foliageBRef = useRef<THREE.InstancedMesh>(null);
  const snowARef = useRef<THREE.InstancedMesh>(null);
  const snowBRef = useRef<THREE.InstancedMesh>(null);
  const lightsRef = useRef<THREE.InstancedMesh>(null);
  const timeRef = useRef(0);

  const barkTextures = useMemo(() => createBarkTextures(), []);
  const needleTextures = useMemo(() => createNeedleTextures(), []);
  const variantA = useMemo(() => buildAlpineSprucePrototype(20261201), []);
  const variantB = useMemo(() => buildAlpineSprucePrototype(20261209), []);

  // Tapered metric trunk extending down to y = -0.345 so sloped hills never expose floating bases
  const trunkGeo = useMemo(() => {
    const geo = new THREE.CylinderGeometry(0.015, 0.17, 6.65, 8, 2);
    geo.translate(0, 2.98, 0);
    return geo;
  }, []);

  const lightGeo = useMemo(() => new THREE.IcosahedronGeometry(0.082, 0), []);

  const lightUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWarmLow: { value: new THREE.Color('#ffaf4c') },
      uWarmHigh: { value: new THREE.Color('#ffe5b4') },
    }),
    [],
  );

  const trunkMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: barkTextures.map,
        normalMap: barkTextures.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: barkTextures.roughnessMap,
        roughness: 0.92,
        metalness: 0.02,
      }),
    [barkTextures],
  );

  // Opaque Early-Z needle material: vertexColors multiply cleanly with per-instance setColorAt tint
  const foliageMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      normalMap: needleTextures.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: needleTextures.roughnessMap,
      roughness: 0.74,
      metalness: 0.04,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    applyAlpineSpruceSnowShader(mat, {
      cacheKey: 'alpine-spruce-needle-snow-v5',
      threshold: 0.7,
      softness: 0.2,
      coverage: 0.72,
      sparkleStrength: 0.1,
      sssStrength: 0.1,
    });
    return mat;
  }, [needleTextures]);

  // Subtle GPU-twinkling warm fairy pinpoints for inner-ring trees (fog: true keeps distant glow atmospheric)
  const lightMat = useMemo(() => {
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      toneMapped: false,
      fog: true,
    });
    mat.customProgramCacheKey = () => 'alpine-spruce-fairy-v3';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = lightUniforms.uTime;
      shader.uniforms.uWarmLow = lightUniforms.uWarmLow;
      shader.uniforms.uWarmHigh = lightUniforms.uWarmHigh;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec3 aTwinkle;
uniform float uTime;
uniform vec3 uWarmLow;
uniform vec3 uWarmHigh;
varying vec3 vSpruceBulbCol;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
float _tw = 0.5 + 0.5 * sin(uTime * aTwinkle.y + aTwinkle.x);
float _hdr = 1.25 + pow(_tw, 1.5) * 1.15;
vSpruceBulbCol = mix(uWarmLow, uWarmHigh, aTwinkle.z) * _hdr;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vSpruceBulbCol;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
diffuseColor.rgb *= vSpruceBulbCol;`,
        );
    };
    return mat;
  }, [lightUniforms]);

  // Stratified 360° placement strictly outside max camera orbit radius (~26.15m)
  const forest = useMemo(() => {
    const rand = seededRand(20261228);
    const tints = ['#ebf5ee', '#f6fff8', '#e2eff6', '#f0f7f1'];
    const all: SpruceInstance[] = [];

    const innerCount = tier === 'high' ? 18 : tier === 'medium' ? 14 : 10;
    const outerCount = tier === 'high' ? 18 : tier === 'medium' ? 14 : 8;

    const placeRing = (
      count: number,
      minR: number,
      maxR: number,
      minH: number,
      maxH: number,
      minSep: number,
      isInner: boolean,
      basePhase: number,
    ) => {
      const sectorSize = (Math.PI * 2) / count;
      for (let i = 0; i < count; i += 1) {
        const sectorCenter = basePhase + (i + 0.5) * sectorSize;
        let placed = false;
        for (let attempt = 0; attempt < 18; attempt += 1) {
          const jitter = (rand() - 0.5) * sectorSize * 0.76;
          const a = sectorCenter + jitter;
          const radius = minR + rand() * (maxR - minR);
          const x = Math.sin(a) * radius;
          const z = Math.cos(a) * radius;
          if (z > 13.0 && Math.abs(x) < 8.0) continue;
          if (all.some((p) => Math.hypot(p.x - x, p.z - z) < minSep)) continue;

          const h = minH + rand() * (maxH - minH);
          const scaleY = h / PROTO_HEIGHT;
          const widthVar = 0.96 + rand() * 0.16;
          all.push({
            x,
            y: getSnowGroundHeight(x, z),
            z,
            h,
            scaleY,
            widthVar,
            rotY: rand() * Math.PI * 2,
            variant: ((all.length + i) % 2) as 0 | 1,
            isInner,
            tint: tints[Math.floor(rand() * tints.length)],
          });
          placed = true;
          break;
        }
        if (!placed && !isInner) {
          const a = sectorCenter;
          const radius = (minR + maxR) * 0.52;
          const x = Math.sin(a) * radius;
          const z = Math.cos(a) * radius;
          if (z > 13.0 && Math.abs(x) < 8.0) continue;
          const h = (minH + maxH) * 0.5;
          all.push({
            x,
            y: getSnowGroundHeight(x, z),
            z,
            h,
            scaleY: h / PROTO_HEIGHT,
            widthVar: 0.98 + (i % 3) * 0.04,
            rotY: rand() * Math.PI * 2,
            variant: (i % 2) as 0 | 1,
            isInner,
            tint: tints[i % tints.length],
          });
        }
      }
    };

    placeRing(innerCount, 28.5, 41.0, 5.6, 8.2, 4.4, true, 0.22);
    placeRing(outerCount, 43.0, 72.0, 6.8, 10.2, 5.5, false, 0.58);

    const groupA = all.filter((t) => t.variant === 0);
    const groupB = all.filter((t) => t.variant === 1);

    const lights: Array<{ pos: [number, number, number]; phase: number; speed: number; hue: number }> = [];
    for (const tree of all) {
      if (!tree.isInner) continue;
      const proto = tree.variant === 0 ? variantA : variantB;
      const cosR = Math.cos(tree.rotY);
      const sinR = Math.sin(tree.rotY);
      const sXZ = tree.scaleY * tree.widthVar;
      for (const offset of proto.fairyOffsets) {
        const lx = offset[0] * sXZ;
        const ly = offset[1] * tree.scaleY;
        const lz = offset[2] * sXZ;
        lights.push({
          pos: [
            tree.x + lx * cosR + lz * sinR,
            tree.y + ly,
            tree.z - lx * sinR + lz * cosR,
          ],
          phase: rand() * Math.PI * 2,
          speed: 0.65 + rand() * 0.85,
          hue: rand(),
        });
      }
    }

    return { all, groupA, groupB, lights };
  }, [tier, variantA, variantB]);

  useLayoutEffect(() => {
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3();
    const color = new THREE.Color();

    if (trunksRef.current) {
      forest.all.forEach((t, i) => {
        pos.set(t.x, t.y, t.z);
        euler.set(0, t.rotY, 0);
        quat.setFromEuler(euler);
        scl.set(t.scaleY * t.widthVar, t.scaleY, t.scaleY * t.widthVar);
        mat.compose(pos, quat, scl);
        trunksRef.current!.setMatrixAt(i, mat);
      });
      trunksRef.current.count = forest.all.length;
      trunksRef.current.instanceMatrix.needsUpdate = true;
    }

    const populateVariant = (
      foliageMesh: THREE.InstancedMesh | null,
      snowMesh: THREE.InstancedMesh | null,
      items: SpruceInstance[],
    ) => {
      if (!foliageMesh || !snowMesh) return;
      items.forEach((t, i) => {
        pos.set(t.x, t.y, t.z);
        euler.set(0, t.rotY, 0);
        quat.setFromEuler(euler);
        scl.set(t.scaleY * t.widthVar, t.scaleY, t.scaleY * t.widthVar);
        mat.compose(pos, quat, scl);
        foliageMesh.setMatrixAt(i, mat);
        snowMesh.setMatrixAt(i, mat);
        color.set(t.tint);
        foliageMesh.setColorAt(i, color);
      });
      foliageMesh.count = items.length;
      snowMesh.count = items.length;
      foliageMesh.instanceMatrix.needsUpdate = true;
      snowMesh.instanceMatrix.needsUpdate = true;
      if (foliageMesh.instanceColor) {
        foliageMesh.instanceColor.needsUpdate = true;
      }
    };

    populateVariant(foliageARef.current, snowARef.current, forest.groupA);
    populateVariant(foliageBRef.current, snowBRef.current, forest.groupB);

    if (lightsRef.current) {
      const twinkleArr = new Float32Array(forest.lights.length * 3);
      quat.identity();
      scl.set(1, 1, 1);
      forest.lights.forEach((l, i) => {
        pos.set(l.pos[0], l.pos[1], l.pos[2]);
        mat.compose(pos, quat, scl);
        lightsRef.current!.setMatrixAt(i, mat);
        twinkleArr[i * 3] = l.phase;
        twinkleArr[i * 3 + 1] = l.speed;
        twinkleArr[i * 3 + 2] = l.hue;
      });
      lightsRef.current.count = forest.lights.length;
      lightsRef.current.instanceMatrix.needsUpdate = true;
      lightGeo.setAttribute('aTwinkle', new THREE.InstancedBufferAttribute(twinkleArr, 3));
    }
  }, [forest, lightGeo]);

  useFrame((_state, delta) => {
    if (reducedMotion) return;
    timeRef.current += Math.min(delta, 0.05);
    lightUniforms.uTime.value = timeRef.current;
  });

  useEffect(() => {
    return () => {
      barkTextures.dispose();
      needleTextures.dispose();
      variantA.foliageGeo.dispose();
      variantA.snowGeo.dispose();
      variantB.foliageGeo.dispose();
      variantB.snowGeo.dispose();
      trunkGeo.dispose();
      lightGeo.dispose();
      trunkMat.dispose();
      foliageMat.dispose();
      lightMat.dispose();
    };
  }, [
    barkTextures,
    needleTextures,
    variantA,
    variantB,
    trunkGeo,
    lightGeo,
    trunkMat,
    foliageMat,
    lightMat,
  ]);

  return (
    <group name="alpine-spruce-forest">
      {/* 1. Textured bark trunks */}
      <instancedMesh
        ref={trunksRef}
        args={[trunkGeo, trunkMat, forest.all.length]}
        frustumCulled={false}
      />

      {/* 2–3. Lush opaque isotropic 3D feathered spruce needle sprays (2 organic variants) */}
      <instancedMesh
        ref={foliageARef}
        args={[variantA.foliageGeo, foliageMat, Math.max(1, forest.groupA.length)]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={foliageBRef}
        args={[variantB.foliageGeo, foliageMat, Math.max(1, forest.groupB.length)]}
        frustumCulled={false}
      />

      {/* 4–5. Merged metric snow pillows nestled on outer horizontal boughs */}
      <instancedMesh
        ref={snowARef}
        args={[variantA.snowGeo, snowDriftMaterial, Math.max(1, forest.groupA.length)]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={snowBRef}
        args={[variantB.snowGeo, snowDriftMaterial, Math.max(1, forest.groupB.length)]}
        frustumCulled={false}
      />

      {/* 6. Restrained warm twinkling fairy pinpoints on inner-ring trees only */}
      {forest.lights.length > 0 && (
        <instancedMesh
          ref={lightsRef}
          args={[lightGeo, lightMat, forest.lights.length]}
          frustumCulled={false}
        />
      )}
    </group>
  );
}
