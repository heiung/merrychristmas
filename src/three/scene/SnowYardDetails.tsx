import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { QualityTier } from '../../types/scene';
import { getCourtyardPathX, getSnowGroundHeight } from './WinterEnvironment';

export interface SnowYardDetailsProps {
  enableShadows: boolean;
  tier: QualityTier;
  snowDriftGeometry: THREE.BufferGeometry;
  snowDriftMaterial: THREE.MeshStandardMaterial;
}

interface GiftSpec {
  pos: [number, number];
  size: [number, number, number];
  rotY: number;
  boxColor: string;
  ribbonColor: string;
}

const GIFT_CLUSTERS: GiftSpec[] = [
  // Front-left cluster (clearly visible outside lower boughs)
  { pos: [-1.55, 1.78], size: [0.56, 0.36, 0.5], rotY: 0.42, boxColor: '#7b1628', ribbonColor: '#e4c174' },
  { pos: [-2.12, 1.32], size: [0.46, 0.44, 0.44], rotY: -0.35, boxColor: '#162849', ribbonColor: '#d9b15f' },
  { pos: [-1.12, 2.05], size: [0.38, 0.25, 0.36], rotY: 0.24, boxColor: '#e5ddd0', ribbonColor: '#1f5139' },
  // Front-right cluster
  { pos: [1.62, 1.65], size: [0.54, 0.38, 0.48], rotY: -0.48, boxColor: '#184431', ribbonColor: '#c92337' },
  { pos: [2.18, 1.18], size: [0.44, 0.34, 0.42], rotY: 0.32, boxColor: '#c99c47', ribbonColor: '#781425' },
  { pos: [1.25, 2.12], size: [0.36, 0.28, 0.36], rotY: -0.2, boxColor: '#9c1c2e', ribbonColor: '#f0e4cc' },
  // Rear-left accent cluster
  { pos: [-1.85, -1.55], size: [0.5, 0.36, 0.46], rotY: 0.65, boxColor: '#172b4d', ribbonColor: '#e8c980' },
];

const LANTERN_POSITIONS: Array<[number, number]> = [
  [-3.35, 3.05],
  [3.55, 2.55],
  [-4.35, -2.55],
];

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildLanternGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const h = size / 2;
    const grad = ctx.createRadialGradient(h, h, 2, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 198, 108, 0.65)');
    grad.addColorStop(0.36, 'rgba(255, 168, 72, 0.32)');
    grad.addColorStop(0.72, 'rgba(255, 138, 48, 0.08)');
    grad.addColorStop(1.0, 'rgba(255, 120, 32, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildSteppingStoneGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.36, 0.4, 0.09, 7, 1);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const wobble = 1.0 + Math.sin(ang * 3.0 + 0.7) * 0.12 + Math.cos(ang * 2.0 - 0.5) * 0.08;
    pos.setXYZ(i, x * wobble * 1.18, y, z * wobble * 0.86);
  }
  geo.computeVertexNormals();
  return geo;
}

interface SharedYardGeos {
  unitBox: THREE.BoxGeometry;
  bowTorus: THREE.TorusGeometry;
  bowKnot: THREE.SphereGeometry;
  lanternPost: THREE.CylinderGeometry;
  lanternRoof: THREE.ConeGeometry;
  lanternCap: THREE.SphereGeometry;
  candleCyl: THREE.CylinderGeometry;
  candleFlame: THREE.ConeGeometry;
  glowPlane: THREE.PlaneGeometry;
}

interface LuxuryGiftProps {
  spec: GiftSpec;
  enableShadows: boolean;
  geos: SharedYardGeos;
  boxMat: THREE.MeshStandardMaterial;
  ribbonMat: THREE.MeshPhysicalMaterial;
  snowMaterial: THREE.MeshStandardMaterial;
  snowGeometry: THREE.BufferGeometry;
}

function LuxuryGift({
  spec,
  enableShadows,
  geos,
  boxMat,
  ribbonMat,
  snowMaterial,
  snowGeometry,
}: LuxuryGiftProps) {
  const [w, h, d] = spec.size;
  const groundY = getSnowGroundHeight(spec.pos[0], spec.pos[1]);
  const ribbonW = Math.min(w, d) * 0.14;
  const lidH = Math.max(0.048, h * 0.19);

  return (
    <group
      position={[spec.pos[0], groundY - 0.012, spec.pos[1]]}
      rotation={[0, spec.rotY, 0]}
    >
      {/* Box body */}
      <mesh
        geometry={geos.unitBox}
        material={boxMat}
        position={[0, h * 0.5, 0]}
        scale={[w, h, d]}
        castShadow={enableShadows}
        receiveShadow={enableShadows}
      />

      {/* Fitted overhanging lid */}
      <mesh
        geometry={geos.unitBox}
        material={boxMat}
        position={[0, h - lidH * 0.42, 0]}
        scale={[w + 0.028, lidH, d + 0.028]}
        castShadow={enableShadows}
        receiveShadow={enableShadows}
      />

      {/* Cross satin ribbons */}
      <mesh
        geometry={geos.unitBox}
        material={ribbonMat}
        position={[0, h * 0.5 + 0.008, 0]}
        scale={[w + 0.038, h + 0.015, ribbonW]}
        receiveShadow={enableShadows}
      />
      <mesh
        geometry={geos.unitBox}
        material={ribbonMat}
        position={[0, h * 0.5 + 0.008, 0]}
        scale={[ribbonW, h + 0.015, d + 0.038]}
        receiveShadow={enableShadows}
      />

      {/* Sculpted double-loop bow */}
      <group position={[0, h + 0.026, 0]}>
        <mesh
          geometry={geos.bowTorus}
          material={ribbonMat}
          position={[-0.048, 0.028, 0]}
          rotation={[0.1, 0.22, 0.52]}
        />
        <mesh
          geometry={geos.bowTorus}
          material={ribbonMat}
          position={[0.048, 0.028, 0]}
          rotation={[0.1, -0.22, -0.52]}
        />
        <mesh geometry={geos.bowKnot} material={ribbonMat} position={[0, 0.016, 0]} />
      </group>

      {/* Thin sculpted snow dusting resting on lid corner */}
      <mesh
        geometry={snowGeometry}
        material={snowMaterial}
        position={[w * 0.16, h + 0.016, -d * 0.15]}
        scale={[w * 0.34, 0.028, d * 0.32]}
        receiveShadow={enableShadows}
      />
    </group>
  );
}

interface SnowLanternProps {
  position: [number, number];
  enableShadows: boolean;
  geos: SharedYardGeos;
  ironMat: THREE.MeshStandardMaterial;
  cedarMat: THREE.MeshStandardMaterial;
  candleMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  snowGeometry: THREE.BufferGeometry;
  snowMaterial: THREE.MeshStandardMaterial;
}

function SnowLantern({
  position,
  enableShadows,
  geos,
  ironMat,
  cedarMat,
  candleMat,
  glowMat,
  snowGeometry,
  snowMaterial,
}: SnowLanternProps) {
  const groundY = getSnowGroundHeight(position[0], position[1]);
  const postH = 0.88;
  const housingY = postH + 0.18;

  return (
    <group position={[position[0], groundY - 0.03, position[1]]}>
      {/* Firm dark cedar post */}
      <mesh
        geometry={geos.lanternPost}
        material={cedarMat}
        position={[0, postH * 0.5, 0]}
        castShadow={enableShadows}
        receiveShadow={enableShadows}
      />

      {/* Iron mounting collar & lantern base tray */}
      <mesh
        geometry={geos.unitBox}
        material={ironMat}
        position={[0, postH + 0.01, 0]}
        scale={[0.24, 0.04, 0.24]}
        castShadow={enableShadows}
      />

      {/* 4 slender wrought-iron corner bars */}
      {[
        [-0.095, -0.095],
        [0.095, -0.095],
        [-0.095, 0.095],
        [0.095, 0.095],
      ].map(([cx, cz], idx) => (
        <mesh
          key={idx}
          geometry={geos.unitBox}
          material={ironMat}
          position={[cx, housingY, cz]}
          scale={[0.02, 0.3, 0.02]}
          castShadow={enableShadows}
        />
      ))}

      {/* Warm glowing amber candle core (subtle tight bloom via HDR toneMapped: false) */}
      <mesh geometry={geos.candleCyl} material={candleMat} position={[0, housingY - 0.015, 0]} />
      <mesh geometry={geos.candleFlame} material={candleMat} position={[0, housingY + 0.08, 0]} />

      {/* Sloped iron lantern roof */}
      <mesh
        geometry={geos.lanternRoof}
        material={ironMat}
        position={[0, housingY + 0.19, 0]}
        rotation={[0, Math.PI / 4, 0]}
        castShadow={enableShadows}
      />
      <mesh geometry={geos.lanternCap} material={ironMat} position={[0, housingY + 0.27, 0]} />

      {/* Sculpted snow cap resting on lantern roof */}
      <mesh
        geometry={snowGeometry}
        material={snowMaterial}
        position={[0, housingY + 0.22, 0]}
        scale={[0.17, 0.055, 0.17]}
      />

      {/* Bright cozy warm amber light pool disc on the snow underneath (zero pointLight cost) */}
      <mesh
        geometry={geos.glowPlane}
        material={glowMat}
        position={[0, 0.048, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      />
    </group>
  );
}

export function SnowYardDetails({
  enableShadows,
  tier,
  snowDriftGeometry,
  snowDriftMaterial,
}: SnowYardDetailsProps) {
  const stonesRef = useRef<THREE.InstancedMesh>(null);
  const stoneSnowRef = useRef<THREE.InstancedMesh>(null);
  const fencePostsRef = useRef<THREE.InstancedMesh>(null);
  const fenceRailsRef = useRef<THREE.InstancedMesh>(null);
  const fenceCapsRef = useRef<THREE.InstancedMesh>(null);
  const pineTrunksRef = useRef<THREE.InstancedMesh>(null);
  const pineLowerRef = useRef<THREE.InstancedMesh>(null);
  const pineMidRef = useRef<THREE.InstancedMesh>(null);
  const pineTopRef = useRef<THREE.InstancedMesh>(null);
  const pineSnowLowerRef = useRef<THREE.InstancedMesh>(null);
  const pineSnowMidRef = useRef<THREE.InstancedMesh>(null);
  const pineSnowTopRef = useRef<THREE.InstancedMesh>(null);
  const yardBanksRef = useRef<THREE.InstancedMesh>(null);

  const glowTex = useMemo(() => buildLanternGlowTexture(), []);
  const steppingStoneGeo = useMemo(() => buildSteppingStoneGeometry(), []);
  const postGeo = useMemo(() => new THREE.CylinderGeometry(0.068, 0.078, 0.88, 7), []);
  const railGeo = useMemo(() => new THREE.BoxGeometry(1, 0.075, 0.055), []);
  const pineTrunkGeo = useMemo(() => new THREE.CylinderGeometry(0.11, 0.19, 1.0, 6), []);
  const pineConeGeo = useMemo(() => new THREE.ConeGeometry(1, 1, 7), []);

  const sharedGeos = useMemo<SharedYardGeos>(
    () => ({
      unitBox: new THREE.BoxGeometry(1, 1, 1),
      bowTorus: new THREE.TorusGeometry(0.048, 0.014, 7, 14),
      bowKnot: new THREE.SphereGeometry(0.025, 8, 6),
      lanternPost: new THREE.CylinderGeometry(0.055, 0.068, 0.88, 7),
      lanternRoof: new THREE.ConeGeometry(0.23, 0.13, 4),
      lanternCap: new THREE.SphereGeometry(0.025, 7, 6),
      candleCyl: new THREE.CylinderGeometry(0.042, 0.046, 0.15, 8),
      candleFlame: new THREE.ConeGeometry(0.024, 0.065, 6),
      glowPlane: new THREE.PlaneGeometry(3.2, 3.2),
    }),
    [],
  );

  // Pooled materials by color hex so gifts share GPU state instead of creating ~40 duplicates
  const giftBoxMats = useMemo(() => {
    const map = new Map<string, THREE.MeshStandardMaterial>();
    for (const g of GIFT_CLUSTERS) {
      if (!map.has(g.boxColor)) {
        map.set(
          g.boxColor,
          new THREE.MeshStandardMaterial({
            color: g.boxColor,
            roughness: 0.58,
            metalness: 0.08,
          }),
        );
      }
    }
    return map;
  }, []);

  const giftRibbonMats = useMemo(() => {
    const map = new Map<string, THREE.MeshPhysicalMaterial>();
    for (const g of GIFT_CLUSTERS) {
      if (!map.has(g.ribbonColor)) {
        map.set(
          g.ribbonColor,
          new THREE.MeshPhysicalMaterial({
            color: g.ribbonColor,
            roughness: 0.3,
            metalness: 0.58,
            clearcoat: 0.42,
          }),
        );
      }
    }
    return map;
  }, []);

  const ironMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#202630',
        roughness: 0.42,
        metalness: 0.78,
      }),
    [],
  );

  const cedarMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#3c291e',
        roughness: 0.88,
        metalness: 0.04,
      }),
    [],
  );

  const candleMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(2.1, 1.45, 0.55),
        toneMapped: false,
      }),
    [],
  );

  const lanternGlowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [glowTex],
  );

  const slateMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#5e6e82',
        roughness: 0.88,
        metalness: 0.05,
      }),
    [],
  );

  const distantPineMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#1b3536',
        roughness: 0.96,
        metalness: 0.0,
      }),
    [],
  );

  const distantPineSnowMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#7e96b2',
        roughness: 0.95,
        metalness: 0.0,
      }),
    [],
  );

  // Precompute deterministic layout arrays
  const steppingStones = useMemo(() => {
    const arr: Array<{ pos: [number, number, number]; rotY: number; scl: [number, number, number] }> = [];
    for (let i = 0; i < 8; i += 1) {
      const z = 2.95 + (i / 7) * 4.7;
      const sideOffset = (i % 2 === 0 ? -1 : 1) * 0.24;
      const x = getCourtyardPathX(z) + sideOffset;
      const y = getSnowGroundHeight(x, z) + 0.015;
      const sx = 0.86 + (i % 3) * 0.09;
      const sz = 0.84 + ((i + 1) % 3) * 0.08;
      arr.push({ pos: [x, y, z], rotY: i * 1.13 + 0.4, scl: [sx, 1, sz] });
    }
    return arr;
  }, []);

  const fenceData = useMemo(() => {
    const posts: Array<[number, number, number]> = [];
    const rails: Array<{ pos: [number, number, number]; rotY: number; len: number }> = [];
    const caps: Array<{ pos: [number, number, number]; rotY: number; len: number }> = [];

    const buildArc = (startAngle: number, endAngle: number, radius: number, segments: number) => {
      const pts: Array<[number, number, number]> = [];
      for (let i = 0; i <= segments; i += 1) {
        const t = i / segments;
        const a = startAngle + (endAngle - startAngle) * t;
        const x = Math.sin(a) * radius;
        const z = Math.cos(a) * radius;
        const y = getSnowGroundHeight(x, z);
        pts.push([x, y, z]);
        posts.push([x, y + 0.36, z]);
      }
      for (let i = 0; i < segments; i += 1) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const mx = (p0[0] + p1[0]) * 0.5;
        const my = (p0[1] + p1[1]) * 0.5;
        const mz = (p0[2] + p1[2]) * 0.5;
        const dx = p1[0] - p0[0];
        const dz = p1[2] - p0[2];
        const len = Math.hypot(dx, dz) + 0.08;
        const rotY = Math.atan2(dx, dz) + Math.PI * 0.5;
        rails.push({ pos: [mx, my + 0.6, mz], rotY, len });
        rails.push({ pos: [mx, my + 0.31, mz], rotY, len });
        caps.push({ pos: [mx, my + 0.655, mz], rotY, len: len * 0.46 });
      }
    };

    buildArc(Math.PI * 0.68, Math.PI * 1.12, 8.8, 5);
    buildArc(-Math.PI * 1.12, -Math.PI * 0.68, 8.9, 5);

    return { posts, rails, caps };
  }, []);

  const pineData = useMemo(() => {
    const innerTarget = tier === 'low' ? 12 : 20;
    const outerTarget = tier === 'low' ? 10 : 22;
    const rand = seededRand(20261224);
    const items: Array<{ x: number; y: number; z: number; h: number; r: number }> = [];

    // Keep all pines strictly outside max camera orbit radius (~26.15m) so zooming out never clips into a tree
    // Inner midground pine ring grounding the rolling alpine hills
    let attempts = 0;
    while (items.length < innerTarget && attempts < 260) {
      attempts += 1;
      const a = rand() * Math.PI * 2;
      const radius = 28.5 + rand() * 11.0;
      const x = Math.sin(a) * radius;
      const z = Math.cos(a) * radius;
      if (z > 10.0 && Math.abs(x) < 7.0) continue;
      const tooClose = items.some((p) => Math.hypot(p.x - x, p.z - z) < 4.0);
      if (tooClose) continue;
      const y = getSnowGroundHeight(x, z) - 0.14;
      const h = 4.8 + rand() * 2.8;
      const r = 1.35 + rand() * 0.7;
      items.push({ x, y, z, h, r });
    }

    // Misty outer alpine forest ring fading into horizon fog (shares same 7 InstancedMeshes)
    attempts = 0;
    const totalTarget = innerTarget + outerTarget;
    while (items.length < totalTarget && attempts < 360) {
      attempts += 1;
      const a = rand() * Math.PI * 2;
      const radius = 42.0 + rand() * 26.0;
      const x = Math.sin(a) * radius;
      const z = Math.cos(a) * radius;
      if (z > 10.0 && Math.abs(x) < 8.5) continue;
      const tooClose = items.some((p) => Math.hypot(p.x - x, p.z - z) < 5.0);
      if (tooClose) continue;
      const y = getSnowGroundHeight(x, z) - 0.2;
      const h = 5.8 + rand() * 3.8;
      const r = 1.55 + rand() * 0.85;
      items.push({ x, y, z, h, r });
    }

    return items;
  }, [tier]);

  const snowBanks = useMemo(() => {
    const specs: Array<{ pos: [number, number]; scl: [number, number, number]; rot: number }> = [
      { pos: [-1.75, 1.48], scl: [0.68, 0.18, 0.56], rot: 0.4 },
      { pos: [1.72, 1.52], scl: [0.66, 0.17, 0.54], rot: 1.8 },
      { pos: [-1.82, -1.6], scl: [0.58, 0.16, 0.48], rot: 2.5 },
      { pos: [-3.35, 3.05], scl: [0.58, 0.18, 0.52], rot: 0.9 },
      { pos: [3.55, 2.55], scl: [0.6, 0.18, 0.54], rot: 2.1 },
      { pos: [-4.35, -2.55], scl: [0.64, 0.2, 0.56], rot: 3.8 },
      { pos: [-1.85, 3.6], scl: [0.92, 0.13, 0.7], rot: 0.3 },
      { pos: [1.95, 3.8], scl: [0.95, 0.14, 0.72], rot: 1.4 },
      { pos: [-2.15, 5.4], scl: [1.1, 0.15, 0.82], rot: 2.2 },
      { pos: [2.25, 5.6], scl: [1.05, 0.14, 0.78], rot: 0.7 },
      { pos: [-2.45, 7.1], scl: [1.18, 0.16, 0.84], rot: 1.9 },
      { pos: [2.4, 7.25], scl: [1.14, 0.15, 0.8], rot: 3.1 },
      { pos: [5.4, -6.9], scl: [0.95, 0.24, 0.68], rot: 0.5 },
      { pos: [-5.6, -6.7], scl: [0.98, 0.25, 0.7], rot: 1.7 },
    ];
    return specs.map((b) => ({
      pos: [b.pos[0], getSnowGroundHeight(b.pos[0], b.pos[1]) - 0.02, b.pos[1]] as [number, number, number],
      scl: b.scl,
      rot: b.rot,
    }));
  }, []);

  useLayoutEffect(() => {
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3();

    if (stonesRef.current && stoneSnowRef.current) {
      steppingStones.forEach((s, i) => {
        pos.set(s.pos[0], s.pos[1], s.pos[2]);
        euler.set(0, s.rotY, 0);
        quat.setFromEuler(euler);
        scl.set(s.scl[0], s.scl[1], s.scl[2]);
        mat.compose(pos, quat, scl);
        stonesRef.current!.setMatrixAt(i, mat);

        const side = i % 2 === 0 ? -1 : 1;
        pos.set(s.pos[0] + side * 0.26, s.pos[1] - 0.01, s.pos[2] - 0.14);
        scl.set(0.24, 0.06, 0.2);
        mat.compose(pos, quat, scl);
        stoneSnowRef.current!.setMatrixAt(i, mat);
      });
      stonesRef.current.count = steppingStones.length;
      stonesRef.current.instanceMatrix.needsUpdate = true;
      stoneSnowRef.current.count = steppingStones.length;
      stoneSnowRef.current.instanceMatrix.needsUpdate = true;
    }

    if (fencePostsRef.current && fenceRailsRef.current && fenceCapsRef.current) {
      quat.identity();
      scl.set(1, 1, 1);
      fenceData.posts.forEach((p, i) => {
        pos.set(p[0], p[1], p[2]);
        mat.compose(pos, quat, scl);
        fencePostsRef.current!.setMatrixAt(i, mat);
      });
      fencePostsRef.current.count = fenceData.posts.length;
      fencePostsRef.current.instanceMatrix.needsUpdate = true;

      fenceData.rails.forEach((r, i) => {
        pos.set(r.pos[0], r.pos[1], r.pos[2]);
        euler.set(0, r.rotY, 0);
        quat.setFromEuler(euler);
        scl.set(r.len, 1, 1);
        mat.compose(pos, quat, scl);
        fenceRailsRef.current!.setMatrixAt(i, mat);
      });
      fenceRailsRef.current.count = fenceData.rails.length;
      fenceRailsRef.current.instanceMatrix.needsUpdate = true;

      fenceData.caps.forEach((c, i) => {
        pos.set(c.pos[0], c.pos[1], c.pos[2]);
        euler.set(0, c.rotY, 0);
        quat.setFromEuler(euler);
        scl.set(c.len, 0.048, 0.068);
        mat.compose(pos, quat, scl);
        fenceCapsRef.current!.setMatrixAt(i, mat);
      });
      fenceCapsRef.current.count = fenceData.caps.length;
      fenceCapsRef.current.instanceMatrix.needsUpdate = true;
    }

    if (
      pineTrunksRef.current &&
      pineLowerRef.current &&
      pineMidRef.current &&
      pineTopRef.current &&
      pineSnowLowerRef.current &&
      pineSnowMidRef.current &&
      pineSnowTopRef.current
    ) {
      quat.identity();
      pineData.forEach((p, i) => {
        pos.set(p.x, p.y + p.h * 0.16, p.z);
        scl.set(p.r * 0.52, p.h * 0.34, p.r * 0.52);
        mat.compose(pos, quat, scl);
        pineTrunksRef.current!.setMatrixAt(i, mat);

        pos.set(p.x, p.y + p.h * 0.36, p.z);
        scl.set(p.r, p.h * 0.42, p.r);
        mat.compose(pos, quat, scl);
        pineLowerRef.current!.setMatrixAt(i, mat);

        pos.set(p.x, p.y + p.h * 0.47, p.z);
        scl.set(p.r * 0.8, p.h * 0.22, p.r * 0.8);
        mat.compose(pos, quat, scl);
        pineSnowLowerRef.current!.setMatrixAt(i, mat);

        pos.set(p.x, p.y + p.h * 0.62, p.z);
        scl.set(p.r * 0.78, p.h * 0.38, p.r * 0.78);
        mat.compose(pos, quat, scl);
        pineMidRef.current!.setMatrixAt(i, mat);

        pos.set(p.x, p.y + p.h * 0.72, p.z);
        scl.set(p.r * 0.6, p.h * 0.2, p.r * 0.6);
        mat.compose(pos, quat, scl);
        pineSnowMidRef.current!.setMatrixAt(i, mat);

        pos.set(p.x, p.y + p.h * 0.85, p.z);
        scl.set(p.r * 0.52, p.h * 0.32, p.r * 0.52);
        mat.compose(pos, quat, scl);
        pineTopRef.current!.setMatrixAt(i, mat);

        pos.set(p.x, p.y + p.h * 0.92, p.z);
        scl.set(p.r * 0.4, p.h * 0.18, p.r * 0.4);
        mat.compose(pos, quat, scl);
        pineSnowTopRef.current!.setMatrixAt(i, mat);
      });

      const n = pineData.length;
      [
        pineTrunksRef.current,
        pineLowerRef.current,
        pineMidRef.current,
        pineTopRef.current,
        pineSnowLowerRef.current,
        pineSnowMidRef.current,
        pineSnowTopRef.current,
      ].forEach((mesh) => {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      });
    }

    if (yardBanksRef.current) {
      snowBanks.forEach((b, i) => {
        pos.set(b.pos[0], b.pos[1], b.pos[2]);
        euler.set(0, b.rot, 0);
        quat.setFromEuler(euler);
        scl.set(b.scl[0], b.scl[1], b.scl[2]);
        mat.compose(pos, quat, scl);
        yardBanksRef.current!.setMatrixAt(i, mat);
      });
      yardBanksRef.current.count = snowBanks.length;
      yardBanksRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [steppingStones, fenceData, pineData, snowBanks]);

  useEffect(() => {
    return () => {
      glowTex.dispose();
      steppingStoneGeo.dispose();
      postGeo.dispose();
      railGeo.dispose();
      pineTrunkGeo.dispose();
      pineConeGeo.dispose();
      Object.values(sharedGeos).forEach((g) => g.dispose());
      giftBoxMats.forEach((m) => m.dispose());
      giftRibbonMats.forEach((m) => m.dispose());
      ironMat.dispose();
      cedarMat.dispose();
      candleMat.dispose();
      lanternGlowMat.dispose();
      slateMat.dispose();
      distantPineMat.dispose();
      distantPineSnowMat.dispose();
    };
  }, [
    glowTex,
    steppingStoneGeo,
    postGeo,
    railGeo,
    pineTrunkGeo,
    pineConeGeo,
    sharedGeos,
    giftBoxMats,
    giftRibbonMats,
    ironMat,
    cedarMat,
    candleMat,
    lanternGlowMat,
    slateMat,
    distantPineMat,
    distantPineSnowMat,
  ]);

  return (
    <group name="snow-yard-details">
      {/* 7 visible luxury wrapped gift boxes using shared geometries & pooled materials */}
      {GIFT_CLUSTERS.map((spec, idx) => (
        <LuxuryGift
          key={idx}
          spec={spec}
          enableShadows={enableShadows}
          geos={sharedGeos}
          boxMat={giftBoxMats.get(spec.boxColor)!}
          ribbonMat={giftRibbonMats.get(spec.ribbonColor)!}
          snowMaterial={snowDriftMaterial}
          snowGeometry={snowDriftGeometry}
        />
      ))}

      {/* 3 glowing vintage wrought-iron snow lanterns (warm ground glow pools, zero extra pointLights) */}
      {LANTERN_POSITIONS.map((p, idx) => (
        <SnowLantern
          key={idx}
          position={p}
          enableShadows={enableShadows}
          geos={sharedGeos}
          ironMat={ironMat}
          cedarMat={cedarMat}
          candleMat={candleMat}
          glowMat={lanternGlowMat}
          snowGeometry={snowDriftGeometry}
          snowMaterial={snowDriftMaterial}
        />
      ))}

      {/* 8 frosted slate stepping stones lining the winding snow path */}
      <instancedMesh
        ref={stonesRef}
        args={[steppingStoneGeo, slateMat, steppingStones.length]}
        frustumCulled={false}
        receiveShadow={enableShadows}
      />
      <instancedMesh
        ref={stoneSnowRef}
        args={[snowDriftGeometry, snowDriftMaterial, steppingStones.length]}
        frustumCulled={false}
        receiveShadow={enableShadows}
      />

      {/* Rustic snow-capped split-rail fence arcs framing rear midground */}
      <instancedMesh
        ref={fencePostsRef}
        args={[postGeo, cedarMat, fenceData.posts.length]}
        frustumCulled={false}
        castShadow={enableShadows}
        receiveShadow={enableShadows}
      />
      <instancedMesh
        ref={fenceRailsRef}
        args={[railGeo, cedarMat, fenceData.rails.length]}
        frustumCulled={false}
        castShadow={enableShadows}
        receiveShadow={enableShadows}
      />
      <instancedMesh
        ref={fenceCapsRef}
        args={[snowDriftGeometry, snowDriftMaterial, fenceData.caps.length]}
        frustumCulled={false}
        receiveShadow={enableShadows}
      />

      {/* Distant alpine snow-laden pine forest ring grounding the horizon */}
      <instancedMesh
        ref={pineTrunksRef}
        args={[pineTrunkGeo, cedarMat, pineData.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={pineLowerRef}
        args={[pineConeGeo, distantPineMat, pineData.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={pineMidRef}
        args={[pineConeGeo, distantPineMat, pineData.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={pineTopRef}
        args={[pineConeGeo, distantPineMat, pineData.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={pineSnowLowerRef}
        args={[pineConeGeo, distantPineSnowMat, pineData.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={pineSnowMidRef}
        args={[pineConeGeo, distantPineSnowMat, pineData.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={pineSnowTopRef}
        args={[pineConeGeo, distantPineSnowMat, pineData.length]}
        frustumCulled={false}
      />

      {/* Natural sculpted snow banks hugging gifts, lanterns, path edges & fence */}
      <instancedMesh
        ref={yardBanksRef}
        args={[snowDriftGeometry, snowDriftMaterial, snowBanks.length]}
        frustumCulled={false}
        receiveShadow={enableShadows}
      />
    </group>
  );
}
