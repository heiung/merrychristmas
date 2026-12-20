import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LETTER_TEMPLATES } from '../../data/templates';
import type { FlyingEnvelopeState, TreeEnvelopeItem } from '../../types/scene';
import { getEnvelopeFrontTexture, getEnvelopePlainTexture } from './envelopeTextures';

export interface FlyingEnvelopeProps {
  flying: FlyingEnvelopeState | null;
  reducedMotion: boolean;
  onLanded: (envelope: TreeEnvelopeItem) => void;
}

const FLIGHT_DURATION_SEC = 1.4;
const REDUCED_DURATION_SEC = 0.25;
const TRAIL_COUNT = 24;
const LAUNCH_POS = new THREE.Vector3(0, 1.35, 5.4);

// Pre-allocated scratch vectors (zero per-frame heap allocations)
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _p3 = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _sparkleColor = new THREE.Color(2.6, 2.0, 0.95);

function easeOutCubic(t: number): number {
  const inv = 1 - Math.max(0, Math.min(1, t));
  return 1 - inv * inv * inv;
}

function evalCubicBezier(
  t: number,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  const u = 1 - t;
  const uu = u * u;
  const uuu = uu * u;
  const tt = t * t;
  const ttt = tt * t;
  out.set(
    uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
    uuu * p0.z + 3 * uu * t * p1.z + 3 * u * tt * p2.z + ttt * p3.z,
  );
  return out;
}

function evalCubicBezierTangent(
  t: number,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  const u = 1 - t;
  const uu = 3 * u * u;
  const ut = 6 * u * t;
  const tt = 3 * t * t;
  out.set(
    uu * (p1.x - p0.x) + ut * (p2.x - p1.x) + tt * (p3.x - p2.x),
    uu * (p1.y - p0.y) + ut * (p2.y - p1.y) + tt * (p3.y - p2.y),
    uu * (p1.z - p0.z) + ut * (p2.z - p1.z) + tt * (p3.z - p2.z),
  );
  return out;
}

function createSparkleDotTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 250, 224, 1)');
    grad.addColorStop(0.28, 'rgba(255, 218, 132, 0.85)');
    grad.addColorStop(0.65, 'rgba(232, 180, 72, 0.25)');
    grad.addColorStop(1, 'rgba(232, 180, 72, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function FlyingEnvelope({ flying, reducedMotion, onLanded }: FlyingEnvelopeProps) {
  const groupRef = useRef<THREE.Group>(null);
  const pointsRef = useRef<THREE.Points>(null);

  const progressRef = useRef(0);
  const landedKeyRef = useRef<string | null>(null);
  const activeKeyRef = useRef<string | null>(null);
  const onLandedRef = useRef(onLanded);
  onLandedRef.current = onLanded;

  const flightKey = flying ? `${flying.envelope.id}::${flying.startedAt}` : null;

  // Reset progress cleanly when a new flight begins
  useEffect(() => {
    if (flightKey !== activeKeyRef.current) {
      activeKeyRef.current = flightKey;
      progressRef.current = 0;
      landedKeyRef.current = null;
    }
  }, [flightKey]);

  // In reduced-motion mode, complete landing on a deterministic wall-clock timer
  // (matching Envelope3D's reduced-motion path so slow/software GPUs never stall landing)
  useEffect(() => {
    if (!flying || !reducedMotion || !flightKey) return;
    if (landedKeyRef.current === flightKey) return;

    const timerId = window.setTimeout(() => {
      if (landedKeyRef.current !== flightKey) {
        landedKeyRef.current = flightKey;
        onLandedRef.current(flying.envelope);
      }
    }, Math.round(REDUCED_DURATION_SEC * 1000));

    return () => {
      window.clearTimeout(timerId);
    };
  }, [flying, reducedMotion, flightKey]);

  // Shared geometries & trail particle buffer (disposed once on unmount)
  const resources = useMemo(() => {
    const coreGeo = new THREE.BoxGeometry(0.44, 0.3, 0.02);
    const faceGeo = new THREE.PlaneGeometry(0.436, 0.296);

    const flapShape = new THREE.Shape();
    flapShape.moveTo(-0.216, 0);
    flapShape.lineTo(0.216, 0);
    flapShape.quadraticCurveTo(0.098, -0.106, 0.018, -0.18);
    flapShape.quadraticCurveTo(0, -0.19, -0.018, -0.18);
    flapShape.quadraticCurveTo(-0.098, -0.106, -0.216, 0);
    const flapGeo = new THREE.ShapeGeometry(flapShape, 8);
    // Planar UVs so the photorealistic envelope image maps cleanly onto the flap too
    const flapPos = flapGeo.attributes.position as THREE.BufferAttribute;
    const flapUv = flapGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < flapPos.count; i++) {
      flapUv.setXY(i, flapPos.getX(i) / 0.44 + 0.5, flapPos.getY(i) / 0.3 + 1);
    }
    flapUv.needsUpdate = true;

    const sealGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.008, 18);
    sealGeo.rotateX(Math.PI / 2);

    const trailPositions = new Float32Array(TRAIL_COUNT * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));

    const sparkleTex = createSparkleDotTexture();
    const trailMat = new THREE.PointsMaterial({
      size: 0.13,
      map: sparkleTex,
      color: _sparkleColor.clone(),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      toneMapped: false,
    });

    return {
      coreGeo,
      faceGeo,
      flapGeo,
      sealGeo,
      trailPositions,
      trailGeo,
      sparkleTex,
      trailMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      resources.coreGeo.dispose();
      resources.faceGeo.dispose();
      resources.flapGeo.dispose();
      resources.sealGeo.dispose();
      resources.trailGeo.dispose();
      resources.sparkleTex.dispose();
      resources.trailMat.dispose();
    };
  }, [resources]);

  // Per-flight styled materials (stable across parent re-renders with same envelope data)
  const envelopeTemplate = flying?.envelope.template ?? null;
  const envelopeSender = flying?.envelope.senderName ?? null;
  const envelopeRecipient = flying?.envelope.recipientName ?? null;

  const letterMaterials = useMemo(() => {
    if (!envelopeTemplate || envelopeRecipient === null) return null;
    const tpl = LETTER_TEMPLATES[envelopeTemplate];
    const frontTex = getEnvelopeFrontTexture(envelopeTemplate, envelopeSender, envelopeRecipient);
    const plainTex = getEnvelopePlainTexture(envelopeTemplate);

    const core = new THREE.MeshStandardMaterial({
      color: tpl.envelopeColor,
      roughness: tpl.isVelvet ? 0.86 : 0.78,
      metalness: 0.04,
      transparent: true,
      opacity: 1,
    });
    const front = new THREE.MeshStandardMaterial({
      map: frontTex,
      roughness: tpl.isVelvet ? 0.85 : 0.78,
      transparent: true,
      opacity: 1,
    });
    const back = new THREE.MeshStandardMaterial({
      map: plainTex,
      roughness: tpl.isVelvet ? 0.85 : 0.78,
      transparent: true,
      opacity: 1,
    });
    const flap = new THREE.MeshStandardMaterial({
      map: plainTex,
      roughness: tpl.isVelvet ? 0.85 : 0.78,
      metalness: tpl.foilColor ? 0.08 : 0.02,
      transparent: true,
      opacity: 1,
    });
    const wax = new THREE.MeshPhysicalMaterial({
      color: tpl.waxColor,
      roughness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 1,
    });

    return { core, front, back, flap, wax };
  }, [envelopeTemplate, envelopeSender, envelopeRecipient]);

  useEffect(() => {
    return () => {
      if (!letterMaterials) return;
      letterMaterials.core.dispose();
      letterMaterials.front.dispose();
      letterMaterials.back.dispose();
      letterMaterials.flap.dispose();
      letterMaterials.wax.dispose();
    };
  }, [letterMaterials]);

  useFrame((_, delta) => {
    if (!flying || !groupRef.current || !letterMaterials) return;

    const dt = Math.min(delta, 0.05);
    const duration = reducedMotion ? REDUCED_DURATION_SEC : FLIGHT_DURATION_SEC;
    progressRef.current = Math.min(1, progressRef.current + dt / duration);
    const rawT = progressRef.current;

    const endPos = flying.targetAnchor.position;
    const outDir = flying.targetAnchor.outwardDir;
    const targetYaw = Math.atan2(outDir[0], outDir[2]);

    if (reducedMotion) {
      // Gentle settle fade right at the target anchor
      groupRef.current.position.set(endPos[0], endPos[1], endPos[2]);
      groupRef.current.rotation.set(0, targetYaw, 0);
      const fadeIn = Math.sin(Math.min(1, rawT) * Math.PI);
      const scale = 0.94 + easeOutCubic(rawT) * 0.06;
      groupRef.current.scale.setScalar(scale);
      letterMaterials.core.opacity = 0.4 + 0.6 * fadeIn;
      letterMaterials.front.opacity = 0.4 + 0.6 * fadeIn;
      letterMaterials.back.opacity = 0.4 + 0.6 * fadeIn;
      letterMaterials.flap.opacity = 0.4 + 0.6 * fadeIn;
      letterMaterials.wax.opacity = 0.4 + 0.6 * fadeIn;
      if (pointsRef.current) {
        pointsRef.current.visible = false;
      }
    } else {
      const eased = easeOutCubic(rawT);
      const sideSign = endPos[0] >= 0 ? 1 : -1;

      // Graceful sweeping cubic Bezier arc curving outward and down onto the bough
      _p0.copy(LAUNCH_POS);
      _p3.set(endPos[0], endPos[1], endPos[2]);
      _p1.set(
        LAUNCH_POS.x + sideSign * 1.15,
        LAUNCH_POS.y + 1.45,
        LAUNCH_POS.z - 1.35,
      );
      _p2.set(
        endPos[0] + outDir[0] * 1.05 + sideSign * 0.42,
        endPos[1] + 0.92,
        endPos[2] + outDir[2] * 1.05,
      );

      evalCubicBezier(eased, _p0, _p1, _p2, _p3, _pos);
      evalCubicBezierTangent(Math.min(0.99, eased), _p0, _p1, _p2, _p3, _tan);

      // Subtle damped settle bob as it lands on the bough
      const settle = rawT > 0.78 ? Math.sin(((rawT - 0.78) / 0.22) * Math.PI * 1.5) * (1 - rawT) * 0.14 : 0;
      groupRef.current.position.set(_pos.x, _pos.y + settle, _pos.z);

      // Bank gracefully along tangent direction, easing cleanly into the anchor yaw on arrival
      const tanYaw = Math.atan2(_tan.x, _tan.z);
      const blendYaw = Math.pow(rawT, 2.2);
      const flutter = Math.sin(rawT * Math.PI * 3) * (1 - rawT) * 0.22;
      groupRef.current.rotation.set(
        Math.sin(rawT * Math.PI) * -0.35 + flutter * 0.35,
        tanYaw * (1 - blendYaw) + targetYaw * blendYaw,
        -sideSign * Math.sin(rawT * Math.PI) * 0.28 + flutter * 0.5,
      );

      const flyScale = 0.86 + Math.sin(rawT * Math.PI) * 0.28 + (rawT > 0.8 ? 0.14 * (1 - rawT) * 5 : 0);
      groupRef.current.scale.setScalar(Math.max(0.86, Math.min(1.18, rawT < 0.85 ? flyScale : 1 + (1 - rawT) * 0.25)));

      letterMaterials.core.opacity = 1;
      letterMaterials.front.opacity = 1;
      letterMaterials.back.opacity = 1;
      letterMaterials.flap.opacity = 1;
      letterMaterials.wax.opacity = 1;

      // Update pre-allocated 24-particle golden sparkle trail along behind the envelope
      if (pointsRef.current) {
        pointsRef.current.visible = true;
        const posAttr = resources.trailGeo.attributes.position as THREE.BufferAttribute;
        const arr = resources.trailPositions;
        for (let i = 0; i < TRAIL_COUNT; i++) {
          const lag = ((i + 1) / TRAIL_COUNT) * 0.34;
          const pt = Math.max(0, eased - lag);
          evalCubicBezier(pt, _p0, _p1, _p2, _p3, _pos);
          const swirl = Math.sin(i * 1.7 + rawT * 10) * 0.065 * (lag * 2.5);
          const driftY = Math.cos(i * 2.1 + rawT * 8) * 0.055 * (lag * 2.5);
          arr[i * 3] = _pos.x + swirl;
          arr[i * 3 + 1] = _pos.y + driftY;
          arr[i * 3 + 2] = _pos.z + Math.cos(i * 1.3 + rawT * 9) * 0.05 * (lag * 2.5);
        }
        posAttr.needsUpdate = true;
        resources.trailMat.opacity = 0.92 * (1 - Math.max(0, (rawT - 0.78) / 0.22));
      }
    }

    if (rawT >= 1 && landedKeyRef.current !== flightKey) {
      landedKeyRef.current = flightKey;
      onLandedRef.current(flying.envelope);
    }
  });

  if (!flying || !letterMaterials) {
    return null;
  }

  return (
    <group name="flying-envelope-wrapper">
      <group ref={groupRef} position={[LAUNCH_POS.x, LAUNCH_POS.y, LAUNCH_POS.z]}>
        <mesh geometry={resources.coreGeo} material={letterMaterials.core} />
        <mesh
          geometry={resources.faceGeo}
          material={letterMaterials.front}
          position={[0, 0, 0.0112]}
        />
        <mesh
          geometry={resources.faceGeo}
          material={letterMaterials.back}
          position={[0, 0, -0.0112]}
          rotation={[0, Math.PI, 0]}
        />
        <mesh
          geometry={resources.flapGeo}
          material={letterMaterials.flap}
          position={[0, 0.15, 0.0124]}
        />
        <mesh
          geometry={resources.sealGeo}
          material={letterMaterials.wax}
          position={[0, -0.036, 0.0155]}
        />
      </group>

      <points
        ref={pointsRef}
        geometry={resources.trailGeo}
        material={resources.trailMat}
        frustumCulled={false}
      />
    </group>
  );
}
