import { describe, expect, it } from 'vitest';
import type { BranchAnchor, TreeEnvelopeItem } from '../../src/types/scene';
import {
  INITIAL_ENVELOPE_FLOW_STATE,
  clearCameraFocusOnInteract,
  closeEnvelopeOpen,
  finishEnvelopeFlight,
  focusAnchorForSlot,
  resetEnvelopeFlow,
  startEnvelopeFlight,
  startEnvelopeOpen,
} from '../../src/three/letters/envelopeFlowState';

function makeAnchors(count = 14): BranchAnchor[] {
  return Array.from({ length: count }, (_, id) => ({
    id,
    position: [id, 2 + id, -id] as [number, number, number],
    outwardDir: [0, 0, 1] as [number, number, number],
    tierIndex: id,
  }));
}

function makeEnvelope(overrides: Partial<TreeEnvelopeItem> & { id: string; slot: number }): TreeEnvelopeItem {
  return {
    senderName: 'Bảo Khang',
    recipientName: 'Minh Anh',
    template: 'velvet-red',
    ...overrides,
  };
}

describe('envelopeFlowState', () => {
  it('flies a newly created envelope directly to its target slot anchor and clears conflicting focus/hover', () => {
    const anchors = makeAnchors(14);
    const existing = makeEnvelope({ id: 'old', slot: 1 });
    const incoming = makeEnvelope({ id: 'new-wish', slot: 5, senderName: null });

    const preState = {
      ...INITIAL_ENVELOPE_FLOW_STATE,
      hoveredEnvelope: existing,
      focusAnchor: anchors[1],
    };

    const result = startEnvelopeFlight(preState, incoming, anchors, 1234);

    expect(result.started).toBe(true);
    expect(result.state.flyingEnvelope).toEqual({
      envelope: incoming,
      targetAnchor: anchors[5],
      startedAt: 1234,
    });
    expect(result.state.focusAnchor).toBeNull();
    expect(result.state.hoveredEnvelope).toBeNull();
    expect(result.state.openingEnvelopeId).toBeNull();

    const afterLand = finishEnvelopeFlight(result.state);
    expect(afterLand.flyingEnvelope).toBeNull();
  });

  it('refuses to start flight when target slot has no matching anchor', () => {
    const anchors = makeAnchors(4);
    const outOfRange = makeEnvelope({ id: 'overflow', slot: 9 });

    const result = startEnvelopeFlight(INITIAL_ENVELOPE_FLOW_STATE, outOfRange, anchors, 500);

    expect(result.started).toBe(false);
    expect(result.state).toEqual(INITIAL_ENVELOPE_FLOW_STATE);
  });

  it('opens an envelope by focusing its slot anchor and setting openingEnvelopeId', () => {
    const anchors = makeAnchors(14);
    const envelope = makeEnvelope({ id: 'wish-3', slot: 3 });

    const opened = startEnvelopeOpen(
      { ...INITIAL_ENVELOPE_FLOW_STATE, hoveredEnvelope: envelope },
      envelope,
      anchors,
    );

    expect(opened.status).toBe('opening');
    expect(opened.state.openingEnvelopeId).toBe('wish-3');
    expect(opened.state.openingEnvelope).toEqual(envelope);
    expect(opened.state.focusAnchor).toBe(anchors[3]);
    expect(opened.state.hoveredEnvelope).toBeNull();
  });

  it('blocks opening another envelope while an open or flight animation is already in progress', () => {
    const anchors = makeAnchors(14);
    const first = makeEnvelope({ id: 'wish-1', slot: 1 });
    const second = makeEnvelope({ id: 'wish-2', slot: 2 });

    const opening = startEnvelopeOpen(INITIAL_ENVELOPE_FLOW_STATE, first, anchors);
    const blockedWhileOpening = startEnvelopeOpen(opening.state, second, anchors);
    expect(blockedWhileOpening.status).toBe('busy');
    expect(blockedWhileOpening.state.openingEnvelopeId).toBe('wish-1');

    const flying = startEnvelopeFlight(INITIAL_ENVELOPE_FLOW_STATE, first, anchors, 100);
    const blockedWhileFlying = startEnvelopeOpen(flying.state, second, anchors);
    expect(blockedWhileFlying.status).toBe('busy');
    expect(blockedWhileFlying.state.openingEnvelopeId).toBeNull();
  });

  it('reports no-anchor when opening an envelope whose slot is not mounted', () => {
    const anchors = makeAnchors(2);
    const unmounted = makeEnvelope({ id: 'wish-9', slot: 9 });

    const result = startEnvelopeOpen(INITIAL_ENVELOPE_FLOW_STATE, unmounted, anchors);
    expect(result.status).toBe('no-anchor');
    expect(result.state.openingEnvelopeId).toBeNull();
  });

  it('supports focusing a slot anchor and clearing focus on user interaction only when idle', () => {
    const anchors = makeAnchors(14);
    const focused = focusAnchorForSlot(INITIAL_ENVELOPE_FLOW_STATE, 6, anchors);
    expect(focused.focused).toBe(true);
    expect(focused.state.focusAnchor).toBe(anchors[6]);

    // While modal is open, user interact does not clear focus
    const whileModal = clearCameraFocusOnInteract(focused.state, true);
    expect(whileModal.focusAnchor).toBe(anchors[6]);

    // When idle (no open, no modal), user interact clears focus
    const whenIdle = clearCameraFocusOnInteract(focused.state, false);
    expect(whenIdle.focusAnchor).toBeNull();

    // While opening an envelope, user interact does not clear focus
    const envelope = makeEnvelope({ id: 'wish-6', slot: 6 });
    const opening = startEnvelopeOpen(INITIAL_ENVELOPE_FLOW_STATE, envelope, anchors);
    const whileOpening = clearCameraFocusOnInteract(opening.state, false);
    expect(whileOpening.focusAnchor).toBe(anchors[6]);
  });

  it('closes open state and resets full flow cleanly', () => {
    const anchors = makeAnchors(14);
    const envelope = makeEnvelope({ id: 'wish-0', slot: 0 });
    const opening = startEnvelopeOpen(INITIAL_ENVELOPE_FLOW_STATE, envelope, anchors);

    const closed = closeEnvelopeOpen(opening.state);
    expect(closed.openingEnvelopeId).toBeNull();
    expect(closed.openingEnvelope).toBeNull();
    expect(closed.focusAnchor).toBeNull();

    const dirty = {
      ...opening.state,
      focusedEnvelopeId: 'wish-0',
      hoveredEnvelope: envelope,
    };
    expect(resetEnvelopeFlow(dirty)).toEqual(INITIAL_ENVELOPE_FLOW_STATE);
  });
});
