import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { LETTER_TEMPLATES } from '../../data/templates';
import type { EnvelopePlacement, TreeEnvelopeItem } from '../../types/scene';
import {
  getCenterpieceTextures,
  getEnvelopeBackTexture,
  getEnvelopeBumpTexture,
  getEnvelopeFrontTexture,
  getEnvelopeInteriorTexture,
  getInnerLetterTexture,
  getNameTagTexture,
} from './envelopeTextures';
import {
  computeUnreadGlowState,
  type UnreadGlowInput,
  type UnreadGlowState,
} from './unreadPulse';

export interface Envelope3DProps {
  placement: EnvelopePlacement;
  isHovered: boolean;
  isFocused?: boolean;
  isOpening: boolean;
  reducedMotion: boolean;
  onHoverChange: (envelope: TreeEnvelopeItem | null) => void;
  onSelect: (placement: EnvelopePlacement) => void;
  onOpenComplete: () => void;
}

const ENV_W = 0.44;
const ENV_H = 0.3;
const HALF_W = ENV_W * 0.5;
const HALF_H = ENV_H * 0.5;
const HOOK_Y = 0.245;
const HANG_LEN = HOOK_Y - HALF_H - 0.009;
const OPEN_DURATION_SEC = 0.92;
const CLOSE_DURATION_SEC = 0.45;
const TAP_MAX_PX = 6;
const MOTES_COUNT = 6;
const TAG_W = 0.148;
const TAG_H = 0.088;
const TAG_PIVOT_X = 0.095;
// Tag eyelet center matches holeX=28/288, holeY=28/168 inside renderNameTagCanvas
const TAG_OFFSET_X = TAG_W * 0.5 - TAG_W * (28 / 288);
const TAG_OFFSET_Y = -(TAG_H * 0.5 - TAG_H * (28 / 168));

// Module-level scratch objects (zero heap allocations inside useFrame)
const _worldPos = new THREE.Vector3();
const _toCamera = new THREE.Vector3();
const _hdrGold = new THREE.Color(1.42, 1.12, 0.5);
const _hdrSparkle = new THREE.Color(2.4, 1.95, 1.0);
const _warmEmissive = new THREE.Color('#ffcf78');
const _darkEmissive = new THREE.Color('#000000');
const _unreadGlowInput: UnreadGlowInput = {
  unread: false,
  reducedMotion: false,
  elapsedSec: 0,
  slot: 0,
};
const _unreadGlowOut: UnreadGlowState = {
  active: false,
  emissiveIntensity: 0,
  haloOpacity: 0,
  scaleBoost: 0,
};

function easeOutCubic(t: number): number {
  const inv = 1 - Math.max(0, Math.min(1, t));
  return 1 - inv * inv * inv;
}

function normalizeAngleDelta(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function buildRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

function buildFrontPocketGeometry(
  w: number,
  h: number,
  flapH: number,
  shoulderDrop: number,
): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const r = 0.006;
  const notchShoulderY = hh - shoulderDrop - 0.004;
  const notchApexY = hh - flapH - 0.004;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, notchShoulderY);
  // Crisp straight diagonal V-notch cut exactly below the photographic flap seam
  shape.lineTo(0.022, notchApexY + 0.012);
  shape.quadraticCurveTo(0, notchApexY, -0.022, notchApexY + 0.012);
  shape.lineTo(-hw, notchShoulderY);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0018,
    bevelEnabled: false,
    curveSegments: 8,
  });

  // Planar front UVs mapped 1:1 to env-*.jpg
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    uv.setXY(i, px / w + 0.5, py / h + 0.5);
  }
  uv.needsUpdate = true;
  return geo;
}

function buildTopFlapGeometry(
  w: number,
  flapH: number,
  shoulderDrop: number,
): THREE.ExtrudeGeometry {
  const hw = w * 0.5 - 0.001;
  const tipH = flapH + 0.005;
  const shDrop = shoulderDrop + 0.003;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, -shDrop * 0.55);
  shape.quadraticCurveTo(hw, -shDrop + 0.002, hw - 0.008, -shDrop);
  // Crisp straight diagonal crease lines matching real env-*.jpg photos
  shape.lineTo(0.022, -tipH + 0.013);
  shape.quadraticCurveTo(0, -tipH - 0.002, -0.022, -tipH + 0.013);
  shape.lineTo(-hw + 0.008, -shDrop);
  shape.quadraticCurveTo(-hw, -shDrop + 0.002, -hw, -shDrop * 0.55);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0014,
    bevelEnabled: false,
    curveSegments: 8,
  });

  // Planar UVs aligned 1:1 with the full envelope front photograph
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    uv.setXY(i, px / w + 0.5, py / ENV_H + 1);
  }
  uv.needsUpdate = true;
  return geo;
}

function buildFlapLinerGeometry(
  w: number,
  flapH: number,
  shoulderDrop: number,
): THREE.ShapeGeometry {
  const hw = w * 0.5 - 0.012;
  const tipH = flapH - 0.01;
  const shDrop = Math.max(0.012, shoulderDrop - 0.002);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -0.005);
  shape.lineTo(hw, -0.005);
  shape.lineTo(hw, -shDrop);
  shape.lineTo(0.018, -tipH + 0.012);
  shape.quadraticCurveTo(0, -tipH, -0.018, -tipH + 0.012);
  shape.lineTo(-hw, -shDrop);
  shape.closePath();
  return new THREE.ShapeGeometry(shape, 8);
}

/**
 * Sculpted hollow teardrop ribbon loop (realistic satin/twine bow instead of round torus donuts).
 */
function buildRibbonBowLoopGeo(isTwine: boolean): THREE.ExtrudeGeometry {
  const len = isTwine ? 0.068 : 0.074;
  const maxH = isTwine ? 0.017 : 0.029;
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.004);
  shape.bezierCurveTo(len * 0.35, -maxH * 0.9, len, -maxH * 0.85, len, maxH * 0.14);
  shape.bezierCurveTo(len, maxH * 0.95, len * 0.34, maxH * 0.92, 0, 0.005);
  shape.closePath();

  const hole = new THREE.Path();
  const thick = isTwine ? 0.0048 : 0.0072;
  hole.moveTo(thick * 1.4, -0.001);
  hole.bezierCurveTo(
    len * 0.38,
    -(maxH - thick) * 0.72,
    len - thick,
    -(maxH - thick) * 0.65,
    len - thick,
    maxH * 0.12,
  );
  hole.bezierCurveTo(
    len - thick,
    (maxH - thick) * 0.72,
    len * 0.38,
    (maxH - thick) * 0.7,
    thick * 1.4,
    0.002,
  );
  hole.closePath();
  shape.holes.push(hole);

  return new THREE.ExtrudeGeometry(shape, {
    depth: isTwine ? 0.0045 : 0.0058,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.001,
    bevelSegments: 2,
    curveSegments: 12,
  });
}

/**
 * Flowing tapered ribbon tail with classic V-notched tip.
 */
function buildRibbonTailGeo(isTwine: boolean): THREE.ExtrudeGeometry {
  const halfW = isTwine ? 0.0028 : 0.0078;
  const len = isTwine ? 0.068 : 0.088;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW * 0.75, 0);
  shape.lineTo(halfW * 0.75, 0);
  shape.lineTo(halfW * 1.15, -len);
  shape.lineTo(0, -len + (isTwine ? 0.002 : 0.012));
  shape.lineTo(-halfW * 1.15, -len);
  shape.closePath();

  return new THREE.ExtrudeGeometry(shape, {
    depth: isTwine ? 0.003 : 0.0024,
    bevelEnabled: true,
    bevelThickness: 0.0005,
    bevelSize: 0.0004,
    bevelSegments: 1,
  });
}

export function Envelope3D({
  placement,
  isHovered,
  isFocused = false,
  isOpening,
  reducedMotion,
  onHoverChange,
  onSelect,
  onOpenComplete,
}: Envelope3DProps) {
  const { envelope, anchor } = placement;
  const tpl = LETTER_TEMPLATES[envelope.template];

  const flapH = ENV_H * tpl.flapTipRatio;
  const shoulderDrop = ENV_H * tpl.flapShoulderRatio;
  const sealY = HALF_H - flapH;
  const tagPivotY = sealY - 0.042;
  const isTwineStyle =
    tpl.tieStyle === 'twine' ||
    tpl.tieStyle === 'leather-twine' ||
    tpl.tieStyle === 'pinecone-sprig';
  const showFullBow =
    tpl.id === 'kraft' ||
    tpl.id === 'ivory-gold' ||
    tpl.id === 'snowfall' ||
    tpl.id === 'velvet-red';
  const isWaxSeal =
    tpl.sealStyle === 'tree-wax' || tpl.sealStyle === 'snowflake-wax';

  const pendulumRef = useRef<THREE.Group>(null);
  const envelopeBodyRef = useRef<THREE.Group>(null);
  const flapPivotRef = useRef<THREE.Group>(null);
  const waxSealRef = useRef<THREE.Group>(null);
  const wrapGroupRef = useRef<THREE.Group>(null);
  const tagPivotRef = useRef<THREE.Group>(null);
  const innerLetterRef = useRef<THREE.Group>(null);
  const auraRingRef = useRef<THREE.Mesh>(null);
  const moteRefs = useRef<Array<THREE.Mesh | null>>([]);

  // Animation & interaction state refs (no React re-renders per frame)
  const openProgressRef = useRef(0);
  const openFiredRef = useRef(false);
  const hoverAmtRef = useRef(0);
  const swayAmpRef = useRef(1);
  const reducedTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const localHoverRef = useRef(false);

  const onOpenCompleteRef = useRef(onOpenComplete);
  onOpenCompleteRef.current = onOpenComplete;

  const anchorYaw = useMemo(
    () => Math.atan2(anchor.outwardDir[0], anchor.outwardDir[2]),
    [anchor.outwardDir],
  );
  const phaseSeed = useMemo(() => (anchor.id * 1.6180339) % (Math.PI * 2), [anchor.id]);

  // Shared cached photorealistic textures (disposed globally by HangingLettersGroup on unmount)
  const textures = useMemo(() => {
    return {
      front: getEnvelopeFrontTexture(envelope.template, envelope.senderName, envelope.recipientName),
      back: getEnvelopeBackTexture(envelope.template),
      interior: getEnvelopeInteriorTexture(envelope.template),
      inner: getInnerLetterTexture(envelope.template, envelope.senderName, envelope.recipientName),
      nameTag: getNameTagTexture(envelope.senderName, envelope.template),
      centerpiece: getCenterpieceTextures(envelope.template),
      bump: getEnvelopeBumpTexture(),
    };
  }, [envelope.template, envelope.senderName, envelope.recipientName]);

  // Local 3D geometries (disposed cleanly on unmount)
  const geometries = useMemo(() => {
    const backShape = buildRoundedRectShape(ENV_W, ENV_H, 0.006);
    const backPanel = new THREE.ExtrudeGeometry(backShape, {
      depth: 0.0028,
      bevelEnabled: true,
      bevelThickness: 0.0007,
      bevelSize: 0.0012,
      bevelSegments: 2,
      curveSegments: 4,
    });
    backPanel.translate(0, 0, -0.0075);

    // Precompute diagonal V-strap length from upper corner straight to photographic flap apex
    const diagDx = HALF_W - 0.004;
    const diagDy = HALF_H - 0.004 - sealY;
    const diagLen = Math.hypot(diagDx, diagDy);

    // Vertical continuation of hanging cord from top edge down behind the center knot
    const topToKnotLen = Math.max(0.05, HALF_H - sealY);

    // Precompute twine string length from seal center down-right to tag eyelet
    const strLen = Math.hypot(TAG_PIVOT_X, tagPivotY - sealY);

    const waxBacking = new THREE.CylinderGeometry(0.033, 0.035, 0.0052, 28);
    waxBacking.rotateX(Math.PI * 0.5);

    return {
      backPanel,
      backFace: new THREE.PlaneGeometry(ENV_W - 0.006, ENV_H - 0.006),
      innerPocketWall: new THREE.PlaneGeometry(ENV_W - 0.01, ENV_H - 0.01),
      sideGusset: new THREE.BoxGeometry(0.004, ENV_H - 0.008, 0.0145),
      bottomGusset: new THREE.BoxGeometry(ENV_W - 0.004, 0.004, 0.0145),
      frontPocket: buildFrontPocketGeometry(ENV_W, ENV_H, flapH, shoulderDrop),
      topFlap: buildTopFlapGeometry(ENV_W, flapH, shoulderDrop),
      flapLiner: buildFlapLinerGeometry(ENV_W, flapH, shoulderDrop),
      // Wrap ribbons / twine geometries aligned strictly to flap apex
      wrapH: new THREE.BoxGeometry(ENV_W + 0.008, isTwineStyle ? 0.0048 : 0.0135, 0.024),
      diagStrap: new THREE.BoxGeometry(diagLen, isTwineStyle ? 0.0042 : 0.0105, 0.0024),
      knotCord: new THREE.BoxGeometry(isTwineStyle ? 0.0042 : 0.009, topToKnotLen, 0.0024),
      bowLoop: buildRibbonBowLoopGeo(isTwineStyle),
      bowKnot: new THREE.SphereGeometry(isTwineStyle ? 0.0068 : 0.0092, 12, 10),
      bowTail: buildRibbonTailGeo(isTwineStyle),
      // High-res centerpiece overlays
      waxBacking,
      waxFace: new THREE.PlaneGeometry(0.088, 0.088),
      charmPlane: new THREE.PlaneGeometry(0.118, 0.118),
      pinePlane: new THREE.PlaneGeometry(0.228, 0.175),
      // Dangling kraft/cream name tag & cord
      tagCard: new THREE.BoxGeometry(TAG_W, TAG_H, 0.004),
      tagFace: new THREE.PlaneGeometry(TAG_W - 0.003, TAG_H - 0.003),
      tagEyelet: new THREE.TorusGeometry(0.0068, 0.0017, 6, 16),
      tagString: new THREE.CylinderGeometry(0.0014, 0.0014, strLen, 6),
      // True 3:4 portrait inner letter card sized to fit cleanly inside the hollow pocket
      innerSheet: new THREE.BoxGeometry(0.207, 0.276, 0.0024),
      innerFace: new THREE.PlaneGeometry(0.203, 0.272),
      // Branch hanging cord & small brass hook ring
      hangingCord: new THREE.CylinderGeometry(
        isTwineStyle ? 0.0022 : 0.0032,
        isTwineStyle ? 0.0022 : 0.0032,
        HANG_LEN,
        6,
      ),
      hookRing: new THREE.TorusGeometry(0.015, 0.003, 8, 18),
      auraRing: new THREE.RingGeometry(0.258, 0.282, 32),
      moteGeo: new THREE.OctahedronGeometry(0.01, 0),
      hitBox: new THREE.BoxGeometry(ENV_W + 0.08, ENV_H + 0.08, 0.11),
    };
  }, [flapH, shoulderDrop, isTwineStyle, sealY, tagPivotY]);

  // Local materials (disposed cleanly on unmount)
  const materials = useMemo(() => {
    const paperOpts = {
      color: '#ffffff',
      roughness: tpl.isVelvet ? 0.88 : tpl.id === 'ivory-gold' ? 0.68 : 0.86,
      metalness: tpl.id === 'ivory-gold' ? 0.06 : 0.02,
      bumpMap: textures.bump,
      bumpScale: tpl.isVelvet ? 0.0022 : 0.0028,
    };

    const velvetSheenColor =
      tpl.id === 'forest-green' ? new THREE.Color('#2f7854') : new THREE.Color('#c92a45');

    const frontMat = tpl.isVelvet
      ? new THREE.MeshPhysicalMaterial({
          ...paperOpts,
          map: textures.front,
          sheen: 0.9,
          sheenColor: velvetSheenColor,
          sheenRoughness: 0.52,
          emissive: new THREE.Color('#000000'),
          emissiveIntensity: 0,
        })
      : new THREE.MeshStandardMaterial({
          ...paperOpts,
          map: textures.front,
          emissive: new THREE.Color('#000000'),
          emissiveIntensity: 0,
        });

    const backMat = tpl.isVelvet
      ? new THREE.MeshPhysicalMaterial({
          ...paperOpts,
          map: textures.back,
          sheen: 0.85,
          sheenColor: velvetSheenColor,
          sheenRoughness: 0.55,
          emissive: new THREE.Color('#000000'),
          emissiveIntensity: 0,
        })
      : new THREE.MeshStandardMaterial({
          ...paperOpts,
          map: textures.back,
          emissive: new THREE.Color('#000000'),
          emissiveIntensity: 0,
        });

    const interiorMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: textures.interior,
      roughness: 0.98,
      metalness: 0,
      envMapIntensity: 0.2,
    });

    const coreMat = new THREE.MeshStandardMaterial({
      color: tpl.envelopeColor,
      roughness: tpl.isVelvet ? 0.88 : 0.82,
      metalness: 0.04,
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
    });

    const linerMat = new THREE.MeshStandardMaterial({
      color: tpl.foilColor ?? tpl.envelopeAccent,
      roughness: tpl.foilColor ? 0.36 : 0.72,
      metalness: tpl.foilColor ? 0.62 : 0.08,
      side: THREE.FrontSide,
    });

    const isGoldSeal = tpl.id === 'ivory-gold' || tpl.id === 'velvet-red';
    const waxBackingMat = new THREE.MeshPhysicalMaterial({
      color: tpl.waxColor,
      roughness: 0.25,
      metalness: isGoldSeal ? 0.55 : 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 1,
      depthWrite: true,
    });

    const waxFaceMat = new THREE.MeshPhysicalMaterial({
      map: textures.centerpiece.map,
      bumpMap: textures.centerpiece.bump,
      bumpScale: 0.005,
      roughness: 0.22,
      metalness: isGoldSeal ? 0.58 : 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.14,
      transparent: true,
      alphaTest: 0.12,
      opacity: 1,
      depthWrite: true,
    });

    const charmMat = new THREE.MeshPhysicalMaterial({
      map: textures.centerpiece.map,
      bumpMap: textures.centerpiece.bump,
      bumpScale: 0.004,
      roughness: 0.16,
      metalness: 0.9,
      clearcoat: 0.95,
      clearcoatRoughness: 0.12,
      transparent: true,
      alphaTest: 0.15,
      opacity: 1,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    const pineClusterMat = new THREE.MeshStandardMaterial({
      map: textures.centerpiece.map,
      bumpMap: textures.centerpiece.bump,
      bumpScale: 0.0055,
      roughness: 0.78,
      metalness: 0.04,
      transparent: true,
      alphaTest: 0.14,
      opacity: 1,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    const innerCardMat = new THREE.MeshStandardMaterial({
      color: tpl.paperBg,
      roughness: 0.84,
      metalness: 0.02,
    });

    const innerFrontMat = new THREE.MeshStandardMaterial({
      map: textures.inner,
      roughness: 0.82,
      metalness: 0.02,
      transparent: tpl.id === 'parchment',
      alphaTest: tpl.id === 'parchment' ? 0.15 : 0,
    });

    const isSatin = tpl.tieStyle === 'gold-ribbon' || tpl.tieStyle === 'silver-ribbon';
    const ribbonMat = new THREE.MeshPhysicalMaterial({
      color: tpl.ribbonColor,
      roughness: isSatin ? 0.24 : 0.88,
      metalness: isSatin ? 0.58 : 0.04,
      clearcoat: isSatin ? 0.45 : 0,
      transparent: true,
      opacity: 1,
      depthWrite: true,
    });

    const twineStringMat = new THREE.MeshStandardMaterial({
      color: tpl.tieStyle === 'leather-twine' ? '#5e3c20' : '#b89464',
      roughness: 0.92,
      metalness: 0.02,
      transparent: true,
      opacity: 1,
      depthWrite: true,
    });

    const tagBackMat = new THREE.MeshStandardMaterial({
      color: tpl.id === 'ivory-gold' ? '#e7d7b8' : '#c6a06e',
      roughness: 0.88,
      metalness: 0.02,
      transparent: true,
      opacity: 1,
      depthWrite: true,
    });

    const tagFrontMat = new THREE.MeshStandardMaterial({
      map: textures.nameTag,
      roughness: 0.86,
      metalness: 0.02,
      bumpMap: textures.bump,
      bumpScale: 0.002,
      transparent: true,
      opacity: 1,
      depthWrite: true,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d8b263',
      roughness: 0.26,
      metalness: 0.88,
    });

    const auraMat = new THREE.MeshBasicMaterial({
      color: _hdrGold.clone(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const moteMat = new THREE.MeshBasicMaterial({
      color: _hdrSparkle.clone(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });

    return {
      frontMat,
      backMat,
      interiorMat,
      coreMat,
      linerMat,
      waxBackingMat,
      waxFaceMat,
      charmMat,
      pineClusterMat,
      innerCardMat,
      innerFrontMat,
      ribbonMat,
      twineStringMat,
      tagBackMat,
      tagFrontMat,
      brassMat,
      auraMat,
      moteMat,
      hitMat,
    };
  }, [tpl, textures]);

  // Pre-seeded orbital params for 6 delicate sparkle motes
  const moteSeeds = useMemo(() => {
    return Array.from({ length: MOTES_COUNT }, (_, i) => {
      const a = (i / MOTES_COUNT) * Math.PI * 2 + phaseSeed * 0.4;
      return {
        angle: a,
        radius: 0.26 + (i % 3) * 0.032,
        speed: 0.42 + (i % 2) * 0.18,
        yOffset: (i - 2.5) * 0.055,
      };
    });
  }, [phaseSeed]);

  // Dispose local geometries & materials and restore cursor cleanly
  useEffect(() => {
    return () => {
      if (reducedTimerRef.current !== null) {
        window.clearTimeout(reducedTimerRef.current);
        reducedTimerRef.current = null;
      }
      if (localHoverRef.current && typeof document !== 'undefined') {
        document.body.style.cursor = 'auto';
        localHoverRef.current = false;
      }
      Object.values(geometries).forEach((g) => g.dispose());
      Object.values(materials).forEach((m) => m.dispose());
    };
  }, [geometries, materials]);

  // Reset open completion guard & handle reduced-motion opening transition
  useEffect(() => {
    if (!isOpening) {
      openFiredRef.current = false;
      if (reducedTimerRef.current !== null) {
        window.clearTimeout(reducedTimerRef.current);
        reducedTimerRef.current = null;
      }
      return;
    }

    if (reducedMotion && !openFiredRef.current) {
      openProgressRef.current = 1;
      openFiredRef.current = true;
      reducedTimerRef.current = window.setTimeout(() => {
        reducedTimerRef.current = null;
        onOpenCompleteRef.current();
      }, 180);
    }
  }, [isOpening, reducedMotion]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;

    // 1. Advance / reverse opening progress smoothly & interruptibly
    if (!reducedMotion) {
      if (isOpening) {
        openProgressRef.current = Math.min(
          1,
          openProgressRef.current + dt / OPEN_DURATION_SEC,
        );
        if (openProgressRef.current >= 0.94 && !openFiredRef.current) {
          openFiredRef.current = true;
          onOpenCompleteRef.current();
        }
      } else if (openProgressRef.current > 0) {
        openProgressRef.current = Math.max(
          0,
          openProgressRef.current - dt / CLOSE_DURATION_SEC,
        );
      }
    } else if (!isOpening) {
      openProgressRef.current = 0;
    }

    const p = openProgressRef.current;

    // 2. Smooth hover / keyboard focus interpolation
    const isActive = isHovered || isFocused;
    const hoverTarget = isActive || isOpening ? 1 : 0;
    const hoverLerp = reducedMotion ? 1 : 1 - Math.exp(-dt * 11);
    hoverAmtRef.current += (hoverTarget - hoverAmtRef.current) * hoverLerp;
    const h = hoverAmtRef.current;

    // 3. Gentle pendulum sway around branch hook (calms smoothly on hover/focus/open)
    const swayTarget = isActive || isOpening || reducedMotion ? 0 : 1;
    swayAmpRef.current += (swayTarget - swayAmpRef.current) * (1 - Math.exp(-dt * 6));
    const swayAmp = swayAmpRef.current;

    if (pendulumRef.current) {
      const swayZ = Math.sin(t * 1.15 + phaseSeed) * 0.048 * swayAmp;
      const swayX = 0.05 + Math.cos(t * 0.85 + phaseSeed * 1.3) * 0.025 * swayAmp;
      pendulumRef.current.rotation.z = swayZ;
      pendulumRef.current.rotation.x = swayX * (1 - h * 0.85);
    }

    // Compute unread breathing pulse (or static glow under reduced-motion) with zero allocations
    _unreadGlowInput.unread = envelope.unread === true && !isOpening;
    _unreadGlowInput.reducedMotion = reducedMotion;
    _unreadGlowInput.elapsedSec = t;
    _unreadGlowInput.slot = envelope.slot;
    const unreadGlow = computeUnreadGlowState(_unreadGlowInput, _unreadGlowOut);

    // 4. Envelope body hover lift, scale, subtle emissive warmth & camera-facing open twist
    if (envelopeBodyRef.current) {
      envelopeBodyRef.current.position.y = -HOOK_Y + h * 0.032;
      const hoverScale = (isActive ? 0.09 : isOpening ? 0.11 : 0) * h;
      const scaleTarget = 1 + Math.max(hoverScale, unreadGlow.scaleBoost);
      envelopeBodyRef.current.scale.setScalar(scaleTarget);

      const faceBlend = easeOutCubic(Math.min(1, p / 0.28));
      let targetLocalYaw = 0;
      if (faceBlend > 0.001) {
        envelopeBodyRef.current.getWorldPosition(_worldPos);
        _toCamera.subVectors(state.camera.position, _worldPos);
        const worldCamYaw = Math.atan2(_toCamera.x, _toCamera.z);
        targetLocalYaw = normalizeAngleDelta(worldCamYaw - anchorYaw) * faceBlend;
      }
      envelopeBodyRef.current.rotation.y +=
        (targetLocalYaw - envelopeBodyRef.current.rotation.y) *
        (reducedMotion ? 1 : 1 - Math.exp(-dt * 12));
    }

    // Warm emissive highlight on pointer hover, keyboard focus, or unread state
    const hoverEmissive = isHovered ? 0.24 : isFocused ? 0.22 : 0;
    const emissiveIntensity = Math.max(hoverEmissive, unreadGlow.emissiveIntensity);
    if (emissiveIntensity > 0) {
      materials.frontMat.emissive.copy(_warmEmissive);
      materials.frontMat.emissiveIntensity = emissiveIntensity;
      materials.backMat.emissive.copy(_warmEmissive);
      materials.backMat.emissiveIntensity = emissiveIntensity * 0.85;
      materials.coreMat.emissive.copy(_warmEmissive);
      materials.coreMat.emissiveIntensity = emissiveIntensity * 0.7;
    } else if (materials.frontMat.emissiveIntensity !== 0) {
      materials.frontMat.emissive.copy(_darkEmissive);
      materials.frontMat.emissiveIntensity = 0;
      materials.backMat.emissive.copy(_darkEmissive);
      materials.backMat.emissiveIntensity = 0;
      materials.coreMat.emissive.copy(_darkEmissive);
      materials.coreMat.emissiveIntensity = 0;
    }

    // 5. Wrap ribbons, bow, centerpiece & hanging tag dissolve cleanly BEFORE top flap opens
    const wrapFadeT = easeOutCubic(Math.max(0, Math.min(1, p / 0.22)));
    const wrapAlpha = Math.max(0, 1 - wrapFadeT * 1.15);
    materials.ribbonMat.opacity = p > 0.01 ? wrapAlpha : 1;
    materials.twineStringMat.opacity = wrapAlpha;
    materials.tagBackMat.opacity = wrapAlpha;
    materials.tagFrontMat.opacity = wrapAlpha;

    if (wrapGroupRef.current) {
      wrapGroupRef.current.visible = wrapAlpha > 0.04;
    }
    if (tagPivotRef.current) {
      tagPivotRef.current.visible = wrapAlpha > 0.04;
      tagPivotRef.current.rotation.z =
        0.13 + Math.sin(t * 1.48 + phaseSeed + 0.9) * 0.052 * swayAmp;
      tagPivotRef.current.rotation.x = Math.cos(t * 1.15 + phaseSeed) * 0.028 * swayAmp;
    }

    const sealT = easeOutCubic(Math.max(0, Math.min(1, (p - 0.02) / 0.22)));
    if (waxSealRef.current) {
      const sealScale = Math.max(0.01, 1 - sealT * 0.82);
      waxSealRef.current.scale.setScalar(sealScale);
      waxSealRef.current.position.z = 0.0056 + sealT * 0.032;
      waxSealRef.current.rotation.z = sealT * 0.28;
      waxSealRef.current.visible = sealT < 0.96;
    }
    const sealAlpha = Math.max(0, 1 - sealT * 1.15);
    materials.waxBackingMat.opacity = sealAlpha;
    materials.waxFaceMat.opacity = sealAlpha;
    materials.charmMat.opacity = sealAlpha;
    materials.pineClusterMat.opacity = sealAlpha;

    // Top V-flap swings smoothly outward and up to -190°, sliding its hinge smoothly behind the rising card
    const flapT = easeOutCubic(Math.max(0, Math.min(1, (p - 0.16) / 0.44)));
    if (flapPivotRef.current) {
      flapPivotRef.current.rotation.x = -3.32 * flapT;
      const flapShiftT = easeOutCubic(Math.max(0, Math.min(1, (flapT - 0.35) / 0.5)));
      flapPivotRef.current.position.z = 0.0092 - flapShiftT * 0.012;
    }

    // 6. Photorealistic 3:4 inner stationery card rises straight out of the hollow pocket channel
    //    (strictly behind the V-notched front pocket at +0.0062, strictly in front of the open flap liner at -0.0021)
    const letterT = easeOutCubic(Math.max(0, Math.min(1, (p - 0.38) / 0.56)));
    if (innerLetterRef.current) {
      innerLetterRef.current.position.y = -0.008 + letterT * 0.295;
      innerLetterRef.current.position.z = 0.0008;
      innerLetterRef.current.rotation.x = 0;
      innerLetterRef.current.visible = p > 0.16;
    }

    // 7. Subtle warm gold aura halo (hover/focus + unread glow) & 6 rising sparkle motes
    const showHoverAura = isActive || h > 0.02;
    const showUnreadAura = unreadGlow.active && unreadGlow.haloOpacity > 0.001;
    const showAura = showHoverAura || showUnreadAura;
    if (auraRingRef.current) {
      auraRingRef.current.visible = showAura;
      if (showAura) {
        let hoverOpacity = 0;
        if (showHoverAura) {
          const hoverPulse = reducedMotion
            ? 0.92
            : 0.72 + Math.sin(t * 2.4 + phaseSeed) * 0.22;
          const baseOpacity = isHovered ? 0.44 : isFocused ? 0.4 : 0;
          hoverOpacity = Math.max(baseOpacity * hoverPulse, h * 0.4);
        }
        const targetOpacity = Math.max(hoverOpacity, unreadGlow.haloOpacity);
        if (reducedMotion || (!showHoverAura && showUnreadAura)) {
          materials.auraMat.opacity = targetOpacity;
        } else {
          materials.auraMat.opacity +=
            (targetOpacity - materials.auraMat.opacity) * (1 - Math.exp(-dt * 9));
        }
        const ringScale = reducedMotion
          ? isActive
            ? 1.03
            : 1.02
          : showHoverAura
            ? 1.0 + Math.sin(t * 2.4 + phaseSeed) * 0.045 + h * 0.07
            : 1.0 + unreadGlow.scaleBoost * 1.4;
        auraRingRef.current.scale.setScalar(ringScale);
      } else if (materials.auraMat.opacity !== 0) {
        materials.auraMat.opacity = 0;
        auraRingRef.current.scale.setScalar(1);
      }
    }

    const moteAlphaTarget = isHovered
      ? 0.92
      : isFocused
        ? reducedMotion
          ? 0.78
          : 0.7 + Math.sin(t * 2.1 + phaseSeed) * 0.2
        : 0;
    materials.moteMat.opacity +=
      (moteAlphaTarget - materials.moteMat.opacity) * (1 - Math.exp(-dt * 8));

    const showMotes = materials.moteMat.opacity > 0.01;
    for (let i = 0; i < MOTES_COUNT; i++) {
      const mesh = moteRefs.current[i];
      if (!mesh) continue;
      mesh.visible = showMotes;
      if (!showMotes) continue;
      const seed = moteSeeds[i];
      const ang = seed.angle + (reducedMotion ? 0 : t * seed.speed * 0.45);
      const lift = reducedMotion
        ? seed.yOffset
        : ((t * 0.08 + i * 0.17) % 0.36) - 0.14;
      mesh.position.set(
        Math.cos(ang) * seed.radius,
        lift + h * 0.04,
        -0.025 + Math.sin(ang * 2) * 0.035,
      );
      if (!reducedMotion) {
        mesh.rotation.y = t * 1.4 + i;
        mesh.rotation.x = t * 0.9 + i * 0.7;
      }
      const twinkle = reducedMotion ? 1 : 0.75 + Math.sin(t * 3.8 + i * 1.9) * 0.3;
      mesh.scale.setScalar(twinkle);
    }
  });

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    localHoverRef.current = true;
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'pointer';
    }
    onHoverChange(envelope);
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    localHoverRef.current = false;
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'auto';
    }
    onHoverChange(null);
  };

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerDownRef.current = {
      x: e.clientX,
      y: e.clientY,
      pointerId: e.pointerId,
    };
  };

  const handlePointerUp = (e: ThreeEvent<PointerEvent>) => {
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start || start.pointerId !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (dist < TAP_MAX_PX) {
      e.stopPropagation();
      onSelect(placement);
    }
  };

  const diagAngle = Math.atan2(HALF_H - 0.004 - sealY, HALF_W - 0.004);

  return (
    <group
      name={`envelope-anchor-${anchor.id}`}
      position={anchor.position}
      rotation={[0, anchorYaw, 0]}
    >
      {/* Pendulum group pivots right at the real woody pine twig passing through hookRing center */}
      <group ref={pendulumRef} position={[0, HOOK_Y, 0]}>
        <mesh geometry={geometries.hookRing} material={materials.brassMat} position={[0, 0, 0]} />

        {/* Slim vertical hanging cord from bottom of brass ring straight down to top edge */}
        <mesh
          geometry={geometries.hangingCord}
          material={materials.ribbonMat}
          position={[0, -0.012 - HANG_LEN * 0.5, 0]}
        />

        {/* Envelope body group */}
        <group ref={envelopeBodyRef} position={[0, -HOOK_Y, 0]}>
          {/* Warm pulsing gold halo aura ring & rising sparkle motes */}
          <mesh
            ref={auraRingRef}
            geometry={geometries.auraRing}
            material={materials.auraMat}
            position={[0, 0, -0.028]}
            visible={false}
          />
          {moteSeeds.map((_, i) => (
            <mesh
              key={i}
              ref={(el) => {
                moteRefs.current[i] = el;
              }}
              geometry={geometries.moteGeo}
              material={materials.moteMat}
              visible={false}
            />
          ))}

          {/* True hollow 3D envelope pocket assembly (open top, zero ghost closed flap) */}
          <mesh
            geometry={geometries.backPanel}
            material={materials.coreMat}
            castShadow
            receiveShadow
          />

          {/* Seamless flap-free outer rear surface */}
          <mesh
            geometry={geometries.backFace}
            material={materials.backMat}
            position={[0, 0, -0.009]}
            rotation={[0, Math.PI, 0]}
          />

          {/* Darkened inner cavity back wall revealed when top V-flap lifts */}
          <mesh
            geometry={geometries.innerPocketWall}
            material={materials.interiorMat}
            position={[0, 0, -0.0038]}
          />

          {/* Left, right, and bottom edge gussets (top edge completely open) */}
          <mesh
            geometry={geometries.sideGusset}
            material={materials.coreMat}
            position={[-HALF_W + 0.002, 0, -0.0008]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={geometries.sideGusset}
            material={materials.coreMat}
            position={[HALF_W - 0.002, 0, -0.0008]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={geometries.bottomGusset}
            material={materials.coreMat}
            position={[0, -HALF_H + 0.002, -0.0008]}
            castShadow
            receiveShadow
          />

          {/* True 3:4 portrait inner stationery card nestled inside the hollow pocket */}
          <group ref={innerLetterRef} position={[0, -0.008, 0.0008]} visible={false}>
            {tpl.id !== 'parchment' && (
              <mesh geometry={geometries.innerSheet} material={materials.innerCardMat} />
            )}
            <mesh
              geometry={geometries.innerFace}
              material={materials.innerFrontMat}
              position={[0, 0, tpl.id === 'parchment' ? 0.0016 : 0.0015]}
            />
          </group>

          {/* V-notched front pocket plate (top triangular flap physically cut out!) */}
          <mesh
            geometry={geometries.frontPocket}
            material={materials.frontMat}
            position={[0, 0, 0.0062]}
            castShadow
            receiveShadow
          />

          {/* Wrap ribbons / twine straps + sculpted flat-ribbon bow resting cleanly at flap apex */}
          <group ref={wrapGroupRef}>
            {/* Horizontal wrap around pocket aligned strictly with photographic flap tip */}
            <mesh
              geometry={geometries.wrapH}
              material={materials.ribbonMat}
              position={[0, sealY, 0.0012]}
            />

            {/* Diagonal V-flap straps from upper corners meeting at seal apex */}
            <mesh
              geometry={geometries.diagStrap}
              material={materials.ribbonMat}
              position={[-(HALF_W - 0.004) * 0.5, (HALF_H - 0.004 + sealY) * 0.5, 0.0136]}
              rotation={[0, 0, -diagAngle]}
            />
            <mesh
              geometry={geometries.diagStrap}
              material={materials.ribbonMat}
              position={[(HALF_W - 0.004) * 0.5, (HALF_H - 0.004 + sealY) * 0.5, 0.0136]}
              rotation={[0, 0, diagAngle]}
            />

            {/* Vertical cord continuation from top edge down behind the bow knot */}
            <mesh
              geometry={geometries.knotCord}
              material={materials.ribbonMat}
              position={[0, (HALF_H + sealY) * 0.5, 0.0142]}
            />

            {/* Sculpted hollow teardrop ribbon bow (matches kraft, ivory-gold, snowfall, velvet-red) */}
            {showFullBow && (
              <group position={[0, sealY + 0.036, 0.0182]}>
                {/* Left & right curved flat-ribbon loops flaring outward and slightly upward */}
                <mesh
                  geometry={geometries.bowLoop}
                  material={materials.ribbonMat}
                  position={[0, 0, -0.001]}
                  rotation={[0.14, 0.24, -0.22]}
                  scale={[-1, 1, 1]}
                />
                <mesh
                  geometry={geometries.bowLoop}
                  material={materials.ribbonMat}
                  position={[0, 0, -0.001]}
                  rotation={[0.14, -0.24, 0.22]}
                />
                {/* Pinched center knot */}
                <mesh
                  geometry={geometries.bowKnot}
                  material={materials.ribbonMat}
                  scale={[1.15, 0.9, 0.85]}
                />
                {/* Two flowing V-notched ribbon tails tucked gently behind seal */}
                <mesh
                  geometry={geometries.bowTail}
                  material={materials.ribbonMat}
                  position={[-0.008, -0.004, -0.002]}
                  rotation={[0, 0, -0.44]}
                />
                <mesh
                  geometry={geometries.bowTail}
                  material={materials.ribbonMat}
                  position={[0.008, -0.004, -0.002]}
                  rotation={[0, 0, 0.44]}
                />
              </group>
            )}

            {/* Tight minimal leather twine knot for antique burnt parchment (no big loops) */}
            {tpl.id === 'parchment' && (
              <mesh
                geometry={geometries.bowKnot}
                material={materials.ribbonMat}
                position={[0, sealY + 0.008, 0.0182]}
              />
            )}

            {/* Thin twine connecting centerpiece knot down-right to the dangling name tag eyelet */}
            <mesh
              geometry={geometries.tagString}
              material={materials.twineStringMat}
              position={[TAG_PIVOT_X * 0.5, (sealY + tagPivotY) * 0.5, 0.02]}
              rotation={[0, 0, Math.atan2(tagPivotY - sealY, TAG_PIVOT_X) + Math.PI * 0.5]}
            />
          </group>

          {/* Dangling 3D hanging kraft/cream name tag ("Từ: <sender>") */}
          <group
            ref={tagPivotRef}
            position={[TAG_PIVOT_X, tagPivotY, 0.024]}
            rotation={[0, 0, 0.13]}
          >
            <mesh geometry={geometries.tagEyelet} material={materials.brassMat} position={[0, 0, 0.0026]} />
            <group position={[TAG_OFFSET_X, TAG_OFFSET_Y, 0]}>
              <mesh geometry={geometries.tagCard} material={materials.tagBackMat} castShadow />
              <mesh
                geometry={geometries.tagFace}
                material={materials.tagFrontMat}
                position={[0, 0, 0.0022]}
              />
            </group>
          </group>

          {/* Articulated triangular top flap matched to exact photographic V-flap geometry */}
          <group ref={flapPivotRef} position={[0, HALF_H, 0.0092]}>
            <mesh geometry={geometries.topFlap} material={materials.frontMat} castShadow />
            <mesh
              geometry={geometries.flapLiner}
              material={materials.linerMat}
              position={[0, 0, -0.0007]}
              rotation={[0, Math.PI, 0]}
            />

            {/* Photorealistic 512×512 studio centerpiece mounted strictly at V-flap apex */}
            <group ref={waxSealRef} position={[0, -flapH + 0.002, 0.0056]}>
              {isWaxSeal && (
                <>
                  <mesh geometry={geometries.waxBacking} material={materials.waxBackingMat} castShadow />
                  <mesh
                    geometry={geometries.waxFace}
                    material={materials.waxFaceMat}
                    position={[0, 0, 0.0038]}
                  />
                </>
              )}

              {tpl.sealStyle === 'snowflake-charm' && (
                <>
                  <mesh
                    geometry={geometries.charmPlane}
                    material={materials.charmMat}
                    position={[0, 0, 0.003]}
                  />
                  <mesh
                    geometry={geometries.charmPlane}
                    material={materials.charmMat}
                    position={[0, 0, 0.0072]}
                    castShadow
                  />
                </>
              )}

              {tpl.sealStyle === 'pinecone' && (
                <>
                  <mesh
                    geometry={geometries.pinePlane}
                    material={materials.pineClusterMat}
                    position={[0, 0.004, 0.002]}
                    scale={[1.04, 1.04, 1]}
                  />
                  <mesh
                    geometry={geometries.pinePlane}
                    material={materials.pineClusterMat}
                    position={[0, 0.004, 0.0085]}
                    castShadow
                  />
                </>
              )}
            </group>
          </group>

          {/* Forgiving invisible hit box for effortless mobile tap & hover */}
          <mesh
            geometry={geometries.hitBox}
            material={materials.hitMat}
            onPointerOver={handlePointerOver}
            onPointerOut={handlePointerOut}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => {
              pointerDownRef.current = null;
            }}
          />
        </group>
      </group>
    </group>
  );
}
