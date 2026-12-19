import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { TreeStructureData } from '../../types/scene';
import { createBarkTextures, createNeedleTextures } from '../textures/proceduralTextures';
import { applyNormalSnowShader, createSnowDriftMaterial } from '../textures/snowShader';

interface ProceduralTreeProps {
  data: TreeStructureData;
  enableShadows: boolean;
}

function buildSlenderNeedleTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
  ): void => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  };

  // Lush crisp 4-blade feathered spruce spray (8 triangles per instance => full snowy silhouette at half the instances)
  const blades: Array<{ yaw: number; pitch: number; len: number; width: number; zBase: number }> = [
    { yaw: -0.62, pitch: 0.14, len: 0.175, width: 0.0195, zBase: 0.0 },
    { yaw: 0.62, pitch: 0.12, len: 0.17, width: 0.0195, zBase: 0.005 },
    { yaw: -0.24, pitch: 0.34, len: 0.186, width: 0.0185, zBase: 0.012 },
    { yaw: 0.25, pitch: 0.38, len: 0.168, width: 0.0205, zBase: 0.017 },
  ];

  const qRot = new THREE.Quaternion();
  const qPitch = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const axisX = new THREE.Vector3(1, 0, 0);
  const axisY = new THREE.Vector3(0, 1, 0);

  for (const b of blades) {
    const bl = new THREE.Vector3(-b.width, 0, 0);
    const br = new THREE.Vector3(b.width, 0, 0);
    const mid = new THREE.Vector3(0, 0.009, b.len * 0.56);
    const tip = new THREE.Vector3(0, -0.002, b.len);

    qPitch.setFromAxisAngle(axisX, -b.pitch);
    qYaw.setFromAxisAngle(axisY, b.yaw);
    qRot.multiplyQuaternions(qYaw, qPitch);

    for (const v of [bl, br, mid, tip]) {
      v.applyQuaternion(qRot);
      v.z += b.zBase;
    }

    // 2 crisp triangles per slender tapered pine needle
    pushTri(bl, tip, mid, [0, 0], [0.5, 1], [0.5, 0.52]);
    pushTri(br, mid, tip, [1, 0], [0.5, 0.52], [0.5, 1]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();

  // Gently lift normals outward/upward so light & normal-snow wrap softly across each shoot
  const posAttr = geo.getAttribute('position');
  const normAttr = geo.getAttribute('normal');
  const n = new THREE.Vector3();
  const upBias = new THREE.Vector3();
  for (let i = 0; i < posAttr.count; i += 1) {
    n.fromBufferAttribute(normAttr, i);
    upBias.set(posAttr.getX(i), posAttr.getY(i) + 0.14, posAttr.getZ(i) * 0.4).normalize();
    n.lerp(upBias, 0.48).normalize();
    normAttr.setXYZ(i, n.x, n.y, n.z);
  }
  normAttr.needsUpdate = true;

  return geo;
}

function buildFlutedTrunkGeometry(height: number): THREE.BufferGeometry {
  const trunkHeight = Math.max(1, height - 0.02);
  const geo = new THREE.CylinderGeometry(0.024, 0.205, trunkHeight, 16, 18, false);
  const pos = geo.getAttribute('position');

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const yLocal = pos.getY(i);
    const z = pos.getZ(i);
    const y = yLocal + trunkHeight * 0.5;
    const t = Math.max(0, Math.min(1, y / trunkHeight));
    const angle = Math.atan2(z, x);

    // Subtle buttress root flare near base + organic bark fluting
    const rootFlare = y < 0.72 ? Math.pow((0.72 - y) / 0.72, 1.8) * 0.085 : 0;
    const flute = Math.sin(angle * 6 + y * 1.1) * 0.012 * (1 - t * 0.8);
    const gentleBendX = Math.sin(t * Math.PI * 1.2) * 0.022 * (1 - t * 0.4);
    const gentleBendZ = Math.cos(t * Math.PI * 1.5) * 0.014 * (1 - t * 0.4);

    const r = Math.hypot(x, z);
    if (r > 1e-4) {
      const targetR = r + rootFlare + flute;
      const scale = targetR / r;
      pos.setXYZ(i, x * scale + gentleBendX, y, z * scale + gentleBendZ);
    } else {
      pos.setXYZ(i, x + gentleBendX, y, z + gentleBendZ);
    }
  }

  geo.computeVertexNormals();
  return geo;
}

function buildSnowPillowGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 10, 7);
  const pos = geo.getAttribute('position');

  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Soft organic multi-lobed wind-drifted snow blanket
    const bump =
      1.0 +
      Math.sin(x * 3.1 + z * 2.4) * 0.18 +
      Math.cos(z * 4.2 - x * 2.7) * 0.12 +
      Math.sin(x * 6.5 + y * 3.2) * 0.05;
    x *= bump;
    z *= bump;

    // Flat underside hugs pine fronds cleanly, softly mounded dome on top
    if (y < 0) {
      y *= 0.26;
    } else {
      y = Math.pow(y, 0.78) * (0.94 + Math.cos(x * 2.2) * 0.1);
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

export function ProceduralTree({ data, enableShadows }: ProceduralTreeProps) {
  const needleMeshRef = useRef<THREE.InstancedMesh>(null);
  const snowCapMeshRef = useRef<THREE.InstancedMesh>(null);
  const branchStemMeshRef = useRef<THREE.InstancedMesh>(null);

  const barkTextures = useMemo(() => createBarkTextures(), []);
  const needleTextures = useMemo(() => createNeedleTextures(), []);

  const trunkGeometry = useMemo(() => buildFlutedTrunkGeometry(data.height), [data.height]);
  const branchStemGeometry = useMemo(() => new THREE.CylinderGeometry(0.45, 1.0, 1.0, 6, 1), []);
  const needleGeometry = useMemo(() => buildSlenderNeedleTuftGeometry(), []);
  const snowPillowGeometry = useMemo(() => buildSnowPillowGeometry(), []);

  const trunkMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: barkTextures.map,
        normalMap: barkTextures.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: barkTextures.roughnessMap,
        roughness: 0.9,
        metalness: 0.02,
      }),
    [barkTextures],
  );

  const branchStemMaterial = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#4e3729',
      normalMap: barkTextures.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: barkTextures.roughnessMap,
      roughness: 0.92,
      metalness: 0.02,
    });
    applyNormalSnowShader(mat, {
      cacheKey: 'branch-stem-snow-v3',
      threshold: 0.62,
      softness: 0.18,
      coverage: 0.75,
      heightBias: 0.12,
      sparkleStrength: 0.18,
      minRadialFrac: 0.34,
      sssStrength: 0.12,
    });
    return mat;
  }, [barkTextures]);

  // CRITICAL: vertexColors: false + color: '#ffffff' so InstancedMesh.setColorAt renders properly!
  const needleMaterial = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      normalMap: needleTextures.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: needleTextures.roughnessMap,
      roughness: 0.72,
      metalness: 0.06,
      vertexColors: false,
      side: THREE.DoubleSide,
    });
    applyNormalSnowShader(mat, {
      cacheKey: 'spruce-needle-snow-v3',
      threshold: 0.72,
      softness: 0.18,
      coverage: 0.88,
      heightBias: 0.14,
      sparkleStrength: 0.16,
      minRadialFrac: 0.48,
      doubleSided: true,
      sssStrength: 0.12,
    });
    return mat;
  }, [needleTextures]);

  const snowCapMaterial = useMemo(() => createSnowDriftMaterial(), []);

  // Populate instanced foliage matrices + colors
  useLayoutEffect(() => {
    const mesh = needleMeshRef.current;
    if (!mesh) return;

    const mat = new THREE.Matrix4();
    const color = new THREE.Color();
    for (let i = 0; i < data.needleCount; i += 1) {
      mat.fromArray(data.needleMatrices, i * 16);
      mesh.setMatrixAt(i, mat);
      color.setRGB(
        data.needleColors[i * 3],
        data.needleColors[i * 3 + 1],
        data.needleColors[i * 3 + 2],
      );
      mesh.setColorAt(i, color);
    }
    mesh.count = data.needleCount;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  }, [data]);

  // Populate instanced snow cushions on upper +Y branch surfaces
  useLayoutEffect(() => {
    const mesh = snowCapMeshRef.current;
    if (!mesh) return;

    const mat = new THREE.Matrix4();
    for (let i = 0; i < data.snowCapCount; i += 1) {
      mat.fromArray(data.snowCapMatrices, i * 16);
      mesh.setMatrixAt(i, mat);
    }
    mesh.count = data.snowCapCount;
    mesh.instanceMatrix.needsUpdate = true;
  }, [data]);

  // Populate instanced woody branch stems
  useLayoutEffect(() => {
    const mesh = branchStemMeshRef.current;
    if (!mesh) return;

    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    for (let i = 0; i < data.branchStems.length; i += 1) {
      const stem = data.branchStems[i];
      pos.set(stem.position[0], stem.position[1], stem.position[2]);
      quat.set(stem.quaternion[0], stem.quaternion[1], stem.quaternion[2], stem.quaternion[3]);
      scl.set(stem.radiusStart, stem.length, stem.radiusStart);
      mat.compose(pos, quat, scl);
      mesh.setMatrixAt(i, mat);
    }
    mesh.count = data.branchStems.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [data]);

  // Clean GPU resource disposal on unmount
  useEffect(() => {
    return () => {
      trunkGeometry.dispose();
      branchStemGeometry.dispose();
      needleGeometry.dispose();
      snowPillowGeometry.dispose();
      trunkMaterial.dispose();
      branchStemMaterial.dispose();
      needleMaterial.dispose();
      snowCapMaterial.dispose();
      barkTextures.dispose();
      needleTextures.dispose();
    };
  }, [
    trunkGeometry,
    branchStemGeometry,
    needleGeometry,
    snowPillowGeometry,
    trunkMaterial,
    branchStemMaterial,
    needleMaterial,
    snowCapMaterial,
    barkTextures,
    needleTextures,
  ]);

  return (
    <group name="procedural-spruce-tree">
      <mesh
        geometry={trunkGeometry}
        material={trunkMaterial}
        castShadow={enableShadows}
        receiveShadow={enableShadows}
      />

      <instancedMesh
        ref={branchStemMeshRef}
        args={[branchStemGeometry, branchStemMaterial, data.branchStems.length]}
        frustumCulled={false}
        castShadow={enableShadows}
        receiveShadow={enableShadows}
      />

      <instancedMesh
        ref={needleMeshRef}
        args={[needleGeometry, needleMaterial, data.needleCount]}
        frustumCulled={false}
        castShadow={false}
        receiveShadow={enableShadows}
      />

      <instancedMesh
        ref={snowCapMeshRef}
        args={[snowPillowGeometry, snowCapMaterial, data.snowCapCount]}
        frustumCulled={false}
        castShadow={false}
        receiveShadow={enableShadows}
      />
    </group>
  );
}
