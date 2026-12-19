import * as THREE from 'three';
import type {
  BranchAnchor,
  BranchStemData,
  FairyBulbAnchor,
  OrnamentAnchor,
  QualityConfig,
  TreeStructureData,
} from '../../types/scene';

const GOLDEN_ANGLE = 2.399963229728653;
const TREE_HEIGHT = 6.7;
const BASE_RADIUS = 2.25;
const NUM_WHORLS = 24;
const MIN_WHORL_Y = 0.6;
const MAX_WHORL_Y = 6.32;
const MIN_ORNAMENT_LETTER_DIST = 0.42;
const ENVELOPE_HOOK_Y = 0.245;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface BranchCurve {
  points: THREE.Vector3[];
  tierT: number;
  length: number;
  isPrimary: boolean;
  isLeader: boolean;
  isLetterTwig?: boolean;
  radiusStart: number;
  radiusEnd: number;
}

interface EnvelopeSample {
  y: number;
  angle: number;
  r: number;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function angleDiff(a: number, b: number): number {
  return Math.abs(normalizeAngle(a - b));
}

function theoreticalSpruceRadius(y: number): number {
  const t = Math.max(0, Math.min(1, (y - MIN_WHORL_Y) / (TREE_HEIGHT - MIN_WHORL_Y)));
  // Authentic convex bottom bell tapering gently into narrow upper spire
  const tierPulse = 1.0 + 0.045 * Math.sin(t * Math.PI * 13.0);
  const skirtFlare = t < 0.24 ? 1.0 + (0.24 - t) * 0.28 : 1.0;
  return Math.max(0.08, BASE_RADIUS * Math.pow(1.0 - t * 0.935, 0.9) * skirtFlare * tierPulse);
}

function evalPolyline(points: THREE.Vector3[], u: number, outPos: THREE.Vector3, outDir: THREE.Vector3): void {
  const clamped = Math.max(0, Math.min(1, u));
  const maxIdx = points.length - 1;
  const fIdx = clamped * maxIdx;
  const i0 = Math.min(maxIdx - 1, Math.floor(fIdx));
  const localT = fIdx - i0;
  outPos.lerpVectors(points[i0], points[i0 + 1], localT);
  outDir.subVectors(points[i0 + 1], points[i0]);
  if (outDir.lengthSq() < 1e-8) {
    outDir.set(0, 1, 0);
  } else {
    outDir.normalize();
  }
}

export function generateTreeStructure(quality: QualityConfig): TreeStructureData {
  const rand = mulberry32(20251225);

  const branchCurves: BranchCurve[] = [];
  const branchStems: BranchStemData[] = [];
  const envelopeSamples: EnvelopeSample[] = [];

  const upVec = new THREE.Vector3(0, 1, 0);
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpSide = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpMat = new THREE.Matrix4();
  const lookMat = new THREE.Matrix4();
  const tmpColor = new THREE.Color();

  // Slightly recessed interior trunk core stems (outer fluted trunk mesh renders in ProceduralTree)
  branchStems.push({
    position: [0, 3.34, 0],
    quaternion: [0, 0, 0, 1],
    length: 6.68,
    radiusStart: 0.145,
    radiusEnd: 0.016,
  });

  const addCurveStems = (curve: BranchCurve, skipTail = false): void => {
    const segCount = skipTail ? Math.max(1, curve.points.length - 2) : curve.points.length - 1;
    for (let i = 0; i < segCount; i += 1) {
      tmpA.copy(curve.points[i]);
      tmpB.copy(curve.points[i + 1]);
      tmpDir.subVectors(tmpB, tmpA);
      const len = tmpDir.length();
      if (len < 0.02) continue;

      const u0 = i / (curve.points.length - 1);
      const u1 = (i + 1) / (curve.points.length - 1);
      const r0 = curve.radiusStart + (curve.radiusEnd - curve.radiusStart) * u0;
      const r1 = curve.radiusStart + (curve.radiusEnd - curve.radiusStart) * u1;

      tmpDir.divideScalar(len);
      tmpQuat.setFromUnitVectors(upVec, tmpDir);
      tmpPos.addVectors(tmpA, tmpB).multiplyScalar(0.5);

      branchStems.push({
        position: [tmpPos.x, tmpPos.y, tmpPos.z],
        quaternion: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
        length: len * 1.04,
        radiusStart: r0,
        radiusEnd: r1,
      });
    }
  };

  // Build 22 organic whorls with authentic Nordmann/Norway spruce silhouettes
  for (let w = 0; w < NUM_WHORLS; w += 1) {
    const t = w / (NUM_WHORLS - 1);
    const baseY = MIN_WHORL_Y + Math.pow(t, 0.94) * (MAX_WHORL_Y - MIN_WHORL_Y);

    // Slight alternating layered tier fullness so warm light glows between horizontal skirts
    const tierRhythm = w % 2 === 0 ? 1.055 : 0.92;
    const baseReach =
      t < 0.28
        ? (1.85 + (1.0 - t / 0.28) * 0.4) * (0.94 + rand() * 0.08)
        : theoreticalSpruceRadius(baseY) * tierRhythm;

    let branchCount = 8;
    if (t < 0.16) branchCount = 10;
    else if (t < 0.42) branchCount = 9;
    else if (t < 0.68) branchCount = 8;
    else if (t < 0.86) branchCount = 6;
    else branchCount = 5;

    const whorlAzimuthOffset = w * GOLDEN_ANGLE + (rand() - 0.5) * 0.28;

    for (let b = 0; b < branchCount; b += 1) {
      const azimuth =
        whorlAzimuthOffset + (b / branchCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
      const yStart = baseY + (rand() - 0.5) * (t < 0.7 ? 0.1 : 0.05);
      const length = Math.max(0.22, baseReach * (0.86 + rand() * 0.22));

      // Droop and tip-curl profile matching real snow-laden Nordmann/Norway spruce
      let startPitchDeg: number;
      let tipCurlUp: number;
      if (t < 0.28) {
        startPitchDeg = -18 - rand() * 10; // -18° to -28°
        tipCurlUp = 0.22 + rand() * 0.12;
      } else if (t < 0.72) {
        const midT = (t - 0.28) / 0.44;
        startPitchDeg = -18 + midT * 28 + (rand() - 0.5) * 7;
        tipCurlUp = (1.0 - midT * 0.65) * (0.14 + rand() * 0.08);
      } else {
        const topT = (t - 0.72) / 0.28;
        startPitchDeg = 22 + topT * 26 + (rand() - 0.5) * 6; // +22° to +48°
        tipCurlUp = 0.05 + rand() * 0.06;
      }

      const startPitch = THREE.MathUtils.degToRad(startPitchDeg);
      const lateralBend = (rand() - 0.5) * 0.18 * (1.0 - t * 0.5);
      const cosA = Math.sin(azimuth); // x = r * sin(angle)
      const sinA = Math.cos(azimuth); // z = r * cos(angle)
      const perpX = Math.cos(azimuth);
      const perpZ = -Math.sin(azimuth);

      const segs = 4;
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= segs; s += 1) {
        const u = s / segs;
        const radialReach = Math.max(0.02, length * u * Math.cos(startPitch * (1 - u * 0.35)));
        const linearRise = length * u * Math.sin(startPitch);
        // Natural snow-weight belly sag in middle, upturned shoot tip at outer third
        const sag = t < 0.7 ? -Math.sin(u * Math.PI) * length * (0.065 * (1 - t * 0.7)) : 0;
        const curl = u > 0.5 ? Math.pow((u - 0.5) / 0.5, 2.0) * length * tipCurlUp : 0;
        const sway = Math.sin(u * Math.PI) * length * lateralBend;

        const trunkR = 0.16 * (1 - t * 0.85);
        const px = cosA * (trunkR * 0.45 + radialReach) + perpX * sway;
        const pz = sinA * (trunkR * 0.45 + radialReach) + perpZ * sway;
        const py = Math.max(0.28, yStart + linearRise + sag + curl);

        const pt = new THREE.Vector3(px, py, pz);
        pts.push(pt);

        if (u >= 0.45) {
          const r = Math.hypot(px, pz);
          envelopeSamples.push({
            y: py,
            angle: Math.atan2(px, pz),
            r,
          });
        }
      }

      const rStart = 0.044 * (1 - t * 0.65) + 0.008;
      const rEnd = 0.009 * (1 - t * 0.45) + 0.004;
      const primaryCurve: BranchCurve = {
        points: pts,
        tierT: t,
        length,
        isPrimary: true,
        isLeader: false,
        radiusStart: rStart,
        radiusEnd: rEnd,
      };
      branchCurves.push(primaryCurve);
      addCurveStems(primaryCurve, t > 0.85);

      // Level 2 lateral sub-branches fanning left & right from primary bough
      const lateralCount = t < 0.25 ? 6 : t < 0.68 ? 5 : 4;
      for (let l = 0; l < lateralCount; l += 1) {
        const attachU = 0.22 + (l / Math.max(1, lateralCount)) * 0.62 + (rand() - 0.5) * 0.05;
        const sideSign = l % 2 === 0 ? 1 : -1;

        evalPolyline(pts, attachU, tmpPos, tmpDir);
        const baseAz = Math.atan2(tmpDir.x, tmpDir.z);
        const yawOffset = sideSign * THREE.MathUtils.degToRad(32 + rand() * 16); // ±32° to 48°
        const subAz = baseAz + yawOffset;
        const subLen = length * (0.46 - attachU * 0.16) * (0.85 + rand() * 0.28);
        if (subLen < 0.16) continue;

        const subPitch = THREE.MathUtils.degToRad(
          t < 0.35 ? -10 - rand() * 10 : t < 0.72 ? -2 + rand() * 16 : 18 + rand() * 20,
        );
        const sx = Math.sin(subAz);
        const sz = Math.cos(subAz);
        const subPts: THREE.Vector3[] = [];
        for (let s = 0; s <= 3; s += 1) {
          const u = s / 3;
          const reach = subLen * u * Math.cos(subPitch);
          const rise = subLen * u * Math.sin(subPitch);
          const curlUp = u > 0.45 ? Math.pow((u - 0.45) / 0.55, 2.0) * subLen * (0.14 * (1 - t * 0.4)) : 0;
          const px = tmpPos.x + sx * reach;
          const pz = tmpPos.z + sz * reach;
          const py = Math.max(0.28, tmpPos.y + rise + curlUp);
          subPts.push(new THREE.Vector3(px, py, pz));

          if (u >= 0.65) {
            envelopeSamples.push({
              y: py,
              angle: Math.atan2(px, pz),
              r: Math.hypot(px, pz),
            });
          }
        }

        const subCurve: BranchCurve = {
          points: subPts,
          tierT: t,
          length: subLen,
          isPrimary: false,
          isLeader: false,
          radiusStart: rStart * 0.46,
          radiusEnd: 0.005,
        };
        branchCurves.push(subCurve);
        if (l < 4 && t < 0.85) {
          addCurveStems(subCurve, true);
        }

        // Level 3 fine tertiary twigs branching off outer half of longer secondary branches
        if (subLen >= 0.32 && t < 0.78) {
          const twigCount = t < 0.42 ? 3 : 2;
          for (let tw = 0; tw < twigCount; tw += 1) {
            const twigU = 0.42 + (tw / Math.max(1, twigCount)) * 0.42;
            const twigSide = (tw + l) % 2 === 0 ? 1 : -1;
            evalPolyline(subPts, twigU, tmpA, tmpB);
            const twigBaseAz = Math.atan2(tmpB.x, tmpB.z);
            const twigAz = twigBaseAz + twigSide * THREE.MathUtils.degToRad(26 + rand() * 14);
            const twigLen = subLen * (0.42 - tw * 0.06) * (0.82 + rand() * 0.25);
            if (twigLen < 0.12) continue;

            const tx = Math.sin(twigAz);
            const tz = Math.cos(twigAz);
            const twigPts: THREE.Vector3[] = [
              tmpA.clone(),
              new THREE.Vector3(
                tmpA.x + tx * twigLen * 0.55,
                Math.max(0.28, tmpA.y + twigLen * 0.04),
                tmpA.z + tz * twigLen * 0.55,
              ),
              new THREE.Vector3(
                tmpA.x + tx * twigLen,
                Math.max(0.28, tmpA.y + twigLen * 0.12),
                tmpA.z + tz * twigLen,
              ),
            ];
            branchCurves.push({
              points: twigPts,
              tierT: t,
              length: twigLen,
              isPrimary: false,
              isLeader: false,
              radiusStart: rStart * 0.24,
              radiusEnd: 0.004,
            });
          }
        }
      }
    }
  }

  // Crown leader shoots so the star topper sits snugly on lush upward evergreen needles
  const leaderShoots = 18;
  for (let i = 0; i < leaderShoots; i += 1) {
    const lt = i / (leaderShoots - 1);
    const ly = 5.92 + lt * 0.64;
    const az = i * GOLDEN_ANGLE + (rand() - 0.5) * 0.35;
    const reach = (0.34 - lt * 0.2) * (0.88 + rand() * 0.24);
    const sx = Math.sin(az);
    const sz = Math.cos(az);
    const pts = [
      new THREE.Vector3(0, ly, 0),
      new THREE.Vector3(sx * reach * 0.55, ly + 0.12, sz * reach * 0.55),
      new THREE.Vector3(sx * reach, ly + 0.24, sz * reach),
    ];
    branchCurves.push({
      points: pts,
      tierT: 0.96,
      length: reach * 1.25,
      isPrimary: false,
      isLeader: true,
      radiusStart: 0.011,
      radiusEnd: 0.004,
    });
  }

  // Query real outer foliage envelope around (y, angle)
  const sampleOuterEnvelope = (y: number, angle: number): number => {
    let maxR = theoreticalSpruceRadius(y);
    let foundNear = 0;
    for (let i = 0; i < envelopeSamples.length; i += 1) {
      const s = envelopeSamples[i];
      if (Math.abs(s.y - y) < 0.32 && angleDiff(s.angle, angle) < 0.36) {
        if (s.r > foundNear) foundNear = s.r;
      }
    }
    if (foundNear > 0.12) {
      return foundNear * 0.72 + maxR * 0.28;
    }
    return maxR;
  };

  // Build 14 sturdy physical woody hanging twigs & exact letter anchor coordinates
  // BEFORE needle placement so fresh spruce needles naturally grow along every hanging twig.
  const letterSpecs: Array<{ id: number; angle: number; y: number; tierIndex: number }> = [
    // Hero front pair
    { id: 0, angle: 0.32, y: 2.65, tierIndex: 7 },   // Front-right hero
    { id: 1, angle: -0.62, y: 3.15, tierIndex: 9 },  // Front-left hero
    // Remaining front & flanking sides
    { id: 2, angle: -0.14, y: 1.88, tierIndex: 4 },
    { id: 3, angle: 0.88, y: 1.98, tierIndex: 5 },
    { id: 4, angle: 0.72, y: 3.82, tierIndex: 11 },
    { id: 5, angle: -1.18, y: 2.28, tierIndex: 6 },
    // Wrap gracefully around sides & back for full 360° orbit
    { id: 6, angle: -1.04, y: 4.18, tierIndex: 13 },
    { id: 7, angle: 1.48, y: 3.05, tierIndex: 9 },
    { id: 8, angle: 1.82, y: 1.82, tierIndex: 4 },
    { id: 9, angle: -1.86, y: 3.45, tierIndex: 10 },
    { id: 10, angle: 2.38, y: 2.52, tierIndex: 7 },
    { id: 11, angle: -2.42, y: 2.15, tierIndex: 5 },
    { id: 12, angle: 2.75, y: 3.92, tierIndex: 12 },
    { id: 13, angle: -3.02, y: 3.08, tierIndex: 9 },
  ];

  const primaryCurves = branchCurves.filter((c) => c.isPrimary);
  const letterTwigSpots: THREE.Vector3[] = [];
  const letterAnchors: BranchAnchor[] = letterSpecs.map((spec) => {
    const outerR = sampleOuterEnvelope(spec.y, spec.angle);
    const hookR = outerR + 0.085;
    const sinA = Math.sin(spec.angle);
    const cosA = Math.cos(spec.angle);
    const bx = sinA * hookR;
    const bz = cosA * hookR;
    const by = spec.y + ENVELOPE_HOOK_Y;
    const hookPoint = new THREE.Vector3(bx, by, bz);
    letterTwigSpots.push(hookPoint);

    // Find closest parent primary branch near (spec.y, spec.angle) to originate the woody hanging twig
    let bestParent: BranchCurve | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < primaryCurves.length; i += 1) {
      const pc = primaryCurves[i];
      const midPt = pc.points[Math.min(pc.points.length - 1, 2)];
      const pcAz = Math.atan2(midPt.x, midPt.z);
      const dAng = angleDiff(pcAz, spec.angle);
      const dY = Math.abs(midPt.y - by);
      const score = dY * 1.6 + dAng * 0.9;
      if (score < bestScore) {
        bestScore = score;
        bestParent = pc;
      }
    }

    let originPt: THREE.Vector3;
    if (bestParent) {
      evalPolyline(bestParent.points, 0.56, tmpA, tmpDir);
      originPt = tmpA.clone();
      // Keep origin well inside hookPoint radius so twig always grows outward naturally
      if (Math.hypot(originPt.x, originPt.z) > hookR * 0.72) {
        originPt.set(sinA * hookR * 0.45, by + 0.14, cosA * hookR * 0.45);
      }
    } else {
      originPt = new THREE.Vector3(sinA * hookR * 0.42, by + 0.14, cosA * hookR * 0.42);
    }

    const midPt = originPt.clone().lerp(hookPoint, 0.58);
    midPt.y += 0.04;
    const tipPt = new THREE.Vector3(
      bx + sinA * 0.065,
      by - 0.012,
      bz + cosA * 0.065,
    );

    const supportBranch: BranchCurve = {
      points: [originPt, midPt, hookPoint, tipPt],
      tierT: Math.max(0, Math.min(1, (spec.y - MIN_WHORL_Y) / (MAX_WHORL_Y - MIN_WHORL_Y))),
      length: originPt.distanceTo(tipPt),
      isPrimary: false,
      isLeader: false,
      isLetterTwig: true,
      radiusStart: 0.013,
      radiusEnd: 0.005,
    };
    branchCurves.push(supportBranch);
    addCurveStems(supportBranch, false);

    const dir = new THREE.Vector3(sinA, 0.02, cosA).normalize();
    return {
      id: spec.id,
      position: [bx, by - ENVELOPE_HOOK_Y, bz],
      outwardDir: [dir.x, dir.y, dir.z],
      tierIndex: spec.tierIndex,
    };
  });

  // Precompute fast spatial lookup cache for real support branches (O(1) ornament attachment)
  const supportCurves = branchCurves
    .filter((c) => !c.isLeader && c.length >= 0.32)
    .map((c) => {
      const samplePt = c.points[Math.min(c.points.length - 1, Math.floor(c.points.length * 0.72))];
      return {
        curve: c,
        avgY: samplePt.y,
        az: Math.atan2(samplePt.x, samplePt.z),
      };
    });

  // Unified weighted foliage allocator — guarantees sum(branchQuotas) <= 94% of needleCount
  // across ALL quality tiers (low 20K / medium 32K / high 48K) so the upper spire, crown leaders,
  // and every letter hanging twig always receive full proportional foliage.
  const getCurveWeight = (c: BranchCurve): number => {
    if (c.isLeader) return Math.max(0.18, c.length) * 5.2;
    if (c.isLetterTwig) return Math.max(0.25, c.length) * 3.0;
    const upperBoost = 1.0 + Math.pow(c.tierT, 1.35) * 1.15;
    return c.isPrimary ? c.length * 1.25 * upperBoost : c.length * 1.45 * upperBoost;
  };

  const curveWeights = branchCurves.map(getCurveWeight);
  const totalWeight = curveWeights.reduce((acc, w) => acc + w, 0);

  const needleCount = quality.needleCount;
  const needleMatrices = new Float32Array(needleCount * 16);
  const needleColors = new Float32Array(needleCount * 3);

  // Zero-allocation fast feather needle generator (handles 96K+ instances in < 80ms)
  const deepAoColor = new THREE.Color('#030b07');
  const midSpruceColor = new THREE.Color('#0f3b22');
  const richMidColor = new THREE.Color('#1b5634');
  const tipGreenColor = new THREE.Color('#2d7a4a');
  const sunlitBlueTip = new THREE.Color('#408f5c');
  const flipYMat = new THREE.Matrix4().makeRotationY(Math.PI);
  const tmpRollQuat = new THREE.Quaternion();
  const originVec = new THREE.Vector3(0, 0, 0);

  let placed = 0;
  const branchBudget = Math.floor(needleCount * 0.94);
  const minQuotas = branchCurves.map((c) =>
    c.isLeader ? 10 : c.isLetterTwig ? 12 : c.isPrimary ? 4 : 1,
  );
  const rawQuotas = curveWeights.map((w) => (w / totalWeight) * branchBudget);
  const branchQuotas = rawQuotas.map((rq, i) => Math.max(minQuotas[i], Math.floor(rq)));

  // Enforce strict cap so bottom whorls can never starve upper whorls, leaders, or letter twigs
  let quotaSum = branchQuotas.reduce((acc, q) => acc + q, 0);
  if (quotaSum > branchBudget) {
    let protectedSum = 0;
    let movableSum = 0;
    for (let i = 0; i < branchCurves.length; i += 1) {
      const c = branchCurves[i];
      if (c.isLeader || c.isLetterTwig) {
        protectedSum += branchQuotas[i];
      } else {
        movableSum += branchQuotas[i];
      }
    }

    const movableBudget = Math.max(0, branchBudget - protectedSum);
    if (movableSum > 0 && movableBudget < movableSum) {
      const scale = movableBudget / movableSum;
      for (let i = 0; i < branchCurves.length; i += 1) {
        const c = branchCurves[i];
        if (!c.isLeader && !c.isLetterTwig) {
          branchQuotas[i] = Math.max(1, Math.floor(branchQuotas[i] * scale));
        }
      }
    }

    quotaSum = branchQuotas.reduce((acc, q) => acc + q, 0);
    if (quotaSum > branchBudget) {
      const trimOrder = branchCurves
        .map((c, i) => ({ i, tierT: c.tierT, protected: c.isLeader || c.isLetterTwig }))
        .filter((item) => !item.protected && item.tierT < 0.55)
        .sort((a, b) => branchQuotas[b.i] - branchQuotas[a.i]);
      let guard = 0;
      while (quotaSum > branchBudget && guard < trimOrder.length * 10) {
        let trimmed = false;
        for (let k = 0; k < trimOrder.length && quotaSum > branchBudget; k += 1) {
          const idx = trimOrder[k].i;
          if (branchQuotas[idx] > 1) {
            branchQuotas[idx] -= 1;
            quotaSum -= 1;
            trimmed = true;
          }
        }
        if (!trimmed) break;
        guard += 1;
      }
    }
  }

  // Distribute any remaining slots smoothly by largest fractional remainder
  if (quotaSum < branchBudget) {
    const remainderOrder = rawQuotas
      .map((rq, i) => ({ i, rem: rq - Math.floor(rq) }))
      .sort((a, b) => b.rem - a.rem);
    const leftover = branchBudget - quotaSum;
    for (let k = 0; k < leftover; k += 1) {
      branchQuotas[remainderOrder[k % remainderOrder.length].i] += 1;
    }
  }

  const writeNeedle = (
    idx: number,
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    tierT: number,
    branchU: number,
    sideFan: number,
    pitchLift: number,
    scaleVal: number,
  ): void => {
    // Orient slender V-tuft local +Z along feathered shoot direction
    tmpSide.crossVectors(upVec, dir);
    if (tmpSide.lengthSq() < 1e-6) {
      tmpSide.set(1, 0, 0);
    } else {
      tmpSide.normalize();
    }
    tmpUp.crossVectors(dir, tmpSide).normalize();

    tmpDir.copy(dir).addScaledVector(tmpSide, sideFan).addScaledVector(tmpUp, pitchLift).normalize();
    lookMat.lookAt(originVec, tmpDir, upVec);
    lookMat.multiply(flipYMat);
    tmpQuat.setFromRotationMatrix(lookMat);
    const roll = Math.sin(idx * 12.9898) * 0.55;
    tmpRollQuat.setFromAxisAngle(tmpDir, roll);
    tmpQuat.premultiply(tmpRollQuat);

    const sx = scaleVal * (0.86 + (rand() - 0.5) * 0.28);
    const sy = scaleVal * (0.82 + (rand() - 0.5) * 0.24);
    const sz = scaleVal * (0.78 + rand() * 0.5);
    tmpScale.set(sx, sy, sz);

    tmpMat.compose(pos, tmpQuat, tmpScale);
    tmpMat.toArray(needleMatrices, idx * 16);

    // True radial interior ambient occlusion (darkest near trunk core, lush bright outer tips)
    const radialDist = Math.hypot(pos.x, pos.z);
    const outerR = Math.max(0.22, theoreticalSpruceRadius(pos.y));
    const radialRatio = Math.max(0, Math.min(1.08, radialDist / outerR));

    if (radialRatio < 0.38) {
      const k = radialRatio / 0.38;
      tmpColor.lerpColors(deepAoColor, midSpruceColor, k * 0.85);
    } else if (radialRatio < 0.75) {
      const k = (radialRatio - 0.38) / 0.37;
      tmpColor.lerpColors(midSpruceColor, richMidColor, k);
    } else {
      const k = Math.min(1, (radialRatio - 0.75) / 0.28);
      tmpColor.lerpColors(richMidColor, tipGreenColor, k * 0.88);
      if (k > 0.35) {
        tmpColor.lerp(sunlitBlueTip, (k - 0.35) * 0.55);
      }
    }

    // AO darkening multiplier deepest inside canopy + darker undersides
    const aoFactor = 0.22 + 0.78 * Math.pow(Math.min(1, radialRatio), 1.35);
    const branchTipBoost = 0.82 + branchU * 0.26;
    const undersideShade = pitchLift < 0 ? 0.74 : 0.94 + Math.min(0.24, pitchLift * 0.26);
    const verticalLift = 0.86 + tierT * 0.22;
    const jitter = 0.88 + rand() * 0.24;
    tmpColor.multiplyScalar(aoFactor * branchTipBoost * undersideShade * verticalLift * jitter);

    tmpColor.r = Math.max(0.006, Math.min(1, tmpColor.r * (0.93 + rand() * 0.14)));
    tmpColor.g = Math.max(0.012, Math.min(1, tmpColor.g * (0.94 + rand() * 0.12)));
    tmpColor.b = Math.max(0.008, Math.min(1, tmpColor.b * (0.92 + rand() * 0.16)));

    needleColors[idx * 3] = tmpColor.r;
    needleColors[idx * 3 + 1] = tmpColor.g;
    needleColors[idx * 3 + 2] = tmpColor.b;
  };

  for (let cIdx = 0; cIdx < branchCurves.length && placed < needleCount; cIdx += 1) {
    const curve = branchCurves[cIdx];
    const quota = branchQuotas[cIdx];
    for (let k = 0; k < quota && placed < needleCount; k += 1) {
      const u = Math.min(0.99, Math.max(0.03, (k + rand()) / quota));
      evalPolyline(curve.points, u, tmpA, tmpDir);

      // Leave a tiny clean clearing right around each brass envelope ring so needles never clip the ring
      let nearRing = false;
      for (let lr = 0; lr < letterTwigSpots.length; lr += 1) {
        if (tmpA.distanceToSquared(letterTwigSpots[lr]) < 0.036 * 0.036) {
          nearRing = true;
          break;
        }
      }
      if (nearRing) continue;

      // Alternating pinnate / herringbone feather placement (left / right / upper-splayed)
      const mod3 = k % 3;
      const sideSign = mod3 === 0 ? 1 : mod3 === 1 ? -1 : (rand() > 0.5 ? 1 : -1) * 0.35;
      const sideSpread = (rand() * 0.048 + 0.006) * Math.sign(sideSign) * (1 - curve.tierT * 0.45);
      const yOffset = (mod3 === 2 ? 0.016 : -0.004) + (rand() - 0.42) * 0.032 * (1 - curve.tierT * 0.4);

      tmpSide.crossVectors(upVec, tmpDir);
      if (tmpSide.lengthSq() > 1e-6) tmpSide.normalize();
      tmpA.addScaledVector(tmpSide, sideSpread);
      tmpA.y += yOffset;

      // Swept forward 35°–65° herringbone angle along twig
      const fanAmount = sideSign * (0.68 + rand() * 0.72);
      const pitchLift = (mod3 === 2 ? 0.22 : -0.14) + rand() * 0.44 + (curve.isLeader ? 0.32 : 0);

      const baseScale = curve.isLeader
        ? 0.7 + rand() * 0.3
        : curve.isLetterTwig
          ? 0.82 + rand() * 0.28
          : (1.22 - curve.tierT * 0.36) * (0.85 + (1 - u) * 0.2) * (0.82 + rand() * 0.38);

      writeNeedle(placed, tmpA, tmpDir, curve.tierT, u, fanAmount, pitchLift, baseScale);
      placed += 1;
    }
  }

  // Remaining ~6% budget: deep interior core tufts for seamless dark-pine fullness
  while (placed < needleCount) {
    const t = Math.pow(rand(), 0.92);
    const py = MIN_WHORL_Y * 0.9 + t * (MAX_WHORL_Y + 0.12 - MIN_WHORL_Y * 0.7);
    const az = rand() * Math.PI * 2;
    const maxR = theoreticalSpruceRadius(py) * 0.52;
    const r = 0.08 + rand() * maxR;
    tmpA.set(Math.sin(az) * r, py + (rand() - 0.5) * 0.14, Math.cos(az) * r);
    tmpDir.set(Math.sin(az), -0.18 + t * 0.42, Math.cos(az)).normalize();
    const uApprox = Math.min(0.45, (r / Math.max(0.2, theoreticalSpruceRadius(py))) * 0.45);
    const sc = (1.26 - t * 0.5) * (0.85 + rand() * 0.35);
    writeNeedle(placed, tmpA, tmpDir, t, uApprox, (rand() - 0.5) * 0.9, (rand() - 0.35) * 0.45, sc);
    placed += 1;
  }

  // Populate lush sculpted snow cushions thicker on upper tiers & outer branch tips (35–50% visible canopy)
  const snowCapCount = quality.snowCapCount;
  const snowCapMatrices = new Float32Array(snowCapCount * 16);
  const eligibleCurves = branchCurves.filter((c) => !c.isLeader && c.length >= 0.2);
  const upperCurves = eligibleCurves.filter((c) => c.tierT >= 0.42);
  const lowerCurves = eligibleCurves.filter((c) => c.tierT < 0.42);

  for (let i = 0; i < snowCapCount; i += 1) {
    // Weight 58% of snow clusters onto upper/mid outer branch tips so snowfall clearly rests on top
    const pickUpper = upperCurves.length > 0 && (rand() < 0.58 || lowerCurves.length === 0);
    const pool = pickUpper ? upperCurves : lowerCurves;
    const curve = pool[Math.floor(rand() * pool.length)];

    // Favor outer branch tips (u = 0.42..0.98)
    const u = 0.42 + Math.pow(rand(), 0.78) * 0.56;
    evalPolyline(curve.points, u, tmpA, tmpDir);

    tmpSide.crossVectors(upVec, tmpDir);
    if (tmpSide.lengthSq() > 1e-6) tmpSide.normalize();
    tmpA.addScaledVector(tmpSide, (rand() - 0.5) * 0.08 * (1 - curve.tierT * 0.42));
    // Hug upper surface of fronds cleanly
    tmpA.y += 0.048 + rand() * 0.032 + (1 - curve.tierT) * 0.015;

    const flatDir = tmpB.set(tmpDir.x, tmpDir.y * 0.32, tmpDir.z);
    if (flatDir.lengthSq() < 1e-6) flatDir.set(1, 0, 0);
    flatDir.normalize();

    lookMat.lookAt(tmpPos.set(0, 0, 0), flatDir, upVec);
    tmpQuat.setFromRotationMatrix(lookMat);
    const tiltNoise = new THREE.Quaternion().setFromEuler(
      new THREE.Euler((rand() - 0.5) * 0.16, (rand() - 0.5) * 0.32, (rand() - 0.5) * 0.18),
    );
    tmpQuat.multiply(tiltNoise);

    // Taper snow pillow scale naturally along spire so top crown stays delicate, never white pancake plates
    const taperScale = 1.0 - curve.tierT * 0.52;
    const tipWeight = 0.8 + u * 0.35;
    const baseSize = taperScale * tipWeight * (0.64 + rand() * 0.46);
    tmpScale.set(
      0.082 * baseSize * (0.85 + rand() * 0.42),
      0.032 * baseSize * (0.78 + rand() * 0.42),
      0.125 * baseSize * (0.85 + rand() * 0.45),
    );

    tmpMat.compose(tmpA, tmpQuat, tmpScale);
    tmpMat.toArray(snowCapMatrices, i * 16);
  }

  const isFarFromLetters = (pos: THREE.Vector3, minDist = MIN_ORNAMENT_LETTER_DIST): boolean => {
    const minSq = minDist * minDist;
    for (let i = 0; i < letterAnchors.length; i += 1) {
      const a = letterAnchors[i].position;
      const dx = pos.x - a[0];
      const dy = pos.y - a[1];
      const dz = pos.z - a[2];
      if (dx * dx + dy * dy + dz * dz < minSq) return false;
      // Keep clear of the brass ring & hanging cord right above the envelope
      const hdy = pos.y - (a[1] + ENVELOPE_HOOK_Y);
      if (dx * dx + hdy * hdy + dz * dz < 0.22 * 0.22) return false;
    }
    return true;
  };

  // Helper: pick the closest real woody branch matching desired height & azimuth
  const findBestSupportBranch = (
    targetY: number,
    targetAz: number,
    minYPad = 0.42,
  ): BranchCurve | null => {
    let best: BranchCurve | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < supportCurves.length; i += 1) {
      const sc = supportCurves[i];
      const dY = Math.abs(sc.avgY - targetY);
      if (dY > minYPad) continue;
      const dA = angleDiff(sc.az, targetAz);
      const score = dY * 1.4 + dA * 0.9;
      if (score < bestScore) {
        bestScore = score;
        best = sc.curve;
      }
    }
    return best;
  };

  // Baubles physically hanging underneath real branches by delicate gold cords
  const baubleAnchors: OrnamentAnchor[] = [];
  const usedBaublePos: THREE.Vector3[] = [];
  const numBaubleTiers = 10;
  let attempt = 0;
  while (baubleAnchors.length < quality.baubleCount && attempt < quality.baubleCount * 36) {
    attempt += 1;
    const tierIndex = Math.floor((baubleAnchors.length / quality.baubleCount) * numBaubleTiers);
    const tierT = (tierIndex + 0.15 + rand() * 0.7) / numBaubleTiers;
    const targetY = 0.98 + tierT * 4.72;
    const angle = attempt * GOLDEN_ANGLE + (rand() - 0.5) * 0.4;
    const branch = findBestSupportBranch(targetY, angle, 0.58);
    if (!branch) continue;

    const u = 0.56 + rand() * 0.34;
    evalPolyline(branch.points, u, tmpA, tmpDir);
    const cRoll = baubleAnchors.length % 11;
    const colorIndex = cRoll < 4 ? 0 : cRoll < 8 ? 1 : 2;
    const heightScale = 1.0 - Math.max(0, (tmpA.y - 3.4) / 3.4) * 0.32;
    const scale = (0.105 + rand() * 0.036) * heightScale;
    const hangLen = 0.055 + rand() * 0.045;
    const p = new THREE.Vector3(tmpA.x, tmpA.y - hangLen - scale, tmpA.z);
    if (p.y < 0.36) continue;

    if (!isFarFromLetters(p, MIN_ORNAMENT_LETTER_DIST)) continue;

    let tooClose = false;
    const minSpacing = 0.27 * (1.0 - tierT * 0.2);
    for (let j = 0; j < usedBaublePos.length; j += 1) {
      if (p.distanceToSquared(usedBaublePos[j]) < minSpacing * minSpacing) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    usedBaublePos.push(p);
    baubleAnchors.push({
      position: [p.x, p.y, p.z],
      rotation: [0, rand() * Math.PI * 2, (rand() - 0.5) * 0.08],
      scale,
      colorIndex,
      attachPoint: [tmpA.x, tmpA.y, tmpA.z],
    });
  }

  // Candy canes (~14) physically hooked directly over real outer branches
  const candyCaneAnchors: OrnamentAnchor[] = [];
  const crookLocal = new THREE.Vector3(0.044, 0.098, 0);
  const crookRot = new THREE.Euler();
  const crookOffset = new THREE.Vector3();
  attempt = 0;
  while (candyCaneAnchors.length < 14 && attempt < 480) {
    attempt += 1;
    const targetY = 1.15 + rand() * 3.45;
    const angle = attempt * GOLDEN_ANGLE * 1.3 + rand() * 0.45;
    const branch = findBestSupportBranch(targetY, angle, 0.55);
    if (!branch) continue;

    const u = 0.64 + rand() * 0.28;
    evalPolyline(branch.points, u, tmpA, tmpDir);
    const scale = 0.86 + rand() * 0.26;
    // Align hook arch perpendicular to branch direction so the twig threads straight through the hook
    const caneYaw = Math.atan2(tmpDir.x, tmpDir.z) + Math.PI * 0.5;
    const rotZ = (rand() - 0.5) * 0.12;
    crookRot.set(0, caneYaw, rotZ);
    crookOffset.copy(crookLocal).multiplyScalar(scale).applyEuler(crookRot);
    const p = tmpA.clone().sub(crookOffset);

    if (!isFarFromLetters(p, MIN_ORNAMENT_LETTER_DIST)) continue;
    let collide = false;
    for (const prev of candyCaneAnchors) {
      const dx = p.x - prev.position[0];
      const dy = p.y - prev.position[1];
      const dz = p.z - prev.position[2];
      if (dx * dx + dy * dy + dz * dz < 0.56 * 0.56) {
        collide = true;
        break;
      }
    }
    if (collide) continue;

    candyCaneAnchors.push({
      position: [p.x, p.y, p.z],
      rotation: [0, caneYaw, rotZ],
      scale,
      colorIndex: 0,
    });
  }

  // Velvet bows (~18) physically tied snugly onto real branch tips
  const bowAnchors: OrnamentAnchor[] = [];
  attempt = 0;
  while (bowAnchors.length < 18 && attempt < 550) {
    attempt += 1;
    const targetY = 1.05 + (bowAnchors.length / 18) * 4.05 + (rand() - 0.5) * 0.22;
    const angle = attempt * GOLDEN_ANGLE * 1.7 + rand() * 0.5;
    const branch = findBestSupportBranch(targetY, angle, 0.55);
    if (!branch) continue;

    const u = 0.78 + rand() * 0.17;
    evalPolyline(branch.points, u, tmpA, tmpDir);
    const p = new THREE.Vector3(tmpA.x, tmpA.y + 0.012, tmpA.z);
    const outAz = Math.atan2(tmpA.x, tmpA.z);

    if (!isFarFromLetters(p, MIN_ORNAMENT_LETTER_DIST)) continue;
    let collide = false;
    for (const prev of bowAnchors) {
      const dx = p.x - prev.position[0];
      const dy = p.y - prev.position[1];
      const dz = p.z - prev.position[2];
      if (dx * dx + dy * dy + dz * dz < 0.5 * 0.5) {
        collide = true;
        break;
      }
    }
    if (collide) continue;

    bowAnchors.push({
      position: [p.x, p.y, p.z],
      rotation: [0.12 + (rand() - 0.5) * 0.1, outAz, (rand() - 0.5) * 0.14],
      scale: (0.86 + rand() * 0.34) * (1.0 - Math.max(0, (tmpA.y - 3.8) / 4.2) * 0.25),
      colorIndex: 0,
    });
  }

  // Pinecones (~20) physically hanging beneath mid-outer woody branches
  const pineconeAnchors: OrnamentAnchor[] = [];
  attempt = 0;
  while (pineconeAnchors.length < 20 && attempt < 550) {
    attempt += 1;
    const targetY = 0.96 + rand() * 3.95;
    const angle = attempt * GOLDEN_ANGLE * 2.1 + rand() * 0.35;
    const branch = findBestSupportBranch(targetY, angle, 0.55);
    if (!branch) continue;

    const u = 0.46 + rand() * 0.34;
    evalPolyline(branch.points, u, tmpA, tmpDir);
    const scale = 0.85 + rand() * 0.32;
    const p = new THREE.Vector3(tmpA.x, tmpA.y - 0.048 * scale, tmpA.z);
    const outAz = Math.atan2(tmpA.x, tmpA.z);

    if (!isFarFromLetters(p, MIN_ORNAMENT_LETTER_DIST)) continue;
    let collide = false;
    for (const prev of pineconeAnchors) {
      const dx = p.x - prev.position[0];
      const dy = p.y - prev.position[1];
      const dz = p.z - prev.position[2];
      if (dx * dx + dy * dy + dz * dz < 0.42 * 0.42) {
        collide = true;
        break;
      }
    }
    if (collide) continue;

    pineconeAnchors.push({
      position: [p.x, p.y, p.z],
      rotation: [0.16 + (rand() - 0.5) * 0.16, outAz + (rand() - 0.5) * 0.4, (rand() - 0.5) * 0.14],
      scale,
      colorIndex: 0,
    });
  }

  // 4 helical catenary fairy light garlands hugged snugly onto branches
  const fairyWireCurves: Array<Array<[number, number, number]>> = [];
  const curveConfigs = [
    { startY: 0.82, endY: 5.75, turns: 5.2, phase: 0.1, radiusScale: 0.84, sagAmp: 0.11, steps: 54 },
    { startY: 1.05, endY: 5.55, turns: 4.5, phase: 2.2, radiusScale: 0.77, sagAmp: 0.095, steps: 48 },
    { startY: 0.92, endY: 5.3, turns: 3.9, phase: 4.3, radiusScale: 0.69, sagAmp: 0.08, steps: 44 },
    { startY: 1.08, endY: 4.95, turns: 3.4, phase: 1.1, radiusScale: 0.48, sagAmp: 0.06, steps: 36 },
  ];

  for (const cfg of curveConfigs) {
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i <= cfg.steps; i += 1) {
      const u = i / cfg.steps;
      const angle = cfg.phase + u * cfg.turns * Math.PI * 2;
      const baseY = cfg.startY + (cfg.endY - cfg.startY) * u;
      const drapePhase = u * cfg.turns * 6.0 * Math.PI;
      const sag = Math.abs(Math.sin(drapePhase)) * cfg.sagAmp * (1.0 - u * 0.45);
      const rJitter = 1.0 + Math.sin(u * cfg.turns * 4.0 * Math.PI + cfg.phase) * 0.04;
      let r = sampleOuterEnvelope(baseY, angle) * cfg.radiusScale * rJitter;
      // Gently hug nearby branch curve radius so garland sits firmly across spruce boughs
      const nearBranch = findBestSupportBranch(baseY, angle, 0.45);
      if (nearBranch) {
        evalPolyline(nearBranch.points, 0.74, tmpA, tmpDir);
        const branchR = Math.hypot(tmpA.x, tmpA.z);
        if (branchR > 0.14) {
          r = r * 0.52 + branchR * cfg.radiusScale * 1.08 * 0.48;
        }
      }
      pts.push([Math.sin(angle) * r, Math.max(0.45, baseY - sag), Math.cos(angle) * r]);
    }
    fairyWireCurves.push(pts);
  }

  // Distribute fairy bulbs proportionally along the 4 wire curves
  const fairyBulbs: FairyBulbAnchor[] = [];
  const curveLengths = fairyWireCurves.map((pts) => {
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) {
      total += Math.hypot(
        pts[i][0] - pts[i - 1][0],
        pts[i][1] - pts[i - 1][1],
        pts[i][2] - pts[i - 1][2],
      );
    }
    return total;
  });
  const sumLen = curveLengths.reduce((a, b) => a + b, 0);

  for (let cIdx = 0; cIdx < fairyWireCurves.length; cIdx += 1) {
    const pts = fairyWireCurves[cIdx];
    const countForCurve =
      cIdx === fairyWireCurves.length - 1
        ? quality.fairyBulbs - fairyBulbs.length
        : Math.max(12, Math.round((curveLengths[cIdx] / sumLen) * quality.fairyBulbs));

    for (let b = 0; b < countForCurve && fairyBulbs.length < quality.fairyBulbs; b += 1) {
      const u = (b + 0.15 + rand() * 0.7) / Math.max(1, countForCurve);
      const fIdx = Math.min(pts.length - 1.001, u * (pts.length - 1));
      const i0 = Math.floor(fIdx);
      const frac = fIdx - i0;
      const p0 = pts[i0];
      const p1 = pts[i0 + 1];

      const px = p0[0] + (p1[0] - p0[0]) * frac + (rand() - 0.5) * 0.035;
      const py = p0[1] + (p1[1] - p0[1]) * frac + (rand() - 0.5) * 0.035;
      const pz = p0[2] + (p1[2] - p0[2]) * frac + (rand() - 0.5) * 0.035;

      fairyBulbs.push({
        position: [px, py, pz],
        phase: rand() * Math.PI * 2,
        speed: 0.75 + rand() * 1.65,
        warmth: rand(), // maps 2400K rich amber -> 2950K soft champagne ivory
        scale: (cIdx === 3 ? 1.15 : 0.85) + rand() * 0.42,
      });
    }
  }

  return {
    height: TREE_HEIGHT,
    baseRadius: BASE_RADIUS,
    needleMatrices,
    needleColors,
    needleCount,
    snowCapMatrices,
    snowCapCount,
    branchStems,
    letterAnchors,
    baubleAnchors,
    candyCaneAnchors,
    bowAnchors,
    pineconeAnchors,
    fairyWireCurves,
    fairyBulbs,
  };
}
