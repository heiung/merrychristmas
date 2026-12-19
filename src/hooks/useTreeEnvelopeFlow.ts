import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BranchAnchor,
  EnvelopePlacement,
  FlyingEnvelopeState,
  TreeEnvelopeItem,
} from '../types/scene';
import { placeEnvelopesInSlots } from '../three/letters/envelopeSlots';
import {
  INITIAL_ENVELOPE_FLOW_STATE,
  clearCameraFocusOnInteract,
  closeEnvelopeOpen,
  finishEnvelopeFlight,
  focusAnchorForSlot,
  resetEnvelopeFlow,
  startEnvelopeFlight,
  startEnvelopeOpen,
  type EnvelopeFlowState,
} from '../three/letters/envelopeFlowState';
import { soundEngine } from '../lib/soundEngine';

export interface UseTreeEnvelopeFlowOptions {
  envelopes: readonly TreeEnvelopeItem[];
  isSceneReady: boolean;
  reducedMotion: boolean;
  onOpenComplete?: (envelope: TreeEnvelopeItem) => void;
  onFlyComplete?: (envelope: TreeEnvelopeItem) => void;
}

export interface TreeEnvelopeFlowController {
  anchors: BranchAnchor[];
  placements: EnvelopePlacement[];
  hoveredEnvelope: TreeEnvelopeItem | null;
  focusedEnvelopeId: string | null;
  openingEnvelopeId: string | null;
  focusAnchor: BranchAnchor | null;
  flyingEnvelope: FlyingEnvelopeState | null;
  flyingSlot: number | null;
  isAnimating: boolean;
  openEnvelope: (envelope: TreeEnvelopeItem) => boolean;
  flyEnvelope: (envelope: TreeEnvelopeItem) => boolean;
  focusSlot: (slot: number) => boolean;
  clearFocus: () => void;
  closeEnvelope: () => void;
  reset: () => void;
  handleAnchorsReady: (nextAnchors: BranchAnchor[]) => void;
  handleHoverChange: (envelope: TreeEnvelopeItem | null) => void;
  handleFocusEnvelopeChange: (envelope: TreeEnvelopeItem | null) => void;
  handleOpenComplete: (envelopeId: string) => void;
  handleFlyingLanded: (envelope: TreeEnvelopeItem) => void;
  handleUserInteract: (isModalOpen: boolean) => void;
}

const PAPER_SLIDE_DELAY_MS = 360;
const PAPER_SLIDE_REDUCED_DELAY_MS = 90;

/**
 * Reusable controller coordinating 3D tree envelope effects:
 * - flying a newly created envelope onto its assigned slot (`0..13`),
 * - gliding camera + opening an envelope (with reduced-motion fast path),
 * - hovering / keyboard-focusing envelopes, and resetting cleanly.
 */
export function useTreeEnvelopeFlow({
  envelopes,
  isSceneReady,
  reducedMotion,
  onOpenComplete,
  onFlyComplete,
}: UseTreeEnvelopeFlowOptions): TreeEnvelopeFlowController {
  const [anchors, setAnchors] = useState<BranchAnchor[]>([]);
  const [flowState, setFlowState] = useState<EnvelopeFlowState>(INITIAL_ENVELOPE_FLOW_STATE);

  const anchorsRef = useRef<BranchAnchor[]>(anchors);
  anchorsRef.current = anchors;
  const stateRef = useRef<EnvelopeFlowState>(flowState);
  stateRef.current = flowState;
  const envelopesRef = useRef<readonly TreeEnvelopeItem[]>(envelopes);
  envelopesRef.current = envelopes;
  const isSceneReadyRef = useRef(isSceneReady);
  isSceneReadyRef.current = isSceneReady;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const onOpenCompleteRef = useRef(onOpenComplete);
  onOpenCompleteRef.current = onOpenComplete;
  const onFlyCompleteRef = useRef(onFlyComplete);
  onFlyCompleteRef.current = onFlyComplete;

  const paperTimerRef = useRef<number | null>(null);

  const clearPaperTimer = useCallback(() => {
    if (paperTimerRef.current !== null) {
      window.clearTimeout(paperTimerRef.current);
      paperTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPaperTimer();
    };
  }, [clearPaperTimer]);

  const commitState = useCallback((next: EnvelopeFlowState) => {
    stateRef.current = next;
    setFlowState(next);
  }, []);

  const placements = useMemo(
    () => placeEnvelopesInSlots(envelopes, anchors),
    [envelopes, anchors],
  );

  const handleAnchorsReady = useCallback((nextAnchors: BranchAnchor[]) => {
    anchorsRef.current = nextAnchors;
    setAnchors(nextAnchors);
  }, []);

  const handleHoverChange = useCallback((envelope: TreeEnvelopeItem | null) => {
    setFlowState((prev) => {
      if (prev.hoveredEnvelope?.id === envelope?.id) {
        return prev;
      }
      const next = { ...prev, hoveredEnvelope: envelope };
      stateRef.current = next;
      return next;
    });
  }, []);

  const handleFocusEnvelopeChange = useCallback((envelope: TreeEnvelopeItem | null) => {
    const nextId = envelope?.id ?? null;
    setFlowState((prev) => {
      if (prev.focusedEnvelopeId === nextId) {
        return prev;
      }
      const next = { ...prev, focusedEnvelopeId: nextId };
      stateRef.current = next;
      return next;
    });
  }, []);

  const openEnvelope = useCallback(
    (envelope: TreeEnvelopeItem): boolean => {
      if (!isSceneReadyRef.current) {
        if (stateRef.current.openingEnvelopeId !== null || stateRef.current.flyingEnvelope !== null) {
          return false;
        }
        soundEngine.playBellChime();
        onOpenCompleteRef.current?.(envelope);
        return false;
      }

      const result = startEnvelopeOpen(stateRef.current, envelope, anchorsRef.current);
      if (result.status === 'busy') {
        return false;
      }
      if (result.status === 'no-anchor') {
        soundEngine.playBellChime();
        onOpenCompleteRef.current?.(envelope);
        return false;
      }

      soundEngine.playBellChime();
      commitState(result.state);
      clearPaperTimer();
      const delay = reducedMotionRef.current ? PAPER_SLIDE_REDUCED_DELAY_MS : PAPER_SLIDE_DELAY_MS;
      paperTimerRef.current = window.setTimeout(() => {
        paperTimerRef.current = null;
        soundEngine.playPaperSlide();
      }, delay);
      return true;
    },
    [clearPaperTimer, commitState],
  );

  const flyEnvelope = useCallback(
    (envelope: TreeEnvelopeItem): boolean => {
      soundEngine.playSendChime();
      if (!isSceneReadyRef.current) {
        onFlyCompleteRef.current?.(envelope);
        return false;
      }

      const result = startEnvelopeFlight(
        stateRef.current,
        envelope,
        anchorsRef.current,
        performance.now(),
      );
      if (!result.started) {
        onFlyCompleteRef.current?.(envelope);
        return false;
      }

      clearPaperTimer();
      commitState(result.state);
      return true;
    },
    [clearPaperTimer, commitState],
  );

  const focusSlot = useCallback(
    (slot: number): boolean => {
      const result = focusAnchorForSlot(stateRef.current, slot, anchorsRef.current);
      if (!result.focused) {
        return false;
      }
      commitState(result.state);
      return true;
    },
    [commitState],
  );

  const clearFocus = useCallback(() => {
    if (stateRef.current.focusAnchor === null) return;
    commitState({ ...stateRef.current, focusAnchor: null });
  }, [commitState]);

  const closeEnvelope = useCallback(() => {
    clearPaperTimer();
    const next = closeEnvelopeOpen(stateRef.current);
    commitState(next);
  }, [clearPaperTimer, commitState]);

  const reset = useCallback(() => {
    clearPaperTimer();
    commitState(resetEnvelopeFlow(stateRef.current));
  }, [clearPaperTimer, commitState]);

  const handleOpenComplete = useCallback((envelopeId: string) => {
    const active = stateRef.current.openingEnvelope;
    const target =
      active && active.id === envelopeId
        ? active
        : envelopesRef.current.find((item) => item.id === envelopeId);
    if (target) {
      onOpenCompleteRef.current?.(target);
    }
  }, []);

  const handleFlyingLanded = useCallback(
    (envelope: TreeEnvelopeItem) => {
      commitState(finishEnvelopeFlight(stateRef.current));
      onFlyCompleteRef.current?.(envelope);
    },
    [commitState],
  );

  const handleUserInteract = useCallback(
    (isModalOpen: boolean) => {
      const next = clearCameraFocusOnInteract(stateRef.current, isModalOpen);
      if (next !== stateRef.current) {
        commitState(next);
      }
    },
    [commitState],
  );

  const flyingSlot = flowState.flyingEnvelope?.envelope.slot ?? null;
  const isAnimating =
    flowState.openingEnvelopeId !== null || flowState.flyingEnvelope !== null;

  return {
    anchors,
    placements,
    hoveredEnvelope: flowState.hoveredEnvelope,
    focusedEnvelopeId: flowState.focusedEnvelopeId,
    openingEnvelopeId: flowState.openingEnvelopeId,
    focusAnchor: flowState.focusAnchor,
    flyingEnvelope: flowState.flyingEnvelope,
    flyingSlot,
    isAnimating,
    openEnvelope,
    flyEnvelope,
    focusSlot,
    clearFocus,
    closeEnvelope,
    reset,
    handleAnchorsReady,
    handleHoverChange,
    handleFocusEnvelopeChange,
    handleOpenComplete,
    handleFlyingLanded,
    handleUserInteract,
  };
}
