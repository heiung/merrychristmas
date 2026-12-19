import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

interface BokehLightsProps {
  count: number;
  reducedMotion: boolean;
}

const BOKEH_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute vec3 aColor;
  attribute vec3 aMeta; // x: size, y: phase, z: speed
  varying vec3 vColor;
  varying float vBreath;

  void main() {
    vColor = aColor;
    vBreath = 0.55 + 0.45 * sin(uTime * aMeta.z + aMeta.y);

    vec3 p = position;
    p.y += sin(uTime * (aMeta.z * 0.45) + aMeta.y) * 0.14;

    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    float dist = max(1.0, -mvPosition.z);
    gl_PointSize = clamp(aMeta.x * uPixelRatio * (380.0 / dist), 8.0, 96.0);

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const BOKEH_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vBreath;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    // Soft DSLR optical bokeh circle with gentle bright aperture rim
    float disc = smoothstep(0.5, 0.12, d);
    float rim = smoothstep(0.49, 0.38, d) * smoothstep(0.24, 0.39, d) * 0.45;
    float alpha = (disc * 0.32 + rim * 0.35) * vBreath;

    gl_FragColor = vec4(vColor, alpha);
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

export function BokehLights({ count, reducedMotion }: BokehLightsProps) {
  const { gl } = useThree();
  const timeRef = useRef(0);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
    }),
    [gl],
  );

  const geometry = useMemo(() => {
    const rand = seededRand(12252026);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const metas = new Float32Array(count * 3);

    const warmAmber = new THREE.Color('#ffbe66');
    const softGold = new THREE.Color('#ffdca1');
    const icyBlue = new THREE.Color('#95c5ff');
    const tmpColor = new THREE.Color();

    for (let i = 0; i < count; i += 1) {
      // Arrange orbs around distant perimeter (14–23 radius), denser in scenic background arcs
      const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.45;
      const radius = 14.0 + rand() * 9.0;
      const y = 0.8 + Math.pow(rand(), 1.25) * 7.4;

      positions[i * 3] = Math.sin(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.cos(angle) * radius;

      const cRoll = rand();
      if (cRoll < 0.52) {
        tmpColor.copy(warmAmber).lerp(softGold, rand() * 0.65);
      } else if (cRoll < 0.82) {
        tmpColor.copy(icyBlue);
      } else {
        tmpColor.copy(softGold);
      }
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;

      metas[i * 3] = 0.55 + rand() * 0.95; // orb size
      metas[i * 3 + 1] = rand() * Math.PI * 2; // phase
      metas[i * 3 + 2] = 0.42 + rand() * 0.72; // gentle breath speed
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aMeta', new THREE.BufferAttribute(metas, 3));
    return geo;
  }, [count]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BOKEH_VERTEX_SHADER,
        fragmentShader: BOKEH_FRAGMENT_SHADER,
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [uniforms],
  );

  useFrame((_state, delta) => {
    uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
    if (reducedMotion) return;
    timeRef.current += Math.min(delta, 0.05);
    uniforms.uTime.value = timeRef.current;
  });

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  return (
    <points name="distant-bokeh-lights" geometry={geometry} material={material} frustumCulled={false} />
  );
}
