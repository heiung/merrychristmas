import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  BranchAnchor,
  EnvelopePlacement,
  FlyingEnvelopeState,
  QualityConfig,
  TreeEnvelopeItem,
} from '../types/scene';
import { EnvelopeKeyboardControls } from '../components/EnvelopeKeyboardControls';
import { generateTreeStructure } from './tree/treeGenerator';
import { ProceduralTree } from './tree/ProceduralTree';
import { TreeDecorations } from './tree/TreeDecorations';
import { StarTopper } from './tree/StarTopper';
import { WinterEnvironment } from './scene/WinterEnvironment';
import { Snowfall } from './scene/Snowfall';
import { BokehLights } from './scene/BokehLights';
import { CameraRig } from './scene/CameraRig';
import { PostProcessingRig } from './scene/PostProcessingRig';
import { HangingLettersGroup, placeEnvelopesInSlots } from './letters/HangingLettersGroup';
import { FlyingEnvelope } from './letters/FlyingEnvelope';

export interface ChristmasSceneProps {
  quality: QualityConfig;
  envelopes: TreeEnvelopeItem[];
  hoveredEnvelopeId: string | null;
  focusedEnvelopeId?: string | null;
  openingEnvelopeId: string | null;
  focusAnchor: BranchAnchor | null;
  flyingEnvelope: FlyingEnvelopeState | null;
  autoRotateEnabled: boolean;
  isModalOpen: boolean;
  reducedMotion: boolean;
  onAnchorsReady: (anchors: BranchAnchor[]) => void;
  onHoverChange: (envelope: TreeEnvelopeItem | null) => void;
  onFocusEnvelopeChange?: (envelope: TreeEnvelopeItem | null) => void;
  onSelectPlacement: (placement: EnvelopePlacement) => void;
  onOpenComplete: (envelopeId: string) => void;
  onFlyingLanded: (envelope: TreeEnvelopeItem) => void;
  onContextLost: () => void;
  onUserInteract?: () => void;
}

export default function ChristmasScene({
  quality,
  envelopes,
  hoveredEnvelopeId,
  focusedEnvelopeId,
  openingEnvelopeId,
  focusAnchor,
  flyingEnvelope,
  autoRotateEnabled,
  isModalOpen,
  reducedMotion,
  onAnchorsReady,
  onHoverChange,
  onFocusEnvelopeChange,
  onSelectPlacement,
  onOpenComplete,
  onFlyingLanded,
  onContextLost,
  onUserInteract,
}: ChristmasSceneProps) {
  const [isTabHidden, setIsTabHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  );
  const [internalFocusedId, setInternalFocusedId] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const onContextLostRef = useRef(onContextLost);
  onContextLostRef.current = onContextLost;

  const treeData = useMemo(() => generateTreeStructure(quality), [quality]);

  useEffect(() => {
    onAnchorsReady(treeData.letterAnchors);
  }, [treeData.letterAnchors, onAnchorsReady]);

  const placements = useMemo(
    () => placeEnvelopesInSlots(envelopes, treeData.letterAnchors),
    [envelopes, treeData.letterAnchors],
  );

  // Exclude the currently flying envelope from hanging prematurely until it lands
  const visiblePlacements = useMemo(() => {
    if (!flyingEnvelope) return placements;
    return placements.filter((p) => p.envelope.id !== flyingEnvelope.envelope.id);
  }, [placements, flyingEnvelope]);

  useEffect(() => {
    if (!internalFocusedId) return;
    if (!visiblePlacements.some((p) => p.envelope.id === internalFocusedId)) {
      setInternalFocusedId(null);
    }
  }, [internalFocusedId, visiblePlacements]);

  const handleKeyboardFocusChange = useCallback(
    (envelope: TreeEnvelopeItem | null) => {
      if (envelope) {
        setInternalFocusedId(envelope.id);
      } else {
        setInternalFocusedId(null);
      }
      onFocusEnvelopeChange?.(envelope);
    },
    [onFocusEnvelopeChange],
  );

  const effectiveFocusedId = focusedEnvelopeId ?? internalFocusedId;

  // Pause rendering when browser tab is hidden to conserve GPU and battery
  useEffect(() => {
    const handleVisibility = () => {
      setIsTabHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
    };
  }, []);

  const handleCreated = useCallback(
    ({ gl }: { gl: THREE.WebGLRenderer }) => {
      gl.outputColorSpace = THREE.SRGBColorSpace;
      gl.shadowMap.enabled = quality.enableShadows;
      gl.shadowMap.type = THREE.PCFShadowMap;
      if (quality.enableShadows) {
        // Tree, trunk, and gifts are static — bake shadow map once instead of every frame
        gl.shadowMap.autoUpdate = false;
        gl.shadowMap.needsUpdate = true;
      }

      const canvas = gl.domElement;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute(
        'aria-label',
        'Cây thông Giáng sinh 3D tương tác với đèn dây ấm, quả châu, tuyết rơi và các phong bì lời chúc treo trên cành. Kéo để xoay, cuộn để thu phóng, hoặc dùng phím Tab để chọn từng phong bì bằng bàn phím.',
      );

      const handleLost = (event: Event) => {
        event.preventDefault();
        onContextLostRef.current();
      };
      canvas.addEventListener('webglcontextlost', handleLost, false);

      cleanupRef.current = () => {
        canvas.removeEventListener('webglcontextlost', handleLost, false);
      };
    },
    [quality.enableShadows],
  );

  const bokehCount = quality.tier === 'high' ? 28 : quality.tier === 'medium' ? 18 : 10;
  // Drop GPU usage to 0% idle while any modal or tab panel covers the scene
  const shouldPauseLoop = isModalOpen && !openingEnvelopeId && !flyingEnvelope;

  return (
    <div className="relative h-full w-full">
      <Canvas
        shadows="percentage"
        dpr={quality.dpr}
        frameloop={isTabHidden ? 'never' : shouldPauseLoop ? 'demand' : 'always'}
        camera={{ fov: 40, near: 0.1, far: 260, position: [0, 3.65, 14.0] }}
        gl={{
          antialias: quality.multisampling === 0,
          powerPreference: 'default',
          alpha: false,
          stencil: false,
          depth: true,
        }}
        onCreated={handleCreated}
        className="h-full w-full touch-none select-none"
        style={{ background: '#050914', display: 'block' }}
      >
        <WinterEnvironment
          enableShadows={quality.enableShadows}
          shadowMapSize={quality.shadowMapSize}
          tier={quality.tier}
          reducedMotion={reducedMotion}
        />

        <ProceduralTree data={treeData} enableShadows={quality.enableShadows} />

        <TreeDecorations
          data={treeData}
          reducedMotion={reducedMotion}
          enableShadows={quality.enableShadows}
          tier={quality.tier}
        />

        <StarTopper height={treeData.height} reducedMotion={reducedMotion} />

        <HangingLettersGroup
          placements={visiblePlacements}
          hoveredEnvelopeId={hoveredEnvelopeId}
          focusedEnvelopeId={effectiveFocusedId}
          openingEnvelopeId={openingEnvelopeId}
          reducedMotion={reducedMotion}
          onHoverChange={onHoverChange}
          onSelect={onSelectPlacement}
          onOpenComplete={onOpenComplete}
        />

        <FlyingEnvelope
          flying={flyingEnvelope}
          reducedMotion={reducedMotion}
          onLanded={onFlyingLanded}
        />

        <Snowfall count={quality.snowFlakes} reducedMotion={reducedMotion} />
        <BokehLights count={bokehCount} reducedMotion={reducedMotion} />

        <CameraRig
          focusAnchor={focusAnchor}
          autoRotateEnabled={autoRotateEnabled}
          isModalOpen={isModalOpen}
          reducedMotion={reducedMotion}
          onUserInteract={onUserInteract}
        />

        <PostProcessingRig quality={quality} />
      </Canvas>

      <EnvelopeKeyboardControls
        placements={visiblePlacements}
        onSelect={onSelectPlacement}
        onFocusChange={handleKeyboardFocusChange}
      />
    </div>
  );
}
