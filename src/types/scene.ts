import type { LetterRecord } from '../../shared/letterValidation';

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

export interface FlyingLetterState {
  letter: LetterRecord;
  targetAnchor: BranchAnchor;
  startedAt: number;
}

export interface ActiveLetterPlacement {
  letter: LetterRecord;
  anchor: BranchAnchor;
  isHighlighted: boolean;
}
