import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import {
  Bloom,
  EffectComposer,
  ToneMapping,
  Vignette,
} from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import type { QualityConfig } from '../../types/scene';

interface PostProcessingRigProps {
  quality: QualityConfig;
}

export function PostProcessingRig({ quality }: PostProcessingRigProps) {
  const { gl } = useThree();

  // Disable renderer tone mapping while ToneMapping post-pass runs to prevent double tone-mapping
  useEffect(() => {
    const previousToneMapping = gl.toneMapping;
    const previousExposure = gl.toneMappingExposure;
    gl.toneMapping = THREE.NoToneMapping;
    gl.toneMappingExposure = 1.12;
    return () => {
      gl.toneMapping = previousToneMapping || THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = previousExposure || 1.0;
    };
  }, [gl]);

  // Tack-sharp pipeline: ZERO DepthOfField, ZERO film grain, tier-scaled MSAA, lean Bloom on HDR lights/star only
  const msaa = quality.multisampling;

  return (
    <EffectComposer
      multisampling={msaa}
      frameBufferType={THREE.HalfFloatType}
    >
      <Bloom
        mipmapBlur
        levels={5}
        luminanceThreshold={0.92}
        luminanceSmoothing={0.18}
        intensity={0.34}
      />
      <Vignette eskil={false} offset={0.32} darkness={0.44} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
