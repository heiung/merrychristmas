import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { applyNormalSnowShader } from '../textures/snowShader';

interface StarTopperProps {
  height: number;
  reducedMotion: boolean;
}

function buildBethlehemStarGeometry(
  outerMajor: number,
  outerMinor: number,
  innerRadius: number,
  depth: number,
  bevelThickness: number,
  bevelSize: number,
  elongateBottom = false,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const points = 16; // 8 tips + 8 inner valleys

  for (let i = 0; i < points; i += 1) {
    const angle = (i / points) * Math.PI * 2 + Math.PI / 2;
    let r = innerRadius;
    if (i % 2 === 0) {
      const tipIdx = i / 2;
      if (tipIdx % 2 === 0) {
        r = elongateBottom && tipIdx === 4 ? outerMajor * 1.18 : outerMajor;
      } else {
        r = outerMinor;
      }
    }
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function buildHaloTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 244, 204, 0.95)');
    grad.addColorStop(0.16, 'rgba(255, 212, 118, 0.62)');
    grad.addColorStop(0.38, 'rgba(255, 180, 74, 0.19)');
    grad.addColorStop(0.68, 'rgba(255, 152, 48, 0.04)');
    grad.addColorStop(1.0, 'rgba(255, 140, 40, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle 4-point optical diffraction cross rays
    ctx.save();
    ctx.translate(half, half);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      const ray = ctx.createLinearGradient(0, 0, half * 0.92, 0);
      ray.addColorStop(0.0, 'rgba(255, 238, 186, 0.28)');
      ray.addColorStop(0.45, 'rgba(255, 206, 112, 0.07)');
      ray.addColorStop(1.0, 'rgba(255, 190, 90, 0.0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(half * 0.92, 0);
      ctx.lineTo(0, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function StarTopper({ height, reducedMotion }: StarTopperProps) {
  const starGroupRef = useRef<THREE.Group>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const haloMatRef = useRef<THREE.SpriteMaterial>(null);
  const elapsedRef = useRef(0);

  const outerGeo = useMemo(
    () => buildBethlehemStarGeometry(0.42, 0.23, 0.1, 0.048, 0.036, 0.022, true),
    [],
  );
  const coreGeo = useMemo(
    () => buildBethlehemStarGeometry(0.27, 0.145, 0.068, 0.09, 0.018, 0.012, true),
    [],
  );
  const collarGeo = useMemo(() => new THREE.CylinderGeometry(0.032, 0.068, 0.28, 12), []);
  const coilGeo = useMemo(() => new THREE.TorusGeometry(0.062, 0.011, 8, 16), []);
  const haloTex = useMemo(() => buildHaloTexture(), []);

  const outerMat = useMemo(() => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#f0ca6a',
      metalness: 0.94,
      roughness: 0.16,
      clearcoat: 0.65,
      clearcoatRoughness: 0.12,
      envMapIntensity: 2.2,
      emissive: '#a86e14',
      emissiveIntensity: 0.34,
    });
    applyNormalSnowShader(mat, {
      cacheKey: 'star-frame-snow-v1',
      threshold: 0.64,
      softness: 0.18,
      coverage: 0.66,
      heightBias: 0.0,
      sparkleStrength: 0.25,
      sssStrength: 0.14,
    });
    return mat;
  }, []);

  // Moderate crisp HDR warm core so faceted metallic star geometry stays tack-sharp
  const coreMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.85, 1.42, 0.68),
        toneMapped: false,
      }),
    [],
  );

  const collarMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#d4ab52',
        metalness: 0.92,
        roughness: 0.24,
        envMapIntensity: 1.8,
      }),
    [],
  );

  useFrame((_state, delta) => {
    if (reducedMotion) return;
    elapsedRef.current += Math.min(delta, 0.05);
    const t = elapsedRef.current;

    const pulse = 0.5 + 0.5 * Math.sin(t * 1.45);
    if (lightRef.current) {
      lightRef.current.intensity = 8.4 + pulse * 2.2;
    }
    if (haloMatRef.current) {
      haloMatRef.current.opacity = 0.24 + pulse * 0.08;
    }
    if (starGroupRef.current) {
      starGroupRef.current.rotation.y = Math.sin(t * 0.42) * 0.16;
    }
  });

  useEffect(() => {
    return () => {
      outerGeo.dispose();
      coreGeo.dispose();
      collarGeo.dispose();
      coilGeo.dispose();
      haloTex.dispose();
      outerMat.dispose();
      coreMat.dispose();
      collarMat.dispose();
    };
  }, [outerGeo, coreGeo, collarGeo, coilGeo, haloTex, outerMat, coreMat, collarMat]);

  return (
    <group name="star-topper" position={[0, height + 0.06, 0]}>
      {/* Dedicated warm light bathing upper snowy crown */}
      <pointLight
        ref={lightRef}
        position={[0, 0.28, 0.12]}
        color="#ffd380"
        intensity={9.4}
        distance={7.8}
        decay={2}
      />

      {/* Mounting brass spire collar seated snugly over tree leader */}
      <mesh geometry={collarGeo} material={collarMat} position={[0, -0.1, 0]} />
      <mesh
        geometry={coilGeo}
        material={collarMat}
        position={[0, -0.17, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      />
      <mesh
        geometry={coilGeo}
        material={collarMat}
        position={[0, -0.22, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={1.08}
      />

      {/* Sculpted 8-point Bethlehem star */}
      <group ref={starGroupRef} position={[0, 0.34, 0]}>
        <mesh geometry={outerGeo} material={outerMat} />
        <mesh geometry={coreGeo} material={coreMat} />

        {/* Tight crisp starlight halo (never blows out star facets) */}
        <sprite scale={[1.15, 1.15, 1]}>
          <spriteMaterial
            ref={haloMatRef}
            map={haloTex}
            color="#ffe5a3"
            transparent
            opacity={0.28}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
      </group>
    </group>
  );
}
