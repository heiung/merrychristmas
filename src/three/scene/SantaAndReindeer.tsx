import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getSnowGroundHeight } from './WinterEnvironment';

export interface SantaAndReindeerProps {
  enableShadows: boolean;
  reducedMotion: boolean;
  snowDriftGeometry: THREE.BufferGeometry;
  snowDriftMaterial: THREE.MeshStandardMaterial;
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

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepped = parts.map(prepForMerge);
  const merged = mergeGeometries(prepped, false);
  prepped.forEach((g) => g.dispose());
  if (!merged) {
    throw new Error('Failed to merge Santa/Reindeer geometry parts');
  }
  merged.computeBoundingSphere();
  return merged;
}

function place(
  geo: THREE.BufferGeometry,
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
  scl: [number, number, number] = [1, 1, 1],
): THREE.BufferGeometry {
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
    new THREE.Vector3(scl[0], scl[1], scl[2]),
  );
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Generates a smooth closed-end tapered tube along a 3D curve using Frenet-like
 * parallel transport frames so antlers, legs, sleeves, necks, and hat tails
 * never twist or flatten.
 */
function buildTaperedTube(
  points: THREE.Vector3[],
  tubularSegments: number,
  radialSegments: number,
  radiusAt: (t: number) => number,
  capEnds = true,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const vertices: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i += 1) {
    const t = i / tubularSegments;
    curve.getPointAt(t, p);
    const r = Math.max(0.002, radiusAt(t));
    const N = frames.normals[i];
    const B = frames.binormals[i];

    for (let j = 0; j <= radialSegments; j += 1) {
      const ang = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(ang);
      const cos = Math.cos(ang);
      v.set(
        p.x + r * (cos * N.x + sin * B.x),
        p.y + r * (cos * N.y + sin * B.y),
        p.z + r * (cos * N.z + sin * B.z),
      );
      vertices.push(v.x, v.y, v.z);
      uvs.push(j / radialSegments, t);
    }
  }

  const rowStride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i += 1) {
    for (let j = 0; j < radialSegments; j += 1) {
      const a = i * rowStride + j;
      const b = (i + 1) * rowStride + j;
      const c = (i + 1) * rowStride + j + 1;
      const d = i * rowStride + j + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  if (capEnds) {
    // Start cap
    const p0 = curve.getPointAt(0);
    const startCenter = vertices.length / 3;
    vertices.push(p0.x, p0.y, p0.z);
    uvs.push(0.5, 0);
    for (let j = 0; j < radialSegments; j += 1) {
      indices.push(startCenter, j + 1, j);
    }
    // End cap
    const p1 = curve.getPointAt(1);
    const endCenter = vertices.length / 3;
    vertices.push(p1.x, p1.y, p1.z);
    uvs.push(0.5, 1);
    const lastRow = tubularSegments * rowStride;
    for (let j = 0; j < radialSegments; j += 1) {
      indices.push(endCenter, lastRow + j, lastRow + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWavyFurRing(
  majorR: number,
  tubeR: number,
  waveAmp: number,
  waveFreq: number,
  radialSegs = 12,
  tubularSegs = 32,
): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(majorR, tubeR, radialSegs, tubularSegs);
  geo.rotateX(Math.PI / 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const puff = 1 + Math.sin(ang * waveFreq) * waveAmp + Math.cos(ang * (waveFreq - 2) + 1.1) * waveAmp * 0.5;
    pos.setXYZ(i, x * puff, y * (0.95 + Math.cos(ang * (waveFreq + 1)) * 0.14), z * puff);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildSantaStaticGeometries() {
  // ---- Static red velvet parts (coat + right arm holding sack) ----
  const coatProfile = [
    new THREE.Vector2(0.0, 0.25),
    new THREE.Vector2(0.355, 0.255),
    new THREE.Vector2(0.37, 0.34),
    new THREE.Vector2(0.375, 0.48),
    new THREE.Vector2(0.388, 0.65),
    new THREE.Vector2(0.378, 0.8),
    new THREE.Vector2(0.342, 0.94),
    new THREE.Vector2(0.285, 1.08),
    new THREE.Vector2(0.155, 1.16),
    new THREE.Vector2(0.0, 1.16),
  ];
  const coatGeo = new THREE.LatheGeometry(coatProfile, 28);
  const cPos = coatGeo.getAttribute('position');
  for (let i = 0; i < cPos.count; i += 1) {
    const x = cPos.getX(i);
    const y = cPos.getY(i);
    const z = cPos.getZ(i);
    // Gentle jolly belly bulge forward
    if (z > 0 && y > 0.36 && y < 0.98) {
      const bellyT = Math.sin(((y - 0.36) / 0.62) * Math.PI);
      const frontT = Math.min(1, z / 0.34);
      cPos.setZ(i, z + bellyT * frontT * 0.068);
    }
    cPos.setX(i, x * 1.02);
  }
  coatGeo.computeVertexNormals();

  // Right arm reaching down to steady the sack neck (shifted forward to match sack)
  const rightArmGeo = buildTaperedTube(
    [
      new THREE.Vector3(-0.25, 1.05, 0.02),
      new THREE.Vector3(-0.37, 0.92, 0.04),
      new THREE.Vector3(-0.425, 0.72, 0.02),
    ],
    14,
    12,
    (t) => 0.088 - t * 0.022,
  );

  // ---- Static faux fur trims (coat hem, front placket, capelet, boot cuffs, right wrist cuff, beard, brows, mustache) ----
  const furParts: THREE.BufferGeometry[] = [];
  const hemRing = buildWavyFurRing(0.362, 0.052, 0.04, 10);
  place(hemRing, [0, 0.275, 0.012], [0, 0, 0], [1.02, 1.0, 1.05]);
  furParts.push(hemRing);

  const placket = buildTaperedTube(
    [
      new THREE.Vector3(0, 0.28, 0.395),
      new THREE.Vector3(0, 0.56, 0.468),
      new THREE.Vector3(0, 0.79, 0.462),
      new THREE.Vector3(0, 1.01, 0.368),
      new THREE.Vector3(0, 1.13, 0.22),
    ],
    18,
    12,
    () => 0.048,
  );
  furParts.push(placket);

  // Plush shoulder capelet (sits cleanly proud over coat shoulders with zero z-fighting)
  const capeProfile = [
    new THREE.Vector2(0.145, 1.19),
    new THREE.Vector2(0.265, 1.145),
    new THREE.Vector2(0.365, 1.06),
    new THREE.Vector2(0.36, 1.012),
    new THREE.Vector2(0.215, 1.072),
    new THREE.Vector2(0.14, 1.15),
  ];
  const capeGeo = new THREE.LatheGeometry(capeProfile, 28);
  const cpPos = capeGeo.getAttribute('position');
  for (let i = 0; i < cpPos.count; i += 1) {
    const x = cpPos.getX(i);
    const y = cpPos.getY(i);
    const z = cpPos.getZ(i);
    const ang = Math.atan2(z, x);
    cpPos.setY(i, y + Math.sin(ang * 8) * 0.01);
    cpPos.setX(i, x * 1.05);
  }
  capeGeo.computeVertexNormals();
  furParts.push(capeGeo);

  // Boot cuffs
  for (const sx of [-0.115, 0.115]) {
    const cuff = buildWavyFurRing(0.09, 0.028, 0.08, 7, 9, 18);
    place(cuff, [sx, 0.27, 0]);
    furParts.push(cuff);
  }

  // Right wrist cuff
  const rightCuff = buildWavyFurRing(0.072, 0.026, 0.09, 7, 9, 16);
  place(rightCuff, [-0.425, 0.72, 0.02], [0.2, 0, -0.25]);
  furParts.push(rightCuff);

  // Flowing sculpted multi-layered Santa beard (starts below nose & mustache so face & glasses show crisply)
  const beardMain = new THREE.SphereGeometry(0.132, 20, 16);
  const bPos = beardMain.getAttribute('position');
  for (let i = 0; i < bPos.count; i += 1) {
    const x = bPos.getX(i);
    const y = bPos.getY(i);
    const z = bPos.getZ(i);
    const tDown = Math.max(0, Math.min(1, (0.132 - y) / 0.264));
    const taper = 1 - Math.pow(tDown, 1.35) * 0.62;
    const ripple = 1 + Math.sin(x * 26) * 0.06 * tDown;
    bPos.setXYZ(
      i,
      x * taper * 1.08 * ripple,
      y * 1.18 - tDown * 0.055,
      z * 0.66 + tDown * 0.04,
    );
  }
  beardMain.computeVertexNormals();
  place(beardMain, [0, 1.105, 0.165], [0.2, 0, 0]);
  furParts.push(beardMain);

  // Sidebeard curls & fuller cheek tufts
  for (const side of [-1, 1]) {
    furParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(side * 0.132, 1.29, 0.088),
          new THREE.Vector3(side * 0.145, 1.18, 0.145),
          new THREE.Vector3(side * 0.09, 1.035, 0.195),
          new THREE.Vector3(side * 0.03, 0.94, 0.21),
        ],
        12,
        10,
        (t) => 0.048 * (1 - t * 0.54),
      ),
    );
    // Curved handlebar mustache sitting cleanly under the rosy nose
    furParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(side * 0.008, 1.274, 0.188),
          new THREE.Vector3(side * 0.056, 1.264, 0.182),
          new THREE.Vector3(side * 0.106, 1.278, 0.142),
        ],
        10,
        9,
        (t) => 0.022 * (1 - t * 0.56),
      ),
    );
    // Bushy white eyebrows
    furParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(side * 0.024, 1.404, 0.158),
          new THREE.Vector3(side * 0.058, 1.418, 0.156),
          new THREE.Vector3(side * 0.09, 1.402, 0.138),
        ],
        8,
        8,
        (t) => 0.014 * Math.sin(t * Math.PI * 0.85 + 0.25),
      ),
    );
  }

  // ---- Leather parts (boots, belt, right mitten) ----
  const leatherParts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.115, 0.115]) {
    const shaft = new THREE.CylinderGeometry(0.088, 0.082, 0.25, 14);
    place(shaft, [sx, 0.14, 0]);
    leatherParts.push(shaft);

    const foot = new THREE.SphereGeometry(0.092, 14, 10);
    place(foot, [sx, 0.055, 0.058], [0, 0, 0], [0.95, 0.62, 1.45]);
    leatherParts.push(foot);
  }

  const belt = new THREE.TorusGeometry(0.365, 0.044, 12, 32);
  belt.rotateX(Math.PI / 2 + 0.06);
  place(belt, [0, 0.775, 0.032], [0, 0, 0], [1.03, 1.0, 1.1]);
  leatherParts.push(belt);

  // Right mitten gripping sack neck (positioned slightly forward so sack displays clearly)
  const rMitten = new THREE.SphereGeometry(0.06, 12, 10);
  place(rMitten, [-0.435, 0.645, 0.03], [0.25, 0, -0.2], [0.95, 1.18, 0.9]);
  leatherParts.push(rMitten);

  // ---- Antique gold parts (bold belt buckle + spectacles + sack tie cord) ----
  const goldParts: THREE.BufferGeometry[] = [];
  const bw = 0.14;
  const bh = 0.115;
  const bt = 0.028;
  const bd = 0.036;
  const bz = 0.472;
  goldParts.push(place(new THREE.BoxGeometry(bw, bt, bd), [0, 0.765 + bh * 0.5, bz]));
  goldParts.push(place(new THREE.BoxGeometry(bw, bt, bd), [0, 0.765 - bh * 0.5, bz]));
  goldParts.push(place(new THREE.BoxGeometry(bt, bh, bd), [-bw * 0.5, 0.765, bz]));
  goldParts.push(place(new THREE.BoxGeometry(bt, bh, bd), [bw * 0.5, 0.765, bz]));
  goldParts.push(place(new THREE.BoxGeometry(0.052, 0.018, 0.024), [0.022, 0.765, bz + 0.014]));

  for (const sx of [-0.056, 0.056]) {
    const lensRing = new THREE.TorusGeometry(0.034, 0.0046, 8, 18);
    place(lensRing, [sx, 1.362, 0.174]);
    goldParts.push(lensRing);
  }
  const bridge = new THREE.CylinderGeometry(0.0045, 0.0045, 0.044, 6);
  place(bridge, [0, 1.365, 0.18], [0, 0, Math.PI / 2]);
  goldParts.push(bridge);

  // Sack gold cord tie & dangling tassels
  const sackCord = new THREE.TorusGeometry(0.112, 0.014, 8, 20);
  sackCord.rotateX(Math.PI / 2);
  place(sackCord, [-0.46, 0.615, 0.04]);
  goldParts.push(sackCord);
  goldParts.push(place(new THREE.SphereGeometry(0.02, 8, 6), [-0.35, 0.56, 0.08]));
  goldParts.push(place(new THREE.SphereGeometry(0.02, 8, 6), [-0.38, 0.535, 0.105]));

  // ---- Skin parts (head) ----
  const head = new THREE.SphereGeometry(0.165, 22, 18);
  place(head, [0, 1.325, 0.025], [0, 0, 0], [0.97, 1.04, 0.98]);

  // Rosy cheeks & prominent plump rosy nose right above mustache
  const cheekParts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.088, 0.088]) {
    cheekParts.push(place(new THREE.SphereGeometry(0.034, 12, 10), [sx, 1.312, 0.144], [0, 0, 0], [1.1, 0.82, 0.65]));
  }
  cheekParts.push(place(new THREE.SphereGeometry(0.036, 14, 10), [0, 1.324, 0.195], [0, 0, 0], [1.06, 0.96, 1.04]));

  // Eyes & catchlights
  const eyeParts: THREE.BufferGeometry[] = [];
  const catchParts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.056, 0.056]) {
    eyeParts.push(place(new THREE.SphereGeometry(0.021, 10, 8), [sx, 1.362, 0.156]));
    catchParts.push(place(new THREE.SphereGeometry(0.0062, 6, 5), [sx + 0.007, 1.37, 0.173]));
  }

  // ---- Drooping Santa hat (origin at head crown [0, 1.44, 0.01] for gentle sway) ----
  const hatVelvet = buildTaperedTube(
    [
      new THREE.Vector3(0, 0.0, 0.0),
      new THREE.Vector3(-0.02, 0.14, -0.02),
      new THREE.Vector3(-0.08, 0.24, -0.06),
      new THREE.Vector3(-0.19, 0.20, -0.095),
      new THREE.Vector3(-0.24, 0.01, -0.105),
      new THREE.Vector3(-0.255, -0.12, -0.105),
    ],
    22,
    16,
    (t) => Math.max(0.018, 0.162 * Math.pow(1 - t, 0.82) + 0.014 * Math.sin(t * Math.PI)),
  );
  const hatFurParts: THREE.BufferGeometry[] = [];
  const hatBrim = buildWavyFurRing(0.162, 0.044, 0.055, 9, 11, 28);
  place(hatBrim, [0, 0.0, 0.004], [-0.14, 0, 0], [1.0, 1.0, 1.04]);
  hatFurParts.push(hatBrim);
  hatFurParts.push(place(new THREE.SphereGeometry(0.056, 14, 12), [-0.26, -0.145, -0.105]));

  // ---- Waving left arm (origin at shoulder joint [0.27, 1.07, 0.02]) ----
  const waveSleeve = buildTaperedTube(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.13, 0.05, 0.03),
      new THREE.Vector3(0.24, 0.22, 0.08),
      new THREE.Vector3(0.28, 0.36, 0.1),
    ],
    14,
    12,
    (t) => 0.088 - t * 0.022,
  );
  const waveCuff = buildWavyFurRing(0.072, 0.026, 0.08, 7, 9, 16);
  place(waveCuff, [0.275, 0.35, 0.098], [0.12, 0, -0.2]);
  const waveMittenParts: THREE.BufferGeometry[] = [];
  waveMittenParts.push(place(new THREE.SphereGeometry(0.06, 12, 10), [0.295, 0.425, 0.105], [0, 0, -0.15], [0.95, 1.2, 0.85]));
  waveMittenParts.push(place(new THREE.SphereGeometry(0.027, 8, 6), [0.238, 0.41, 0.13], [0, 0, 0.65], [1.2, 0.85, 0.85]));

  // ---- Bulging velvet gift sack + peeking gifts & mini candy cane ----
  const sackProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.22, 0.0),
    new THREE.Vector2(0.295, 0.12),
    new THREE.Vector2(0.32, 0.29),
    new THREE.Vector2(0.285, 0.45),
    new THREE.Vector2(0.195, 0.56),
    new THREE.Vector2(0.105, 0.62),
    new THREE.Vector2(0.155, 0.72),
    new THREE.Vector2(0.185, 0.78),
    new THREE.Vector2(0.11, 0.73),
    new THREE.Vector2(0.0, 0.62),
  ];
  const sackGeo = new THREE.LatheGeometry(sackProfile, 24);
  const skPos = sackGeo.getAttribute('position');
  for (let i = 0; i < skPos.count; i += 1) {
    const x = skPos.getX(i);
    const y = skPos.getY(i);
    const z = skPos.getZ(i);
    const ang = Math.atan2(z, x);
    if (y > 0.62) {
      const ruffle = 1 + Math.sin(ang * 7) * 0.13;
      skPos.setXYZ(i, x * ruffle, y, z * ruffle);
    } else {
      const lump = 1 + Math.sin(ang * 3 + y * 5) * 0.06;
      skPos.setXYZ(i, x * lump, y, z * lump * 0.94);
    }
  }
  sackGeo.computeVertexNormals();
  place(sackGeo, [-0.46, 0, 0.04]);

  const peekingGreenGift = place(new THREE.BoxGeometry(0.14, 0.16, 0.12), [-0.51, 0.74, 0.05], [0.22, 0.35, -0.25]);
  const peekingNavyGift = place(new THREE.BoxGeometry(0.12, 0.13, 0.11), [-0.4, 0.73, 0.0], [-0.15, -0.4, 0.28]);
  const peekingRibbonParts: THREE.BufferGeometry[] = [
    place(new THREE.BoxGeometry(0.145, 0.165, 0.025), [-0.51, 0.74, 0.05], [0.22, 0.35, -0.25]),
    place(new THREE.BoxGeometry(0.025, 0.165, 0.125), [-0.51, 0.74, 0.05], [0.22, 0.35, -0.25]),
    place(new THREE.BoxGeometry(0.125, 0.135, 0.022), [-0.4, 0.73, 0.0], [-0.15, -0.4, 0.28]),
  ];
  const candyCaneGeo = buildTaperedTube(
    [
      new THREE.Vector3(-0.43, 0.68, 0.09),
      new THREE.Vector3(-0.39, 0.85, 0.11),
      new THREE.Vector3(-0.36, 0.92, 0.12),
      new THREE.Vector3(-0.31, 0.92, 0.12),
      new THREE.Vector3(-0.295, 0.86, 0.12),
    ],
    14,
    8,
    () => 0.015,
  );

  return {
    velvetGeo: mergeParts([coatGeo, rightArmGeo]),
    furGeo: mergeParts(furParts),
    leatherGeo: mergeParts(leatherParts),
    goldGeo: mergeParts([...goldParts, ...peekingRibbonParts]),
    skinGeo: prepForMerge(head),
    cheekGeo: mergeParts(cheekParts),
    eyeGeo: mergeParts(eyeParts),
    catchGeo: mergeParts(catchParts),
    hatVelvetGeo: prepForMerge(hatVelvet),
    hatFurGeo: mergeParts(hatFurParts),
    waveSleeveGeo: prepForMerge(waveSleeve),
    waveCuffGeo: prepForMerge(waveCuff),
    waveMittenGeo: mergeParts(waveMittenParts),
    sackGeo: prepForMerge(sackGeo),
    peekingGreenGiftGeo: prepForMerge(peekingGreenGift),
    peekingNavyGiftGeo: prepForMerge(peekingNavyGift),
    candyCaneGeo: prepForMerge(candyCaneGeo),
  };
}

function buildReindeerGeometries() {
  const coatParts: THREE.BufferGeometry[] = [];
  const creamParts: THREE.BufferGeometry[] = [];
  const hoofParts: THREE.BufferGeometry[] = [];
  const saddleParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];
  const bellParts: THREE.BufferGeometry[] = [];

  // Smooth horizontal torso via LatheGeometry rotated along +Z (z = -0.68..+0.66)
  const torsoProfile = [
    new THREE.Vector2(0.0, -0.68),
    new THREE.Vector2(0.16, -0.63),
    new THREE.Vector2(0.25, -0.45),
    new THREE.Vector2(0.265, -0.22),
    new THREE.Vector2(0.242, 0.04),
    new THREE.Vector2(0.275, 0.34),
    new THREE.Vector2(0.285, 0.5),
    new THREE.Vector2(0.2, 0.62),
    new THREE.Vector2(0.0, 0.67),
  ];
  const torso = new THREE.LatheGeometry(torsoProfile, 24);
  torso.rotateX(Math.PI / 2);
  place(torso, [0, 1.03, 0], [0, 0, 0], [0.92, 1.04, 1.0]);
  coatParts.push(torso);

  // Curved graceful neck rising up to head socket [0, 1.56, 0.72]
  coatParts.push(
    buildTaperedTube(
      [
        new THREE.Vector3(0, 1.08, 0.44),
        new THREE.Vector3(0, 1.32, 0.59),
        new THREE.Vector3(0, 1.56, 0.72),
      ],
      14,
      16,
      (t) => 0.215 * (1 - t * 0.46),
    ),
  );

  // Cream chest ruff, pale underbelly, and upturned tail underside
  const ruff = new THREE.SphereGeometry(0.195, 16, 12);
  place(ruff, [0, 1.15, 0.58], [0.42, 0, 0], [0.78, 1.38, 0.68]);
  creamParts.push(ruff);
  creamParts.push(
    buildTaperedTube(
      [
        new THREE.Vector3(0, 1.04, 0.67),
        new THREE.Vector3(0, 1.26, 0.695),
        new THREE.Vector3(0, 1.44, 0.745),
      ],
      10,
      12,
      (t) => 0.088 * (1 - t * 0.35),
    ),
  );
  const bellyPatch = new THREE.SphereGeometry(0.22, 14, 10);
  place(bellyPatch, [0, 0.85, 0.05], [0, 0, 0], [0.72, 0.42, 1.8]);
  creamParts.push(bellyPatch);

  // Short upturned tail (brown top, cream underside)
  coatParts.push(
    buildTaperedTube(
      [
        new THREE.Vector3(0, 1.12, -0.62),
        new THREE.Vector3(0, 1.17, -0.73),
        new THREE.Vector3(0, 1.24, -0.76),
      ],
      8,
      8,
      (t) => 0.065 * (1 - t * 0.55),
    ),
  );
  const tailCream = new THREE.SphereGeometry(0.052, 8, 6);
  place(tailCream, [0, 1.15, -0.72], [0.4, 0, 0], [0.85, 1.2, 0.7]);
  creamParts.push(tailCream);

  // 4 Articulated graceful legs in natural contrapposto stance (hooves grounded at y = 0)
  const frontLegs: Array<{ x: number; zOff: number }> = [
    { x: 0.165, zOff: 0.03 },
    { x: -0.165, zOff: -0.05 },
  ];
  for (const leg of frontLegs) {
    coatParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(leg.x * 0.92, 1.04, 0.4 + leg.zOff),
          new THREE.Vector3(leg.x, 0.72, 0.35 + leg.zOff),
          new THREE.Vector3(leg.x, 0.44, 0.4 + leg.zOff),
          new THREE.Vector3(leg.x, 0.15, 0.39 + leg.zOff),
          new THREE.Vector3(leg.x, 0.075, 0.42 + leg.zOff),
        ],
        16,
        10,
        (t) => 0.088 * (1 - t * 0.56) + (t > 0.52 && t < 0.65 ? 0.01 : 0),
      ),
    );
    hoofParts.push(place(new THREE.CylinderGeometry(0.036, 0.048, 0.08, 10), [leg.x, 0.04, 0.43 + leg.zOff]));
  }

  const rearLegs: Array<{ x: number; zOff: number }> = [
    { x: 0.172, zOff: 0.04 },
    { x: -0.172, zOff: -0.04 },
  ];
  for (const leg of rearLegs) {
    coatParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(leg.x * 0.94, 1.06, -0.42 + leg.zOff),
          new THREE.Vector3(leg.x, 0.76, -0.36 + leg.zOff),
          new THREE.Vector3(leg.x, 0.46, -0.58 + leg.zOff),
          new THREE.Vector3(leg.x, 0.16, -0.52 + leg.zOff),
          new THREE.Vector3(leg.x, 0.075, -0.48 + leg.zOff),
        ],
        18,
        10,
        (t) => 0.112 * (1 - t * 0.64) + (t > 0.48 && t < 0.6 ? 0.012 : 0),
      ),
    );
    hoofParts.push(place(new THREE.CylinderGeometry(0.038, 0.05, 0.08, 10), [leg.x, 0.04, -0.47 + leg.zOff]));
  }

  // Draped crimson velvet saddle blanket with aligned gold border trim hugging the top torso arch
  const saddleThetaHalf = Math.PI * 0.48;
  const saddleArch = new THREE.CylinderGeometry(
    0.278,
    0.278,
    0.52,
    24,
    1,
    true,
    -saddleThetaHalf,
    saddleThetaHalf * 2,
  );
  // rotateX(-PI/2) maps cylinder axis Y -> -Z/+Z (spine) and theta=0 (+Z) -> +Y (top of back)
  saddleArch.rotateX(-Math.PI / 2);
  place(saddleArch, [0, 1.055, -0.02], [0, 0, 0], [0.96, 1.04, 1.0]);
  saddleParts.push(saddleArch);

  // Front & rear gold edge arcs matching the exact blanket span
  for (const sz of [-0.28, 0.24]) {
    const band = new THREE.TorusGeometry(0.278, 0.016, 8, 24, saddleThetaHalf * 2);
    band.rotateZ(Math.PI * 0.5 - saddleThetaHalf);
    place(band, [0, 1.055, sz], [0, 0, 0], [0.965, 1.045, 1.0]);
    trimParts.push(band);
  }
  // Straight gold side trim bars aligned flush along the bottom flank edges of saddleArch
  const sideEdgeX = Math.sin(saddleThetaHalf) * 0.278 * 0.965;
  const sideEdgeY = 1.055 + Math.cos(saddleThetaHalf) * 0.278 * 1.045;
  for (const sx of [-1, 1]) {
    trimParts.push(
      place(new THREE.BoxGeometry(0.022, 0.026, 0.535), [sx * sideEdgeX, sideEdgeY, -0.02], [0, 0, 0]),
    );
  }

  // Snug leather neck collar oriented perpendicular to exact neck spline tangent at t ≈ 0.5
  const collarCenter = new THREE.Vector3(0, 1.325, 0.592);
  const neckTangent = new THREE.Vector3(0, 1.56 - 1.08, 0.72 - 0.44).normalize();
  const collarQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), neckTangent);
  const collarR = 0.156;
  const collar = new THREE.TorusGeometry(collarR, 0.022, 10, 26);
  collar.applyQuaternion(collarQuat);
  collar.translate(collarCenter.x, collarCenter.y, collarCenter.z);
  hoofParts.push(collar);

  // 5 gleaming antique-gold jingle bells mounted flush along the front arc of the rotated collar
  const bellLocal = new THREE.Vector3();
  for (const ang of [-1.02, -0.5, 0, 0.5, 1.02]) {
    bellLocal.set(Math.sin(ang) * (collarR + 0.015), -Math.cos(ang) * (collarR + 0.015), 0.012);
    bellLocal.applyQuaternion(collarQuat).add(collarCenter);
    bellParts.push(place(new THREE.SphereGeometry(0.028, 10, 8), [bellLocal.x, bellLocal.y, bellLocal.z]));
  }

  // ---- Head group geometry (origin strictly at top of neck [0, 1.56, 0.72]) ----
  const headCoatParts: THREE.BufferGeometry[] = [];
  const headCreamParts: THREE.BufferGeometry[] = [];
  const innerEarParts: THREE.BufferGeometry[] = [];
  const eyeParts: THREE.BufferGeometry[] = [];
  const catchParts: THREE.BufferGeometry[] = [];
  const antlerParts: THREE.BufferGeometry[] = [];

  const cranium = new THREE.SphereGeometry(0.132, 18, 14);
  place(cranium, [0, -0.004, 0.025], [0, 0, 0], [0.88, 0.92, 1.15]);
  headCoatParts.push(cranium);

  // Tapered graceful deer snout
  headCoatParts.push(
    buildTaperedTube(
      [
        new THREE.Vector3(0, -0.005, 0.09),
        new THREE.Vector3(0, -0.042, 0.23),
        new THREE.Vector3(0, -0.072, 0.345),
      ],
      12,
      14,
      (t) => 0.105 * (1 - t * 0.5),
    ),
  );
  // Subtle cream chin/under-muzzle contour tucked smoothly along snout slope
  const chinPatch = new THREE.SphereGeometry(0.06, 12, 10);
  place(chinPatch, [0, -0.064, 0.205], [0.24, 0, 0], [0.68, 0.36, 1.38]);
  headCreamParts.push(chinPatch);

  for (const side of [-1, 1]) {
    // Leaf-shaped outer & inner ears
    const ear = new THREE.SphereGeometry(0.078, 12, 8);
    place(ear, [side * 0.125, 0.105, -0.035], [0.22, -side * 0.26, -side * 0.85], [0.5, 1.48, 0.36]);
    headCoatParts.push(ear);
    const inEar = new THREE.SphereGeometry(0.056, 10, 6);
    place(inEar, [side * 0.128, 0.105, -0.016], [0.22, -side * 0.26, -side * 0.85], [0.36, 1.25, 0.16]);
    innerEarParts.push(inEar);

    // Glossy eyes + crisp catchlights
    eyeParts.push(place(new THREE.SphereGeometry(0.022, 10, 8), [side * 0.088, 0.025, 0.105]));
    catchParts.push(place(new THREE.SphereGeometry(0.0065, 6, 5), [side * 0.095, 0.033, 0.122]));

    // Branching multi-tine antlers sweeping gracefully back, wide, and tall
    antlerParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(side * 0.055, 0.11, 0.01),
          new THREE.Vector3(side * 0.15, 0.24, -0.04),
          new THREE.Vector3(side * 0.26, 0.42, -0.09),
          new THREE.Vector3(side * 0.24, 0.62, -0.02),
        ],
        18,
        8,
        (t) => 0.024 * (1 - t * 0.65),
      ),
    );
    // Brow tine forward
    antlerParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(side * 0.115, 0.19, -0.02),
          new THREE.Vector3(side * 0.135, 0.25, 0.12),
          new THREE.Vector3(side * 0.11, 0.34, 0.19),
        ],
        10,
        7,
        (t) => 0.015 * (1 - t * 0.62),
      ),
    );
    // Mid forward-upward tine
    antlerParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(side * 0.215, 0.34, -0.07),
          new THREE.Vector3(side * 0.3, 0.45, 0.03),
          new THREE.Vector3(side * 0.28, 0.56, 0.09),
        ],
        10,
        7,
        (t) => 0.014 * (1 - t * 0.62),
      ),
    );
    // Crown back-upward tine
    antlerParts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(side * 0.255, 0.46, -0.075),
          new THREE.Vector3(side * 0.36, 0.56, -0.1),
          new THREE.Vector3(side * 0.38, 0.66, -0.06),
        ],
        10,
        7,
        (t) => 0.013 * (1 - t * 0.65),
      ),
    );
  }

  return {
    coatGeo: mergeParts(coatParts),
    creamGeo: mergeParts(creamParts),
    hoofGeo: mergeParts(hoofParts),
    saddleGeo: mergeParts(saddleParts),
    trimGeo: mergeParts(trimParts),
    bellGeo: mergeParts(bellParts),
    headCoatGeo: mergeParts(headCoatParts),
    headCreamGeo: mergeParts(headCreamParts),
    innerEarGeo: mergeParts(innerEarParts),
    eyeGeo: mergeParts(eyeParts),
    catchGeo: mergeParts(catchParts),
    antlerGeo: mergeParts(antlerParts),
  };
}

function buildMiniCandyCaneStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f6efe4';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#b91b2c';
    for (let y = -64; y < 128; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(64, y + 24);
      ctx.lineTo(64, y + 32);
      ctx.lineTo(0, y + 8);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.needsUpdate = true;
  return tex;
}

function buildRudolphGlowTexture(): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const h = size / 2;
    const grad = ctx.createRadialGradient(h, h, 2, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 68, 72, 0.85)');
    grad.addColorStop(0.32, 'rgba(255, 38, 48, 0.42)');
    grad.addColorStop(0.68, 'rgba(255, 22, 32, 0.1)');
    grad.addColorStop(1.0, 'rgba(255, 16, 24, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Adds a sculpted 3D Santa Claus (with gift sack), Rudolph the Reindeer
 * (glowing ruby nose), and a companion reindeer right beside the hero tree.
 */
export function SantaAndReindeer({
  enableShadows,
  reducedMotion,
  snowDriftGeometry,
  snowDriftMaterial,
}: SantaAndReindeerProps) {
  const upperTorsoRef = useRef<THREE.Group>(null);
  const wavingArmRef = useRef<THREE.Group>(null);
  const hatPivotRef = useRef<THREE.Group>(null);
  const rudolphHeadRef = useRef<THREE.Group>(null);
  const companionHeadRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);

  const candyTex = useMemo(() => buildMiniCandyCaneStripeTexture(), []);
  const rudolphGlowTex = useMemo(() => buildRudolphGlowTexture(), []);
  const santaGeos = useMemo(() => buildSantaStaticGeometries(), []);
  const deerGeos = useMemo(() => buildReindeerGeometries(), []);

  const mats = useMemo(
    () => ({
      velvetCrimson: new THREE.MeshPhysicalMaterial({
        color: '#a31524',
        roughness: 0.82,
        metalness: 0.04,
        sheen: 0.85,
        sheenRoughness: 0.65,
        sheenColor: new THREE.Color('#e64958'),
        side: THREE.DoubleSide,
      }),
      fauxFur: new THREE.MeshPhysicalMaterial({
        color: '#f4efe7',
        roughness: 0.92,
        metalness: 0.01,
        sheen: 0.65,
        sheenRoughness: 0.85,
        sheenColor: new THREE.Color('#ffffff'),
      }),
      leather: new THREE.MeshStandardMaterial({
        color: '#1b1619',
        roughness: 0.36,
        metalness: 0.14,
      }),
      gold: new THREE.MeshStandardMaterial({
        color: '#e2b556',
        roughness: 0.24,
        metalness: 0.88,
      }),
      skin: new THREE.MeshStandardMaterial({
        color: '#f0bfa0',
        roughness: 0.68,
        metalness: 0.02,
      }),
      cheek: new THREE.MeshStandardMaterial({
        color: '#de8176',
        roughness: 0.72,
        metalness: 0.01,
      }),
      eye: new THREE.MeshStandardMaterial({
        color: '#141013',
        roughness: 0.12,
        metalness: 0.1,
      }),
      catchlight: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      sack: new THREE.MeshPhysicalMaterial({
        color: '#6b1826',
        roughness: 0.88,
        metalness: 0.02,
        sheen: 0.45,
        sheenColor: new THREE.Color('#a63848'),
      }),
      giftGreen: new THREE.MeshStandardMaterial({ color: '#1b5139', roughness: 0.52 }),
      giftNavy: new THREE.MeshStandardMaterial({ color: '#193158', roughness: 0.52 }),
      candyCane: new THREE.MeshStandardMaterial({ map: candyTex, roughness: 0.28, metalness: 0.05 }),
      reindeerCoat: new THREE.MeshPhysicalMaterial({
        color: '#7d4f30',
        roughness: 0.84,
        metalness: 0.02,
        sheen: 0.6,
        sheenRoughness: 0.78,
        sheenColor: new THREE.Color('#ba8860'),
      }),
      reindeerCream: new THREE.MeshPhysicalMaterial({
        color: '#e9dcc6',
        roughness: 0.88,
        metalness: 0.01,
        sheen: 0.5,
        sheenColor: new THREE.Color('#fff8ec'),
      }),
      reindeerInnerEar: new THREE.MeshStandardMaterial({ color: '#b57b66', roughness: 0.85 }),
      hoof: new THREE.MeshStandardMaterial({ color: '#241914', roughness: 0.42, metalness: 0.08 }),
      antler: new THREE.MeshStandardMaterial({ color: '#cbb99e', roughness: 0.7, metalness: 0.04 }),
      rudolphNose: new THREE.MeshStandardMaterial({
        color: '#ff1e28',
        emissive: '#ff1822',
        emissiveIntensity: 2.35,
        roughness: 0.18,
        metalness: 0.05,
        toneMapped: false,
      }),
      rudolphHalo: new THREE.SpriteMaterial({
        map: rudolphGlowTex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    }),
    [candyTex, rudolphGlowTex],
  );

  // Clean courtyard placements avoiding tree boughs, gifts, right lantern (3.55, 2.55), and rear fence (r~8.8)
  const positions = useMemo(
    () => ({
      santa: [3.16, getSnowGroundHeight(3.16, 0.82) - 0.025, 0.82] as [number, number, number],
      rudolph: [5.32, getSnowGroundHeight(5.32, 0.58) - 0.02, 0.58] as [number, number, number],
      companion: [6.08, getSnowGroundHeight(6.08, -0.6) - 0.02, -0.6] as [number, number, number],
    }),
    [],
  );

  useFrame((_state, delta) => {
    if (reducedMotion) return;
    timeRef.current += Math.min(delta, 0.05);
    const t = timeRef.current;

    if (upperTorsoRef.current) {
      upperTorsoRef.current.position.y = Math.sin(t * 1.4) * 0.008;
    }
    if (wavingArmRef.current) {
      wavingArmRef.current.rotation.z = Math.sin(t * 2.2) * 0.14;
    }
    if (hatPivotRef.current) {
      hatPivotRef.current.rotation.z = Math.sin(t * 1.6 + 0.6) * 0.04;
    }
    if (rudolphHeadRef.current) {
      rudolphHeadRef.current.rotation.y = Math.sin(t * 0.75) * 0.14;
      rudolphHeadRef.current.rotation.x = Math.sin(t * 1.15 + 0.4) * 0.045;
    }
    if (companionHeadRef.current) {
      companionHeadRef.current.rotation.y = Math.sin(t * 0.55 + 2.1) * 0.12;
      companionHeadRef.current.rotation.x = Math.sin(t * 0.9 + 1.3) * 0.04;
    }
    mats.rudolphNose.emissiveIntensity = 2.35 + Math.sin(t * 2.4) * 0.32;
    mats.rudolphHalo.opacity = 0.72 + Math.sin(t * 2.4) * 0.16;
  });

  useEffect(() => {
    return () => {
      candyTex.dispose();
      rudolphGlowTex.dispose();
      Object.values(santaGeos).forEach((g) => g.dispose());
      Object.values(deerGeos).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [candyTex, rudolphGlowTex, santaGeos, deerGeos, mats]);

  return (
    <group name="santa-and-reindeer">
      {/* ---- Santa Claus + Bulging Gift Sack ---- */}
      <group position={positions.santa} rotation={[0, -0.22, 0]} name="santa-claus">
        <group ref={upperTorsoRef}>
          <mesh geometry={santaGeos.velvetGeo} material={mats.velvetCrimson} castShadow={enableShadows} receiveShadow={enableShadows} />
          <mesh geometry={santaGeos.furGeo} material={mats.fauxFur} castShadow={enableShadows} receiveShadow={enableShadows} />
          <mesh geometry={santaGeos.leatherGeo} material={mats.leather} castShadow={enableShadows} receiveShadow={enableShadows} />
          <mesh geometry={santaGeos.goldGeo} material={mats.gold} castShadow={enableShadows} receiveShadow={enableShadows} />
          <mesh geometry={santaGeos.skinGeo} material={mats.skin} castShadow={enableShadows} receiveShadow={enableShadows} />
          <mesh geometry={santaGeos.cheekGeo} material={mats.cheek} />
          <mesh geometry={santaGeos.eyeGeo} material={mats.eye} />
          <mesh geometry={santaGeos.catchGeo} material={mats.catchlight} />

          {/* Drooping velvet hat with gentle tail sway */}
          <group ref={hatPivotRef} position={[0, 1.44, 0.01]}>
            <mesh geometry={santaGeos.hatVelvetGeo} material={mats.velvetCrimson} castShadow={enableShadows} receiveShadow={enableShadows} />
            <mesh geometry={santaGeos.hatFurGeo} material={mats.fauxFur} castShadow={enableShadows} receiveShadow={enableShadows} />
          </group>

          {/* Animated waving left arm pivoted at shoulder */}
          <group ref={wavingArmRef} position={[0.27, 1.07, 0.02]}>
            <mesh geometry={santaGeos.waveSleeveGeo} material={mats.velvetCrimson} castShadow={enableShadows} receiveShadow={enableShadows} />
            <mesh geometry={santaGeos.waveCuffGeo} material={mats.fauxFur} castShadow={enableShadows} receiveShadow={enableShadows} />
            <mesh geometry={santaGeos.waveMittenGeo} material={mats.leather} castShadow={enableShadows} receiveShadow={enableShadows} />
          </group>
        </group>

        {/* Static gift sack planted next to right boot */}
        <mesh geometry={santaGeos.sackGeo} material={mats.sack} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={santaGeos.peekingGreenGiftGeo} material={mats.giftGreen} castShadow={enableShadows} />
        <mesh geometry={santaGeos.peekingNavyGiftGeo} material={mats.giftNavy} castShadow={enableShadows} />
        <mesh geometry={santaGeos.candyCaneGeo} material={mats.candyCane} />

        {/* Subtle snow banks cradling Santa's boots & gift sack */}
        <mesh geometry={snowDriftGeometry} material={snowDriftMaterial} position={[0.02, 0.005, 0.04]} scale={[0.42, 0.09, 0.34]} receiveShadow={enableShadows} />
        <mesh geometry={snowDriftGeometry} material={snowDriftMaterial} position={[-0.48, 0.01, 0.05]} scale={[0.44, 0.11, 0.38]} receiveShadow={enableShadows} />
      </group>

      {/* ---- Rudolph the Reindeer (glowing ruby nose) ---- */}
      <group position={positions.rudolph} rotation={[0, -1.15, 0]} name="rudolph-reindeer">
        <mesh geometry={deerGeos.coatGeo} material={mats.reindeerCoat} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={deerGeos.creamGeo} material={mats.reindeerCream} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={deerGeos.hoofGeo} material={mats.hoof} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={deerGeos.saddleGeo} material={mats.velvetCrimson} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={deerGeos.trimGeo} material={mats.gold} castShadow={enableShadows} />
        <mesh geometry={deerGeos.bellGeo} material={mats.gold} castShadow={enableShadows} />

        <group ref={rudolphHeadRef} position={[0, 1.56, 0.72]}>
          <mesh geometry={deerGeos.headCoatGeo} material={mats.reindeerCoat} castShadow={enableShadows} receiveShadow={enableShadows} />
          <mesh geometry={deerGeos.headCreamGeo} material={mats.reindeerCream} castShadow={enableShadows} />
          <mesh geometry={deerGeos.innerEarGeo} material={mats.reindeerInnerEar} />
          <mesh geometry={deerGeos.eyeGeo} material={mats.eye} />
          <mesh geometry={deerGeos.catchGeo} material={mats.catchlight} />
          <mesh geometry={deerGeos.antlerGeo} material={mats.antler} castShadow={enableShadows} />
          <mesh position={[0, -0.072, 0.365]} material={mats.rudolphNose}>
            <sphereGeometry args={[0.048, 14, 12]} />
          </mesh>
          <sprite position={[0, -0.072, 0.38]} scale={[0.3, 0.3, 1]} material={mats.rudolphHalo} />
        </group>

        <mesh geometry={snowDriftGeometry} material={snowDriftMaterial} position={[0, 0.005, 0.42]} scale={[0.36, 0.075, 0.24]} receiveShadow={enableShadows} />
        <mesh geometry={snowDriftGeometry} material={snowDriftMaterial} position={[0, 0.005, -0.48]} scale={[0.38, 0.08, 0.26]} receiveShadow={enableShadows} />
      </group>

      {/* ---- Companion Reindeer ---- */}
      <group position={positions.companion} rotation={[0, -0.78, 0]} scale={0.9} name="companion-reindeer">
        <mesh geometry={deerGeos.coatGeo} material={mats.reindeerCoat} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={deerGeos.creamGeo} material={mats.reindeerCream} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={deerGeos.hoofGeo} material={mats.hoof} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={deerGeos.saddleGeo} material={mats.velvetCrimson} castShadow={enableShadows} receiveShadow={enableShadows} />
        <mesh geometry={deerGeos.trimGeo} material={mats.gold} castShadow={enableShadows} />
        <mesh geometry={deerGeos.bellGeo} material={mats.gold} castShadow={enableShadows} />

        <group ref={companionHeadRef} position={[0, 1.56, 0.72]}>
          <mesh geometry={deerGeos.headCoatGeo} material={mats.reindeerCoat} castShadow={enableShadows} receiveShadow={enableShadows} />
          <mesh geometry={deerGeos.headCreamGeo} material={mats.reindeerCream} castShadow={enableShadows} />
          <mesh geometry={deerGeos.innerEarGeo} material={mats.reindeerInnerEar} />
          <mesh geometry={deerGeos.eyeGeo} material={mats.eye} />
          <mesh geometry={deerGeos.catchGeo} material={mats.catchlight} />
          <mesh geometry={deerGeos.antlerGeo} material={mats.antler} castShadow={enableShadows} />
          <mesh position={[0, -0.072, 0.362]} material={mats.hoof}>
            <sphereGeometry args={[0.036, 12, 10]} />
          </mesh>
        </group>

        <mesh geometry={snowDriftGeometry} material={snowDriftMaterial} position={[0, 0.005, 0.42]} scale={[0.34, 0.075, 0.22]} receiveShadow={enableShadows} />
        <mesh geometry={snowDriftGeometry} material={snowDriftMaterial} position={[0, 0.005, -0.48]} scale={[0.36, 0.08, 0.24]} receiveShadow={enableShadows} />
      </group>
    </group>
  );
}
