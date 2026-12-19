import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OrnamentAnchor, QualityTier, TreeStructureData } from '../../types/scene';
import { createCandyCaneTexture } from '../textures/proceduralTextures';
import { applyNormalSnowShader } from '../textures/snowShader';

interface TreeDecorationsProps {
  data: TreeStructureData;
  reducedMotion: boolean;
  enableShadows: boolean;
  tier?: QualityTier;
}

// Pre-allocated scratch objects outside useFrame
const _scratchColor = new THREE.Color();
const _warmLow = new THREE.Color('#ff8b24'); // ~2400K deep amber gold
const _warmHigh = new THREE.Color('#ffd38a'); // ~2950K champagne warm white
const _tmpMat = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpScale = new THREE.Vector3();

function prepForMerge(input: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = input.index ? input.toNonIndexed() : input.clone();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const posAttr = g.getAttribute('position');
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(posAttr.count * 2), 2));
  }
  // Keep only position, normal, uv so attributes match across merged parts
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  input.dispose();
  return g;
}

function buildTeardropBulbGeometry(): THREE.BufferGeometry {
  // Crisp faceted glass teardrop fairy bulb (distinct lamp shape, not a blurry streak)
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.004, -0.025),
    new THREE.Vector2(0.013, -0.019),
    new THREE.Vector2(0.021, -0.007),
    new THREE.Vector2(0.019, 0.008),
    new THREE.Vector2(0.011, 0.02),
    new THREE.Vector2(0.004, 0.025),
    new THREE.Vector2(0.001, 0.026),
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.computeVertexNormals();
  return geo;
}

function buildBaubleCapGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const cap = new THREE.CylinderGeometry(0.24, 0.3, 0.3, 10);
  cap.translate(0, 0.04, 0);
  parts.push(prepForMerge(cap));

  const rim = new THREE.TorusGeometry(0.28, 0.045, 6, 12);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, -0.09, 0);
  parts.push(prepForMerge(rim));

  const loop = new THREE.TorusGeometry(0.16, 0.032, 6, 12);
  loop.translate(0, 0.28, 0);
  parts.push(prepForMerge(loop));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) {
    throw new Error('Failed to merge bauble crown cap geometry');
  }
  return merged;
}

function buildCandyCaneGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.22, 0),
    new THREE.Vector3(0, -0.09, 0),
    new THREE.Vector3(0, 0.04, 0),
    new THREE.Vector3(0.008, 0.1, 0),
    new THREE.Vector3(0.042, 0.132, 0),
    new THREE.Vector3(0.082, 0.118, 0),
    new THREE.Vector3(0.098, 0.072, 0),
  ]);

  const tube = new THREE.TubeGeometry(curve, 26, 0.017, 10, false);
  const bottomCap = new THREE.SphereGeometry(0.017, 8, 6);
  bottomCap.translate(0, -0.22, 0);
  const topCap = new THREE.SphereGeometry(0.017, 8, 6);
  topCap.translate(0.098, 0.072, 0);

  const parts = [prepForMerge(tube), prepForMerge(bottomCap), prepForMerge(topCap)];
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) {
    throw new Error('Failed to merge candy cane geometry');
  }
  return merged;
}

function buildVelvetBowGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Left & right arched ribbon loops
  for (const side of [-1, 1]) {
    const loopCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0.012),
      new THREE.Vector3(side * 0.068, 0.062, 0.03),
      new THREE.Vector3(side * 0.125, 0.018, 0.015),
      new THREE.Vector3(side * 0.088, -0.036, 0.004),
      new THREE.Vector3(0, -0.006, 0.008),
    ]);
    const loop = new THREE.TubeGeometry(loopCurve, 18, 0.022, 8, false);
    loop.scale(1, 1, 0.56);
    parts.push(prepForMerge(loop));

    // Draped ribbon tail
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.012, -0.016, 0.008),
      new THREE.Vector3(side * 0.044, -0.095, 0.018),
      new THREE.Vector3(side * 0.076, -0.178, 0.01),
    ]);
    const tail = new THREE.TubeGeometry(tailCurve, 12, 0.019, 6, false);
    tail.scale(1, 1, 0.42);
    parts.push(prepForMerge(tail));
  }

  // Soft cinched center knot
  const knot = new THREE.SphereGeometry(0.034, 10, 8);
  knot.scale(1.05, 0.92, 0.78);
  knot.translate(0, 0, 0.015);
  parts.push(prepForMerge(knot));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) {
    throw new Error('Failed to merge velvet bow geometry');
  }
  return merged;
}

function buildPineconeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const colors: number[] = [];

  const cedarDark = new THREE.Color('#3f2415');
  const cedarWarm = new THREE.Color('#6a4026');
  const frostTip = new THREE.Color('#a8bad0');
  const tmpC = new THREE.Color();

  const addPartWithColor = (rawGeo: THREE.BufferGeometry, frostAmount: number): void => {
    const g = prepForMerge(rawGeo);
    const posAttr = g.getAttribute('position');
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < posAttr.count; i += 1) {
      const y = posAttr.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const span = Math.max(0.001, maxY - minY);
    for (let i = 0; i < posAttr.count; i += 1) {
      const ty = (posAttr.getY(i) - minY) / span;
      tmpC.lerpColors(cedarDark, cedarWarm, Math.min(1, ty * 1.1));
      if (frostAmount > 0 && ty < 0.35) {
        tmpC.lerp(frostTip, frostAmount * (1 - ty / 0.35));
      }
      colors.push(tmpC.r, tmpC.g, tmpC.b);
    }
    parts.push(g);
  };

  // Central woody core
  const core = new THREE.CylinderGeometry(0.014, 0.036, 0.165, 8);
  core.translate(0, -0.02, 0);
  addPartWithColor(core, 0);

  // 6 staggered fluted rings of overlapping scales
  const layers = [
    { y: 0.042, radius: 0.032, count: 6, scaleW: 0.022, scaleL: 0.038, tilt: 0.85, frost: 0.25 },
    { y: 0.016, radius: 0.046, count: 8, scaleW: 0.025, scaleL: 0.044, tilt: 0.96, frost: 0.38 },
    { y: -0.014, radius: 0.052, count: 8, scaleW: 0.027, scaleL: 0.048, tilt: 1.05, frost: 0.45 },
    { y: -0.045, radius: 0.048, count: 8, scaleW: 0.025, scaleL: 0.044, tilt: 1.02, frost: 0.38 },
    { y: -0.074, radius: 0.038, count: 6, scaleW: 0.022, scaleL: 0.038, tilt: 0.9, frost: 0.32 },
    { y: -0.098, radius: 0.024, count: 5, scaleW: 0.018, scaleL: 0.032, tilt: 0.72, frost: 0.28 },
  ];

  layers.forEach((layer, li) => {
    const phase = (li % 2) * (Math.PI / layer.count);
    for (let k = 0; k < layer.count; k += 1) {
      const a = phase + (k / layer.count) * Math.PI * 2;
      const scaleGeo = new THREE.SphereGeometry(1, 6, 5);
      scaleGeo.scale(layer.scaleW, layer.scaleL, layer.scaleW * 0.42);
      scaleGeo.rotateX(-layer.tilt);
      scaleGeo.rotateY(a);
      scaleGeo.translate(
        Math.sin(a) * layer.radius * 0.65,
        layer.y,
        Math.cos(a) * layer.radius * 0.65,
      );
      addPartWithColor(scaleGeo, layer.frost);
    }
  });

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) {
    throw new Error('Failed to merge pinecone geometry');
  }
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

function populateOrnamentMatrices(mesh: THREE.InstancedMesh, anchors: OrnamentAnchor[]): void {
  for (let i = 0; i < anchors.length; i += 1) {
    const a = anchors[i];
    _tmpPos.set(a.position[0], a.position[1], a.position[2]);
    _tmpEuler.set(a.rotation[0], a.rotation[1], a.rotation[2]);
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpScale.setScalar(a.scale);
    _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
    mesh.setMatrixAt(i, _tmpMat);
  }
  mesh.count = anchors.length;
  mesh.instanceMatrix.needsUpdate = true;
}

export function TreeDecorations({
  data,
  reducedMotion,
  enableShadows,
  tier = 'high',
}: TreeDecorationsProps) {
  const bulbMeshRef = useRef<THREE.InstancedMesh>(null);
  const socketMeshRef = useRef<THREE.InstancedMesh>(null);
  const crimsonMeshRef = useRef<THREE.InstancedMesh>(null);
  const goldMeshRef = useRef<THREE.InstancedMesh>(null);
  const silverMeshRef = useRef<THREE.InstancedMesh>(null);
  const capMeshRef = useRef<THREE.InstancedMesh>(null);
  const candyMeshRef = useRef<THREE.InstancedMesh>(null);
  const bowMeshRef = useRef<THREE.InstancedMesh>(null);
  const pineconeMeshRef = useRef<THREE.InstancedMesh>(null);
  const elapsedRef = useRef(0);

  const candyTex = useMemo(() => createCandyCaneTexture(), []);

  // Partition baubles by color index
  const { crimsonBaubles, goldBaubles, silverBaubles } = useMemo(() => {
    const crimson: OrnamentAnchor[] = [];
    const gold: OrnamentAnchor[] = [];
    const silver: OrnamentAnchor[] = [];
    for (const b of data.baubleAnchors) {
      if (b.colorIndex === 0) crimson.push(b);
      else if (b.colorIndex === 1) gold.push(b);
      else silver.push(b);
    }
    return { crimsonBaubles: crimson, goldBaubles: gold, silverBaubles: silver };
  }, [data.baubleAnchors]);

  // Slim dark-pine insulated fairy wire blending naturally among spruce needles
  const wireGeometries = useMemo(() => {
    return data.fairyWireCurves.map((pts) => {
      const vectors = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const curve = new THREE.CatmullRomCurve3(vectors);
      return new THREE.TubeGeometry(curve, 128, 0.0048, 5, false);
    });
  }, [data.fairyWireCurves]);

  const wireMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#182d21',
        roughness: 0.78,
        metalness: 0.14,
      }),
    [],
  );

  // Crisp distinct HDR fairy bulbs + physical dark-brass socket collars
  const bulbGeometry = useMemo(() => buildTeardropBulbGeometry(), []);
  const socketGeometry = useMemo(() => new THREE.CylinderGeometry(0.011, 0.013, 0.018, 8), []);
  const bulbMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        toneMapped: false,
      }),
    [],
  );
  const socketMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#253328',
        roughness: 0.48,
        metalness: 0.62,
      }),
    [],
  );

  // Baubles (Wine Crimson, Antique Champagne Gold, Frosted Pearl Silver + shared crown cap)
  const baubleGeometry = useMemo(() => new THREE.SphereGeometry(1, 26, 20), []);
  const baubleCapGeometry = useMemo(() => buildBaubleCapGeometry(), []);

  const crimsonMaterial = useMemo(() => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#9c172c',
      roughness: 0.12,
      metalness: 0.8,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.45,
    });
    applyNormalSnowShader(mat, {
      cacheKey: 'bauble-crimson-snow-v2',
      threshold: 0.72,
      softness: 0.14,
      coverage: 0.78,
      heightBias: 0.05,
      sparkleStrength: 0.22,
      sssStrength: 0.14,
    });
    return mat;
  }, []);

  const goldMaterial = useMemo(() => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#dfb762',
      roughness: 0.14,
      metalness: 0.94,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.55,
    });
    applyNormalSnowShader(mat, {
      cacheKey: 'bauble-gold-snow-v2',
      threshold: 0.72,
      softness: 0.14,
      coverage: 0.78,
      heightBias: 0.05,
      sparkleStrength: 0.22,
      sssStrength: 0.14,
    });
    return mat;
  }, []);

  const silverMaterial = useMemo(() => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#d4dfee',
      roughness: 0.16,
      metalness: 0.82,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.35,
    });
    applyNormalSnowShader(mat, {
      cacheKey: 'bauble-silver-snow-v2',
      threshold: 0.72,
      softness: 0.14,
      coverage: 0.78,
      heightBias: 0.05,
      sparkleStrength: 0.22,
      sssStrength: 0.14,
    });
    return mat;
  }, []);

  const capMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#d5b05f',
        roughness: 0.28,
        metalness: 0.9,
        envMapIntensity: 1.6,
      }),
    [],
  );

  // Candy canes
  const candyGeometry = useMemo(() => buildCandyCaneGeometry(), []);
  const candyMaterial = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        map: candyTex.map,
        roughness: 0.15,
        metalness: 0.02,
        clearcoat: 0.92,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.4,
      }),
    [candyTex],
  );

  // Crimson velvet bows with subtle snow dusting on upper loops
  const bowGeometry = useMemo(() => buildVelvetBowGeometry(), []);
  const bowMaterial = useMemo(() => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#7e1223',
      roughness: 0.8,
      metalness: 0.04,
      sheen: 0.9,
      sheenRoughness: 0.42,
      sheenColor: new THREE.Color('#d0465e'),
    });
    applyNormalSnowShader(mat, {
      cacheKey: 'velvet-bow-snow-v1',
      threshold: 0.54,
      softness: 0.18,
      coverage: 0.84,
      heightBias: 0.08,
      sparkleStrength: 0.18,
      sssStrength: 0.14,
    });
    return mat;
  }, []);

  // Natural frosted pinecones (safe vertexColors: true since no setColorAt is used)
  const pineconeGeometry = useMemo(() => buildPineconeGeometry(), []);
  const pineconeMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.02,
      }),
    [],
  );

  // Initialize fairy bulb matrices, brass socket collars & crisp HDR steady glow colors
  useLayoutEffect(() => {
    const mesh = bulbMeshRef.current;
    const sock = socketMeshRef.current;
    if (!mesh) return;

    for (let i = 0; i < data.fairyBulbs.length; i += 1) {
      const b = data.fairyBulbs[i];
      _tmpPos.set(b.position[0], b.position[1], b.position[2]);
      _tmpEuler.set(0.18 * Math.sin(b.phase), b.phase, 0.18 * Math.cos(b.phase));
      _tmpQuat.setFromEuler(_tmpEuler);
      _tmpScale.setScalar(b.scale);
      _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
      mesh.setMatrixAt(i, _tmpMat);

      if (sock) {
        _tmpPos.set(b.position[0], b.position[1] - 0.025 * b.scale, b.position[2]);
        _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
        sock.setMatrixAt(i, _tmpMat);
      }

      _scratchColor.lerpColors(_warmLow, _warmHigh, b.warmth);
      const baseHdr = 1.72;
      _scratchColor.multiplyScalar(baseHdr);
      mesh.setColorAt(i, _scratchColor);
    }
    mesh.count = data.fairyBulbs.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    if (sock) {
      sock.count = data.fairyBulbs.length;
      sock.instanceMatrix.needsUpdate = true;
    }
  }, [data.fairyBulbs]);

  // Populate baubles + crown caps
  useLayoutEffect(() => {
    if (crimsonMeshRef.current) populateOrnamentMatrices(crimsonMeshRef.current, crimsonBaubles);
    if (goldMeshRef.current) populateOrnamentMatrices(goldMeshRef.current, goldBaubles);
    if (silverMeshRef.current) populateOrnamentMatrices(silverMeshRef.current, silverBaubles);

    const capMesh = capMeshRef.current;
    if (capMesh) {
      for (let i = 0; i < data.baubleAnchors.length; i += 1) {
        const b = data.baubleAnchors[i];
        _tmpPos.set(b.position[0], b.position[1] + b.scale * 0.94, b.position[2]);
        _tmpEuler.set(b.rotation[0], b.rotation[1], b.rotation[2]);
        _tmpQuat.setFromEuler(_tmpEuler);
        _tmpScale.setScalar(b.scale * 0.65);
        _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
        capMesh.setMatrixAt(i, _tmpMat);
      }
      capMesh.count = data.baubleAnchors.length;
      capMesh.instanceMatrix.needsUpdate = true;
    }
  }, [data.baubleAnchors, crimsonBaubles, goldBaubles, silverBaubles]);

  useLayoutEffect(() => {
    if (candyMeshRef.current) populateOrnamentMatrices(candyMeshRef.current, data.candyCaneAnchors);
    if (bowMeshRef.current) populateOrnamentMatrices(bowMeshRef.current, data.bowAnchors);
    if (pineconeMeshRef.current) {
      populateOrnamentMatrices(pineconeMeshRef.current, data.pineconeAnchors);
    }
  }, [data.candyCaneAnchors, data.bowAnchors, data.pineconeAnchors]);

  // Asynchronous warm fairy twinkle (frozen gently when reducedMotion is true)
  useFrame((_state, delta) => {
    if (reducedMotion) return;
    const mesh = bulbMeshRef.current;
    if (!mesh || !mesh.instanceColor) return;

    elapsedRef.current += Math.min(delta, 0.05);
    const t = elapsedRef.current;

    for (let i = 0; i < data.fairyBulbs.length; i += 1) {
      const b = data.fairyBulbs[i];
      const waveA = Math.sin(t * b.speed + b.phase);
      const waveB = Math.sin(t * b.speed * 0.43 + b.phase * 1.7);
      const twinkle = 0.5 + 0.5 * (waveA * 0.68 + waveB * 0.32);
      const hdrIntensity = 1.18 + Math.pow(twinkle, 1.8) * 1.14;

      _scratchColor.lerpColors(_warmLow, _warmHigh, b.warmth);
      _scratchColor.multiplyScalar(hdrIntensity);
      mesh.setColorAt(i, _scratchColor);
    }
    mesh.instanceColor.needsUpdate = true;
  });

  // Clean GPU resource disposal on unmount
  useEffect(() => {
    return () => {
      wireGeometries.forEach((g) => g.dispose());
      wireMaterial.dispose();
      bulbGeometry.dispose();
      socketGeometry.dispose();
      bulbMaterial.dispose();
      socketMaterial.dispose();
      baubleGeometry.dispose();
      baubleCapGeometry.dispose();
      crimsonMaterial.dispose();
      goldMaterial.dispose();
      silverMaterial.dispose();
      capMaterial.dispose();
      candyGeometry.dispose();
      candyMaterial.dispose();
      bowGeometry.dispose();
      bowMaterial.dispose();
      pineconeGeometry.dispose();
      pineconeMaterial.dispose();
      candyTex.dispose();
    };
  }, [
    wireGeometries,
    wireMaterial,
    bulbGeometry,
    socketGeometry,
    bulbMaterial,
    socketMaterial,
    baubleGeometry,
    baubleCapGeometry,
    crimsonMaterial,
    goldMaterial,
    silverMaterial,
    capMaterial,
    candyGeometry,
    candyMaterial,
    bowGeometry,
    bowMaterial,
    pineconeGeometry,
    pineconeMaterial,
    candyTex,
  ]);

  return (
    <group name="tree-decorations">
      {/* Warm golden lights radiating from fairy strands across outer/mid needles */}
      <pointLight position={[1.15, 1.85, 1.35]} color="#ffad4a" intensity={4.2} distance={4.8} decay={2} />
      <pointLight position={[-1.05, 2.75, 1.15]} color="#ffb257" intensity={3.8} distance={4.6} decay={2} />
      <pointLight position={[0.15, 4.35, 0.72]} color="#ffbe6e" intensity={3.4} distance={4.4} decay={2} />
      {tier !== 'low' && (
        <>
          <pointLight position={[-1.1, 1.65, -1.15]} color="#ffad4a" intensity={3.6} distance={4.6} decay={2} />
          <pointLight position={[1.05, 3.05, -0.95]} color="#ffb257" intensity={3.4} distance={4.5} decay={2} />
          <pointLight position={[0.0, 5.25, -0.15]} color="#ffc175" intensity={3.2} distance={4.2} decay={2} />
        </>
      )}

      {/* Dark insulated fairy garland wires */}
      {wireGeometries.map((geo, idx) => (
        <mesh key={idx} geometry={geo} material={wireMaterial} />
      ))}

      {/* Crisp faceted HDR fairy light bulbs + dark brass socket collars */}
      <instancedMesh
        ref={bulbMeshRef}
        args={[bulbGeometry, bulbMaterial, data.fairyBulbs.length]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={socketMeshRef}
        args={[socketGeometry, socketMaterial, data.fairyBulbs.length]}
        frustumCulled={false}
      />

      {/* Luxury blown-glass baubles */}
      {crimsonBaubles.length > 0 && (
        <instancedMesh
          ref={crimsonMeshRef}
          args={[baubleGeometry, crimsonMaterial, crimsonBaubles.length]}
          frustumCulled={false}
          castShadow={enableShadows}
          receiveShadow={enableShadows}
        />
      )}
      {goldBaubles.length > 0 && (
        <instancedMesh
          ref={goldMeshRef}
          args={[baubleGeometry, goldMaterial, goldBaubles.length]}
          frustumCulled={false}
          castShadow={enableShadows}
          receiveShadow={enableShadows}
        />
      )}
      {silverBaubles.length > 0 && (
        <instancedMesh
          ref={silverMeshRef}
          args={[baubleGeometry, silverMaterial, silverBaubles.length]}
          frustumCulled={false}
          castShadow={enableShadows}
          receiveShadow={enableShadows}
        />
      )}

      {/* Gold crown caps & hanging rings */}
      <instancedMesh
        ref={capMeshRef}
        args={[baubleCapGeometry, capMaterial, data.baubleAnchors.length]}
        frustumCulled={false}
      />

      {/* Glossy striped peppermint candy canes */}
      <instancedMesh
        ref={candyMeshRef}
        args={[candyGeometry, candyMaterial, data.candyCaneAnchors.length]}
        frustumCulled={false}
        castShadow={enableShadows}
      />

      {/* Rich crimson velvet bows */}
      <instancedMesh
        ref={bowMeshRef}
        args={[bowGeometry, bowMaterial, data.bowAnchors.length]}
        frustumCulled={false}
        castShadow={enableShadows}
      />

      {/* Frosted rustic cedar pinecones */}
      <instancedMesh
        ref={pineconeMeshRef}
        args={[pineconeGeometry, pineconeMaterial, data.pineconeAnchors.length]}
        frustumCulled={false}
      />
    </group>
  );
}
