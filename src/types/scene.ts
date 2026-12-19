import type { TemplateId } from '../../shared/letterValidation';

export const TREE_SLOT_COUNT = 14;
export const ANONYMOUS_SENDER_LABEL = 'Một người bí mật';

export type QualityTier = 'high' | 'medium' | 'low';

export interface QualityConfig {
  tier: QualityTier;
  dpr: [number, number];
  needleCount: number;
  snowCapCount: number;
  snowFlakes: number;
  baubleCount: number;
  fairyBulbs: number;
  shadowMapSize: number;
  enableShadows: boolean;
  enableDOF: boolean;
  enableGrain: boolean;
  multisampling: number;
}

export interface BranchAnchor {
  id: number;
  position: [number, number, number];
  outwardDir: [number, number, number];
  tierIndex: number;
}

export interface OrnamentAnchor {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
  colorIndex: number;
  attachPoint?: [number, number, number];
}

export interface FairyBulbAnchor {
  position: [number, number, number];
  phase: number;
  speed: number;
  warmth: number;
  scale: number;
}

export interface BranchStemData {
  position: [number, number, number];
  quaternion: [number, number, number, number];
  length: number;
  radiusStart: number;
  radiusEnd: number;
}

export interface TreeStructureData {
  height: number;
  baseRadius: number;
  needleMatrices: Float32Array;
  needleColors: Float32Array;
  needleCount: number;
  snowCapMatrices: Float32Array;
  snowCapCount: number;
  branchStems: BranchStemData[];
  letterAnchors: BranchAnchor[];
  baubleAnchors: OrnamentAnchor[];
  candyCaneAnchors: OrnamentAnchor[];
  bowAnchors: OrnamentAnchor[];
  pineconeAnchors: OrnamentAnchor[];
  fairyWireCurves: Array<Array<[number, number, number]>>;
  fairyBulbs: FairyBulbAnchor[];
}

/**
 * Display-only representation of an envelope hanging on the 3D tree.
 * Deliberately excludes wish/letter body text so 3D rendering works for
 * sealed wishes and guests who must never receive wish content.
 */
export interface TreeEnvelopeItem {
  id: string;
  slot: number;
  senderName: string | null;
  recipientName: string;
  template: TemplateId;
  unread?: boolean;
}

export interface FlyingEnvelopeState {
  envelope: TreeEnvelopeItem;
  targetAnchor: BranchAnchor;
  startedAt: number;
}

export interface EnvelopePlacement {
  envelope: TreeEnvelopeItem;
  anchor: BranchAnchor;
}
