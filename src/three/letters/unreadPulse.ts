export interface UnreadGlowInput {
  unread?: boolean;
  reducedMotion: boolean;
  elapsedSec: number;
  slot?: number;
}

export interface UnreadGlowState {
  active: boolean;
  emissiveIntensity: number;
  haloOpacity: number;
  scaleBoost: number;
}

/**
 * Full breathing cycle duration (in seconds) for unread envelopes.
 * Kept strictly >= 1.0s (2.0s => 0.5 Hz) to remain cozy, never strobing,
 * and well below the 3 Hz WCAG photosensitivity threshold.
 */
export const UNREAD_PULSE_PERIOD_SEC = 2.0;

const TWO_PI = Math.PI * 2;
const UNREAD_SLOT_PHASE_RAD = 0.45;

const UNREAD_STATIC_EMISSIVE_INTENSITY = 0.3;
const UNREAD_STATIC_HALO_OPACITY = 0.42;

const UNREAD_PULSE_MIN_EMISSIVE = 0.06;
const UNREAD_PULSE_MAX_EMISSIVE = 0.44;
const UNREAD_PULSE_MIN_HALO_OPACITY = 0.1;
const UNREAD_PULSE_MAX_HALO_OPACITY = 0.56;
const UNREAD_PULSE_MAX_SCALE_BOOST = 0.032;

export function computeUnreadGlowState(
  input: UnreadGlowInput,
  out?: UnreadGlowState,
): UnreadGlowState {
  const target: UnreadGlowState = out ?? {
    active: false,
    emissiveIntensity: 0,
    haloOpacity: 0,
    scaleBoost: 0,
  };

  if (input.unread !== true) {
    target.active = false;
    target.emissiveIntensity = 0;
    target.haloOpacity = 0;
    target.scaleBoost = 0;
    return target;
  }

  if (input.reducedMotion) {
    target.active = true;
    target.emissiveIntensity = UNREAD_STATIC_EMISSIVE_INTENSITY;
    target.haloOpacity = UNREAD_STATIC_HALO_OPACITY;
    target.scaleBoost = 0;
    return target;
  }

  const safeElapsed = Number.isFinite(input.elapsedSec) ? input.elapsedSec : 0;
  const safeSlot =
    typeof input.slot === 'number' && Number.isFinite(input.slot) ? input.slot : 0;
  const angle = (safeElapsed / UNREAD_PULSE_PERIOD_SEC) * TWO_PI + safeSlot * UNREAD_SLOT_PHASE_RAD;
  const wave01 = 0.5 + 0.5 * Math.sin(angle);

  target.active = true;
  target.emissiveIntensity =
    UNREAD_PULSE_MIN_EMISSIVE +
    wave01 * (UNREAD_PULSE_MAX_EMISSIVE - UNREAD_PULSE_MIN_EMISSIVE);
  target.haloOpacity =
    UNREAD_PULSE_MIN_HALO_OPACITY +
    wave01 * (UNREAD_PULSE_MAX_HALO_OPACITY - UNREAD_PULSE_MIN_HALO_OPACITY);
  target.scaleBoost = wave01 * UNREAD_PULSE_MAX_SCALE_BOOST;
  return target;
}
