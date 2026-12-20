import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { createSnowGroundTextures } from '../textures/proceduralTextures';
import { createSnowDriftMaterial } from '../textures/snowShader';
import { SnowYardDetails } from './SnowYardDetails';
import type { QualityTier } from '../../types/scene';

interface WinterEnvironmentProps {
  enableShadows: boolean;
  shadowMapSize: number;
  tier: QualityTier;
  reducedMotion: boolean;
}

const TERRAIN_RADIUS = 145;
const HORIZON_FOG_COLOR = new THREE.Color().setRGB(
  0.05,
  0.104,
  0.206,
  THREE.LinearSRGBColorSpace,
);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uHorizonColor;
  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float starLayer(vec2 uv, float scale, float density, float t) {
    vec2 gv = fract(uv * scale) - 0.5;
    vec2 id = floor(uv * scale);
    float rnd = hash21(id);
    if (rnd < density) return 0.0;

    vec2 offset = vec2(hash21(id + 13.7), hash21(id + 71.3)) - 0.5;
    float d = length(gv - offset * 0.62);
    float twinkle = 0.62 + 0.38 * sin(t * (1.2 + fract(rnd * 37.0) * 2.5) + rnd * 91.0);
    float core = smoothstep(0.085, 0.0, d);
    return core * core * twinkle * (0.55 + 0.45 * fract(rnd * 17.3));
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, -0.2, 1.0);

    vec3 horizonColor = uHorizonColor;            // exact linear match to scene fog
    vec3 midSkyColor = vec3(0.020, 0.051, 0.118); // velvety midnight navy #050d1e
    vec3 zenithColor = vec3(0.008, 0.020, 0.047); // deep starfield sky #02050c

    float lowBlend = smoothstep(0.02, 0.32, h);
    float highBlend = smoothstep(0.24, 0.88, h);

    vec3 col = mix(horizonColor, midSkyColor, lowBlend);
    col = mix(col, zenithColor, highBlend);

    // Subtle warm-amber atmospheric haze lifted slightly above the fogged horizon line
    float horizonGlow = exp(-abs(h - 0.065) * 10.0) * smoothstep(0.0, 0.055, h);
    col += vec3(0.052, 0.032, 0.018) * horizonGlow * 0.48;

    // Very delicate midnight high-altitude icy veil
    float veil = sin(dir.x * 2.4 + dir.z * 1.9 + uTime * 0.02) * 0.5 + 0.5;
    col += vec3(0.008, 0.022, 0.042) * veil * smoothstep(0.15, 0.55, h) * (1.0 - smoothstep(0.55, 0.92, h));

    // Crisp procedural twinkling starfield fading gracefully into horizon fog
    float starMask = smoothstep(0.07, 0.34, h);
    if (starMask > 0.001) {
      float lon = atan(dir.z, dir.x);
      float lat = asin(clamp(dir.y, -1.0, 1.0));
      vec2 skyUv = vec2(lon / 6.2831853 + 0.5, lat / 3.14159265 + 0.5);

      float s1 = starLayer(skyUv, 82.0, 0.955, uTime);
      float s2 = starLayer(skyUv + 0.37, 148.0, 0.968, uTime * 0.85);
      float s3 = starLayer(skyUv + 0.71, 44.0, 0.986, uTime * 0.7);

      vec3 starCol = vec3(0.9, 0.94, 1.0) * (s1 * 0.75 + s2 * 0.45) +
                     vec3(1.0, 0.92, 0.78) * (s3 * 1.05);
      col += starCol * starMask;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function getCourtyardPathX(z: number): number {
  return Math.sin(z * 0.42 - 0.6) * 0.65;
}

export function getSnowGroundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // Gently crowned clearing cradling the tree trunk base
  const baseMound = Math.exp(-r * r * 0.16) * 0.12;

  // Winding front courtyard walkway depression flanked by crisp sculpted snow banks
  let pathMod = 0;
  if (z > 1.8 && z < 11.2) {
    const pathX = getCourtyardPathX(z);
    const dist = Math.abs(x - pathX);
    const zFade =
      Math.min(1, Math.max(0, (z - 1.8) / 1.2)) *
      Math.min(1, Math.max(0, (11.2 - z) / 2.0));
    // Compacted walkway trough
    const trough = -Math.exp(-dist * dist * 1.35) * 0.055;
    // Powdery raised snow banks flanking both edges of the path (|x - xPath| in ~1.1..3.2)
    const bankDist = dist - 2.05;
    const banks = Math.exp(-bankDist * bankDist * 1.05) * 0.28;
    pathMod = (trough + banks) * zFade;
  }

  // Crisp undulating midground snow drifts
  const driftA = Math.sin(x * 0.28 + z * 0.17) * Math.cos(z * 0.22 - x * 0.13) * 0.2;
  const driftB = Math.sin(x * 0.56 - z * 0.42) * 0.055;
  const driftMask = Math.min(1, Math.max(0, (r - 1.8) / 3.2));

  // Bounded alpine snow hills & rolling outer foothills that melt seamlessly into fog
  const angle = Math.atan2(z, x);
  const midHill =
    smoothstep(10.0, 36.0, r) *
    2.35 *
    (0.72 + 0.18 * Math.sin(angle * 5.0 + 0.8) + 0.1 * Math.cos(angle * 3.0 - 0.5));
  const farFoothills =
    smoothstep(32.0, 74.0, r) *
    (1.0 - smoothstep(106.0, 140.0, r)) *
    2.6 *
    (0.55 +
      0.26 * Math.sin(angle * 4.0 + 1.4 + r * 0.032) +
      0.19 * Math.cos(angle * 7.0 - 0.9 - r * 0.024));
  const outerDescent = smoothstep(112.0, 145.0, r) * -2.2;

  return baseMound + pathMod + (driftA + driftB) * driftMask + midHill + farFoothills + outerDescent;
}

function buildSnowGroundGeometry(radialSegments: number, ringSegments: number): THREE.BufferGeometry {
  const vertexCount = 1 + ringSegments * radialSegments;
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  // Welded center vertex (r = 0)
  positions[0] = 0;
  positions[1] = getSnowGroundHeight(0, 0);
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5;

  // Non-linear concentric polar rings: dense courtyard foreground, smooth infinite foothills
  let vIdx = 1;
  for (let ri = 1; ri <= ringSegments; ri += 1) {
    const r = TERRAIN_RADIUS * Math.pow(ri / ringSegments, 1.85);
    for (let s = 0; s < radialSegments; s += 1) {
      const angle = (s / radialSegments) * Math.PI * 2;
      const x = r * Math.sin(angle);
      const z = r * Math.cos(angle);
      const y = getSnowGroundHeight(x, z);

      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = z;

      // Planar world-space UVs preserve identical snow ripple scale with zero polar seam
      uvs[vIdx * 2] = x / 56 + 0.5;
      uvs[vIdx * 2 + 1] = -z / 56 + 0.5;
      vIdx += 1;
    }
  }

  const indexCount = radialSegments * 3 + (ringSegments - 1) * radialSegments * 6;
  const indices = new Uint32Array(indexCount);
  let iIdx = 0;

  // Inner triangle fan (CCW looking down => +Y upward normals)
  const firstRingStart = 1;
  for (let s = 0; s < radialSegments; s += 1) {
    const s1 = (s + 1) % radialSegments;
    indices[iIdx] = 0;
    indices[iIdx + 1] = firstRingStart + s;
    indices[iIdx + 2] = firstRingStart + s1;
    iIdx += 3;
  }

  // Welded outer rings
  for (let ri = 2; ri <= ringSegments; ri += 1) {
    const prevRing = 1 + (ri - 2) * radialSegments;
    const curRing = 1 + (ri - 1) * radialSegments;
    for (let s = 0; s < radialSegments; s += 1) {
      const s1 = (s + 1) % radialSegments;
      const a = prevRing + s;
      const b = prevRing + s1;
      const c = curRing + s;
      const d = curRing + s1;

      indices[iIdx] = a;
      indices[iIdx + 1] = c;
      indices[iIdx + 2] = d;
      indices[iIdx + 3] = a;
      indices[iIdx + 4] = d;
      indices[iIdx + 5] = b;
      iIdx += 6;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

function buildGroundGlowGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(8.2, 8.2, 24, 24);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, getSnowGroundHeight(x, z) + 0.018);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildGroundGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 186, 92, 0.42)');
    grad.addColorStop(0.32, 'rgba(255, 160, 68, 0.22)');
    grad.addColorStop(0.65, 'rgba(255, 138, 48, 0.06)');
    grad.addColorStop(1.0, 'rgba(255, 120, 32, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function applySnowYardShader(material: THREE.MeshStandardMaterial): void {
  material.customProgramCacheKey = () => 'snow-yard-ground-v2';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vYardWorldPos;
varying vec3 vYardWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 _ywWp = modelMatrix * vec4( transformed, 1.0 );
vYardWorldPos = _ywWp.xyz;
vYardWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vYardWorldPos;
varying vec3 vYardWorldNormal;

float yardHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 _ywN = normalize(vYardWorldNormal);
float _ywR = length(vYardWorldPos.xz);

// World-space slope & drift shadow contrast (cool sapphire troughs vs crisp white crests)
vec3 _ywMoonDir = normalize(vec3(-8.5, 11.5, -9.5));
float _ywFacing = dot(_ywN, _ywMoonDir) * 0.5 + 0.5;
float _ywHeightCrest = smoothstep(-0.08, 0.42, vYardWorldPos.y);
vec3 _ywShadowCol = vec3(0.337, 0.451, 0.612); // #56739c cool twilight blue
vec3 _ywCrestCol = vec3(0.933, 0.965, 1.0);    // #eef6ff crisp frosty white
float _ywShadeMask = clamp(1.0 - _ywFacing, 0.0, 1.0) * 0.42 + (1.0 - _ywHeightCrest) * 0.18;
diffuseColor.rgb = mix(diffuseColor.rgb, _ywCrestCol, _ywHeightCrest * 0.24);
diffuseColor.rgb = mix(diffuseColor.rgb, _ywShadowCol, _ywShadeMask * 0.34);

// Compacted winding front footpath tone + brighter powdery ridge highlights along edges
if (vYardWorldPos.z > 1.8 && vYardWorldPos.z < 10.6) {
  float _ywPathX = sin(vYardWorldPos.z * 0.42 - 0.6) * 0.65;
  float _ywDist = abs(vYardWorldPos.x - _ywPathX);
  float _ywZFade = smoothstep(1.8, 3.0, vYardWorldPos.z) * (1.0 - smoothstep(8.4, 10.6, vYardWorldPos.z));
  float _ywInPath = exp(-_ywDist * _ywDist * 1.45) * _ywZFade;
  float _ywEdgeRidge = exp(-pow(_ywDist - 1.35, 2.0) * 2.2) * _ywZFade;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.66, 0.78), _ywInPath * 0.28);
  diffuseColor.rgb = mix(diffuseColor.rgb, _ywCrestCol, _ywEdgeRidge * 0.22);
}

// Soft ambient occlusion darkening directly under the tree skirt so tree sits firmly planted
float _ywTreeAO = smoothstep(0.55, 2.35, _ywR);
diffuseColor.rgb *= mix(0.68, 1.0, _ywTreeAO);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 _ywV = normalize(cameraPosition - vYardWorldPos);
float _ywDistFade = 1.0 - smoothstep(6.0, 14.5, length(vYardWorldPos.xz));
// Delicate cool blue twilight bounce in lower troughs
totalEmissiveRadiance += vec3(0.032, 0.068, 0.13) * (1.0 - smoothstep(0.0, 0.35, vYardWorldPos.y));
// Crisp subtle view-dependent crystalline snow micro-sparkles (safe below 0.92 bloom threshold)
if (_ywDistFade > 0.01) {
  float _ywCell = yardHash31(floor(vYardWorldPos * 26.0));
  float _ywGlint = pow(max(0.0, 1.0 - abs(fract(_ywCell * 19.3 + dot(_ywV, vec3(3.1, 2.7, 4.1))) - 0.5) * 2.0), 14.0);
  float _ywSpark = step(0.968, _ywCell) * _ywGlint * _ywDistFade;
  totalEmissiveRadiance += vec3(0.76, 0.84, 0.92) * (_ywSpark * 0.36);
}`,
      );
  };
  material.needsUpdate = true;
}

export function WinterEnvironment({
  enableShadows,
  shadowMapSize,
  tier,
  reducedMotion,
}: WinterEnvironmentProps) {
  const skyUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uHorizonColor: { value: HORIZON_FOG_COLOR },
    }),
    [],
  );
  const skyTimeRef = useRef(0);

  const radialSegments = tier === 'low' ? 64 : 96;
  const ringSegments = tier === 'low' ? 42 : 62;
  const snowTextures = useMemo(() => createSnowGroundTextures(), []);
  const groundGeometry = useMemo(
    () => buildSnowGroundGeometry(radialSegments, ringSegments),
    [radialSegments, ringSegments],
  );
  const groundGlowGeometry = useMemo(() => buildGroundGlowGeometry(), []);
  const groundGlowTexture = useMemo(() => buildGroundGlowTexture(), []);
  const snowDriftGeometry = useMemo(() => {
    const geo = new THREE.SphereGeometry(1, 14, 10);
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i += 1) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const lump = 1.0 + Math.sin(x * 2.8 + z * 2.1) * 0.14 + Math.cos(z * 3.5 - x * 1.9) * 0.1;
      x *= lump;
      z *= lump;
      y = y < 0 ? y * 0.25 : Math.pow(y, 0.85) * 0.86;
      pos.setXYZ(i, x, y, z);
    }
    geo.computeVertexNormals();
    return geo;
  }, []);
  const snowDriftMaterial = useMemo(() => createSnowDriftMaterial(), []);

  const trunkBaseDrifts = useMemo(
    () => [
      { pos: [0.35, getSnowGroundHeight(0.35, 0.28) - 0.02, 0.28] as [number, number, number], scl: [0.58, 0.22, 0.48] as [number, number, number], rot: 0.4 },
      { pos: [-0.42, getSnowGroundHeight(-0.42, 0.22) - 0.02, 0.22] as [number, number, number], scl: [0.64, 0.25, 0.5] as [number, number, number], rot: 1.9 },
      { pos: [0.05, getSnowGroundHeight(0.05, -0.45) - 0.02, -0.45] as [number, number, number], scl: [0.72, 0.28, 0.56] as [number, number, number], rot: 3.1 },
      { pos: [-0.72, getSnowGroundHeight(-0.72, -0.32) - 0.02, -0.32] as [number, number, number], scl: [0.52, 0.19, 0.42] as [number, number, number], rot: 0.8 },
      { pos: [0.78, getSnowGroundHeight(0.78, -0.18) - 0.02, -0.18] as [number, number, number], scl: [0.54, 0.2, 0.44] as [number, number, number], rot: 2.4 },
      { pos: [-0.58, getSnowGroundHeight(-0.58, 0.92) - 0.03, 0.92] as [number, number, number], scl: [0.48, 0.15, 0.36] as [number, number, number], rot: 1.2 },
      { pos: [0.68, getSnowGroundHeight(0.68, 0.88) - 0.03, 0.88] as [number, number, number], scl: [0.44, 0.14, 0.34] as [number, number, number], rot: 4.1 },
    ],
    [],
  );

  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        uniforms: skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    [skyUniforms],
  );

  const snowGroundMaterial = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#dce8f6',
      map: snowTextures.map,
      normalMap: snowTextures.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: snowTextures.roughnessMap,
      roughness: 0.82,
      metalness: 0.01,
      envMapIntensity: 0.36,
    });
    applySnowYardShader(mat);
    return mat;
  }, [snowTextures]);

  const groundGlowMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: groundGlowTexture,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [groundGlowTexture],
  );

  useFrame((_state, delta) => {
    skyTimeRef.current += Math.min(delta, 0.05);
    skyUniforms.uTime.value = skyTimeRef.current;
  });

  useEffect(() => {
    return () => {
      skyMaterial.dispose();
      groundGeometry.dispose();
      groundGlowGeometry.dispose();
      groundGlowTexture.dispose();
      snowGroundMaterial.dispose();
      groundGlowMaterial.dispose();
      snowTextures.dispose();
      snowDriftGeometry.dispose();
      snowDriftMaterial.dispose();
    };
  }, [
    skyMaterial,
    groundGeometry,
    groundGlowGeometry,
    groundGlowTexture,
    snowGroundMaterial,
    groundGlowMaterial,
    snowTextures,
    snowDriftGeometry,
    snowDriftMaterial,
  ]);

  return (
    <group name="winter-environment">
      {/* Linear fog matches sky horizon color bit-for-bit; 145m polar edge dissolves past fogFar=112 */}
      <fog attach="fog" args={[HORIZON_FOG_COLOR, 32, 112]} />

      {/* Midnight Sky Dome with crisp procedural twinkling stars */}
      <mesh material={skyMaterial} renderOrder={-10}>
        <sphereGeometry args={[195, 36, 24]} />
      </mesh>

      {/* Cool moonlight back-rim directional light with expanded PCF shadow mapping */}
      <directionalLight
        position={[-8.5, 11.5, -9.5]}
        color="#8ec2ff"
        intensity={2.3}
        castShadow={enableShadows}
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-bias={-0.00035}
        shadow-normalBias={0.025}
        shadow-radius={2.5}
        shadow-camera-left={-8.5}
        shadow-camera-right={8.5}
        shadow-camera-top={9.5}
        shadow-camera-bottom={-4.5}
        shadow-camera-near={2}
        shadow-camera-far={34}
      />

      {/* Warm golden front-side key light revealing individual boughs & snow ripples crisply */}
      <directionalLight position={[7.5, 6.2, 9.0]} color="#ffd8a6" intensity={1.75} />

      {/* Ambient sky-to-snow hemisphere fill */}
      <hemisphereLight args={['#5078b0', '#132238', 0.48]} />

      {/* Procedural Lightformer reflections only — crisp winter-night HDRI feel without external fetch */}
      <Environment resolution={tier === 'low' ? 128 : 256} frames={1}>
        <Lightformer
          form="rect"
          intensity={3.6}
          color="#ffd594"
          position={[7, 5, 6]}
          scale={[6.5, 3.2, 1]}
          target={[0, 3, 0]}
        />
        <Lightformer
          form="circle"
          intensity={4.2}
          color="#ffe6b5"
          position={[4, 2.5, 8]}
          scale={[1.8, 1.8, 1]}
          target={[0, 3, 0]}
        />
        <Lightformer
          form="ring"
          intensity={3.0}
          color="#c2dcff"
          position={[-3, 10, -4]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[9, 9, 1]}
        />
        <Lightformer
          form="rect"
          intensity={3.8}
          color="#94c3ff"
          position={[-7, 4.5, -8]}
          scale={[8, 5, 1]}
          target={[0, 3, 0]}
        />
        <Lightformer
          form="rect"
          intensity={1.6}
          color="#ffe4c0"
          position={[-6, 3, 7]}
          scale={[4.2, 2.6, 1]}
          target={[0, 2.5, 0]}
        />
        <Lightformer
          form="circle"
          intensity={1.4}
          color="#3e5f8a"
          position={[0, -4, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[18, 18, 1]}
        />
      </Environment>

      {/* Rolling textured snow courtyard ground plane */}
      <mesh
        geometry={groundGeometry}
        material={snowGroundMaterial}
        receiveShadow={enableShadows}
      />

      {/* Warm amber light pool cast on snow beneath tree base */}
      <mesh geometry={groundGlowGeometry} material={groundGlowMaterial} />

      {/* Sculpted sparkling snow drifts banked naturally around trunk base */}
      {trunkBaseDrifts.map((d, i) => (
        <mesh
          key={i}
          geometry={snowDriftGeometry}
          material={snowDriftMaterial}
          position={d.pos}
          scale={d.scl}
          rotation={[0, d.rot, 0]}
          receiveShadow={enableShadows}
        />
      ))}

      {/* Upgraded snowy courtyard details: gifts, wrought-iron lanterns, stepping stones, split-rail fence & alpine spruce forest */}
      <SnowYardDetails
        enableShadows={enableShadows}
        tier={tier}
        reducedMotion={reducedMotion}
        snowDriftGeometry={snowDriftGeometry}
        snowDriftMaterial={snowDriftMaterial}
      />
    </group>
  );
}
