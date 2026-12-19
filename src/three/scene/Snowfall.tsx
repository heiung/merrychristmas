import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

interface SnowfallProps {
  count: number;
  reducedMotion: boolean;
}

const SNOW_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute vec4 aRandom; // x: phase, y: speedFactor, z: size, w: layer (0=far, 1=mid, 2=near bokeh)
  varying float vLayer;
  varying float vAlpha;

  void main() {
    float phase = aRandom.x;
    float speed = aRandom.y;
    float baseSize = aRandom.z;
    vLayer = aRandom.w;

    float minY = 0.0;
    float spanY = vLayer < 0.5 ? 14.0 : (vLayer < 1.5 ? 12.0 : 9.0);
    vec3 p = position;

    // Seamless vertical wrap driven solely by uTime
    float yLocal = mod(p.y - uTime * speed, spanY);
    if (yLocal < 0.0) yLocal += spanY;
    p.y = minY + yLocal;

    // Gentle breeze sway & drift
    float swayAmp = vLayer < 0.5 ? 0.45 : (vLayer < 1.5 ? 0.72 : 1.05);
    float swayFreq = 0.35 + speed * 0.25;
    p.x += sin(uTime * swayFreq + phase) * swayAmp + cos(uTime * 0.14 + phase * 1.3) * 0.25;
    p.z += cos(uTime * swayFreq * 0.85 + phase * 1.7) * swayAmp;

    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    float dist = max(1.0, -mvPosition.z);

    float perspectiveSize = baseSize * uPixelRatio * (135.0 / dist);
    gl_PointSize = clamp(perspectiveSize, 1.2, vLayer > 1.5 ? 20.0 : 9.0);

    // Fade softly near top spawn & ground landing
    float topFade = 1.0 - smoothstep(spanY - 1.6, spanY, yLocal);
    float bottomFade = smoothstep(0.0, 0.85, yLocal);
    float baseAlpha = vLayer < 0.5 ? 0.36 : (vLayer < 1.5 ? 0.62 : 0.28);
    vAlpha = baseAlpha * topFade * bottomFade;

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
  varying float vLayer;
  varying float vAlpha;

  void main() {
    vec2 centered = gl_PointCoord - 0.5;
    float d = length(centered);
    if (d > 0.5) discard;

    // Far/mid crisp crystalline flakes vs near soft dreamy bokeh discs
    float edge = vLayer > 1.5
      ? smoothstep(0.5, 0.08, d) * 0.85
      : smoothstep(0.5, 0.04, d);
    float core = vLayer > 1.5 ? 1.0 : (0.72 + 0.28 * smoothstep(0.24, 0.0, d));

    vec3 color = mix(vec3(0.84, 0.91, 1.0), vec3(0.96, 0.98, 1.0), core);
    gl_FragColor = vec4(color, edge * core * vAlpha);
  }
`;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function Snowfall({ count, reducedMotion }: SnowfallProps) {
  const { gl } = useThree();
  const timeRef = useRef(12.5);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 12.5 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
    }),
    [gl],
  );

  const geometry = useMemo(() => {
    const rand = seededRand(902101225);
    const positions = new Float32Array(count * 3);
    const randoms = new Float32Array(count * 4);

    for (let i = 0; i < count; i += 1) {
      const rPick = rand();
      const layer = rPick < 0.45 ? 0 : rPick < 0.86 ? 1 : 2;
      const angle = rand() * Math.PI * 2;

      let radius: number;
      let y: number;
      let speed: number;
      let size: number;

      if (layer === 0) {
        // Far slow fine winter dust
        radius = 8.0 + rand() * 14.5;
        y = rand() * 14.0;
        speed = 0.24 + rand() * 0.22;
        size = 0.08 + rand() * 0.08;
      } else if (layer === 1) {
        // Mid drifting snow flakes around the tree
        radius = 0.8 + Math.sqrt(rand()) * 9.5;
        y = rand() * 12.0;
        speed = 0.44 + rand() * 0.36;
        size = 0.14 + rand() * 0.11;
      } else {
        // Near delicate flakes pushed to outer sides so center tree stays razor-sharp
        radius = 4.6 + rand() * 5.8;
        y = rand() * 9.5;
        speed = 0.65 + rand() * 0.42;
        size = 0.22 + rand() * 0.18;
      }

      let px = Math.sin(angle) * radius;
      let pz = Math.cos(angle) * radius;
      if (layer === 2 && Math.abs(px) < 1.85) {
        px = (px < 0 ? -1 : 1) * (1.85 + rand() * 2.2);
      }

      positions[i * 3] = px;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = pz;

      randoms[i * 4] = rand() * Math.PI * 2;
      randoms[i * 4 + 1] = speed;
      randoms[i * 4 + 2] = size;
      randoms[i * 4 + 3] = layer;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 4));
    return geo;
  }, [count]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SNOW_VERTEX_SHADER,
        fragmentShader: SNOW_FRAGMENT_SHADER,
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [uniforms],
  );

  useFrame((_state, delta) => {
    uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
    if (reducedMotion) {
      uniforms.uTime.value = 12.5;
      return;
    }
    timeRef.current += Math.min(delta, 0.05);
    uniforms.uTime.value = timeRef.current;
  });

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  return <points name="snowfall" geometry={geometry} material={material} frustumCulled={false} />;
}
