import type {
  BranchAnchor,
  FlyingEnvelopeState,
  TreeEnvelopeItem,
} from '../../types/scene';
import { findAnchorForSlot } from './envelopeSlots';

export interface EnvelopeFlowState {
  openingEnvelopeId: string | null;
  openingEnvelope: TreeEnvelopeItem | null;
  focusAnchor: BranchAnchor | null;
  flyingEnvelope: FlyingEnvelopeState | null;
  hoveredEnvelope: TreeEnvelopeItem | null;
  focusedEnvelopeId: string | null;
}

export const INITIAL_ENVELOPE_FLOW_STATE: EnvelopeFlowState = {
  openingEnvelopeId: null,
  openingEnvelope: null,
  focusAnchor: null,
  flyingEnvelope: null,
  hoveredEnvelope: null,
  focusedEnvelopeId: null,
};

export interface FlightTransitionResult {
  started: boolean;
  state: EnvelopeFlowState;
}

export function startEnvelopeFlight(
  state: EnvelopeFlowState,
  envelope: TreeEnvelopeItem,
  anchors: readonly BranchAnchor[],
  startedAt: number,
): FlightTransitionResult {
  const targetAnchor = findAnchorForSlot(envelope.slot, anchors);
  if (!targetAnchor) {
    return { started: false, state };
  }

  return {
    started: true,
    state: {
      ...state,
      openingEnvelopeId: null,
      openingEnvelope: null,
      focusAnchor: null,
      hoveredEnvelope: null,
      flyingEnvelope: {
        envelope,
        targetAnchor,
        startedAt,
      },
    },
  };
}

export function finishEnvelopeFlight(state: EnvelopeFlowState): EnvelopeFlowState {
  if (!state.flyingEnvelope) {
    return state;
  }
  return {
    ...state,
    flyingEnvelope: null,
  };
}

export type OpenTransitionStatus = 'opening' | 'busy' | 'no-anchor';

export interface OpenTransitionResult {
  status: OpenTransitionStatus;
  state: EnvelopeFlowState;
}

export function startEnvelopeOpen(
  state: EnvelopeFlowState,
  envelope: TreeEnvelopeItem,
  anchors: readonly BranchAnchor[],
): OpenTransitionResult {
  if (state.openingEnvelopeId !== null || state.flyingEnvelope !== null) {
    return { status: 'busy', state };
  }

  const anchor = findAnchorForSlot(envelope.slot, anchors);
  if (!anchor) {
    return { status: 'no-anchor', state };
  }

  return {
    status: 'opening',
    state: {
      ...state,
      openingEnvelopeId: envelope.id,
      openingEnvelope: envelope,
      focusAnchor: anchor,
      hoveredEnvelope: null,
    },
  };
}

export interface FocusSlotTransitionResult {
  focused: boolean;
  state: EnvelopeFlowState;
}

export function focusAnchorForSlot(
  state: EnvelopeFlowState,
  slot: number,
  anchors: readonly BranchAnchor[],
): FocusSlotTransitionResult {
  const anchor = findAnchorForSlot(slot, anchors);
  if (!anchor) {
    return { focused: false, state };
  }

  return {
    focused: true,
    state: {
      ...state,
      focusAnchor: anchor,
    },
  };
}

export function closeEnvelopeOpen(state: EnvelopeFlowState): EnvelopeFlowState {
  if (
    state.openingEnvelopeId === null &&
    state.openingEnvelope === null &&
    state.focusAnchor === null
  ) {
    return state;
  }
  return {
    ...state,
    openingEnvelopeId: null,
    openingEnvelope: null,
    focusAnchor: null,
  };
}

export function clearCameraFocusOnInteract(
  state: EnvelopeFlowState,
  isModalOpen: boolean,
): EnvelopeFlowState {
  if (state.openingEnvelopeId !== null || isModalOpen || state.focusAnchor === null) {
    return state;
  }
  return {
    ...state,
    focusAnchor: null,
  };
}

export function resetEnvelopeFlow(_state?: EnvelopeFlowState): EnvelopeFlowState {
  return INITIAL_ENVELOPE_FLOW_STATE;
}
