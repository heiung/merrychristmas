import type { TemplateId } from '../../shared/letterValidation';

const assetUrl = (relativePath: string): string =>
  `${import.meta.env.BASE_URL}${relativePath.replace(/^\/+/, '')}`;

export interface LetterTemplate {
  id: TemplateId;
  name: string;
  subtitle: string;
  /** 3D envelope exterior base color */
  envelopeColor: string;
  /** 3D envelope flap inner / trim color */
  envelopeAccent: string;
  /** Card stationery surface color (high contrast with inkColor >= 7:1) */
  paperBg: string;
  /** Secondary tint for gradient/paper grain vignette */
  paperBgAlt: string;
  /** True for dark-surface luxury cards (velvet-red, forest-green) with luminous ink */
  isDarkCard?: boolean;
  /** Primary prose ink color (WCAG AAA >= 7:1 against paperBg) */
  inkColor: string;
  /** Subtle muted ink for dates / captions (WCAG AA >= 4.5:1) */
  inkMuted: string;
  /** Decorative greeting / flourish accent color */
  accentColor: string;
  /** Wax seal & stamp color */
  waxColor: string;
  /** Ribbon hanging & wrapping color */
  ribbonColor: string;
  /** Outer border line color */
  borderColor: string;
  /** Metallic foil highlight (if applicable) */
  foilColor?: string;
  /** Velvet sheen flag for MeshPhysicalMaterial in 3D */
  isVelvet?: boolean;
  /** 3D wrapping cord / ribbon style */
  tieStyle: 'twine' | 'gold-ribbon' | 'silver-ribbon' | 'pinecone-sprig' | 'leather-twine';
  /** 3D centerpiece mounted on flap apex */
  sealStyle: 'tree-wax' | 'snowflake-wax' | 'snowflake-charm' | 'pinecone';
  /** CSS font-family stack for letter body */
  bodyFont: string;
  /** Optional italic style for body */
  bodyItalic?: boolean;
  /** Body font size tweak for visual balance */
  bodyFontClass: string;
  /** CSS pattern identifier for stationery card fallback */
  pattern: 'kraft' | 'ivory-gold' | 'snowfall' | 'velvet-red' | 'forest-green' | 'parchment';
  /** Full-resolution blank stationery card artwork (3:4 portrait) */
  cardImage: string;
  /** Full-resolution bare folded envelope texture (768x524) */
  envelopeImage: string;
  /** Vertical ratio [0..1] from top edge where the photographic V-flap apex sits */
  flapTipRatio: number;
  /** Vertical ratio [0..1] from top edge where the photographic V-flap side shoulder begins */
  flapShoulderRatio: number;
  /** Short Vietnamese motif label */
  sealMonogram: string;
  /** Swatch gradient for template picker */
  swatchGradient: string;
}

export const LETTER_TEMPLATES: Record<TemplateId, LetterTemplate> = {
  kraft: {
    id: 'kraft',
    name: 'Kraft Vintage',
    subtitle: 'Ấm áp, mộc mạc',
    envelopeColor: '#BA8D59',
    envelopeAccent: '#8F6235',
    paperBg: '#D8B486',
    paperBgAlt: '#BE925E',
    inkColor: '#2B180B',
    inkMuted: '#4A2D18',
    accentColor: '#9E221D',
    waxColor: '#9A1A22',
    ribbonColor: '#C5A06D',
    borderColor: 'rgba(78, 49, 27, 0.42)',
    tieStyle: 'twine',
    sealStyle: 'tree-wax',
    bodyFont: "'Patrick Hand', 'Be Vietnam Pro', cursive",
    bodyFontClass: 'text-[1.15rem] leading-[1.75]',
    pattern: 'kraft',
    cardImage: assetUrl('assets/letters/card-kraft.jpg'),
    envelopeImage: assetUrl('assets/letters/env-kraft.jpg'),
    flapTipRatio: 0.630,
    flapShoulderRatio: 0.086,
    sealMonogram: '♣',
    swatchGradient: 'linear-gradient(135deg, #c99d6a 0%, #9b7040 100%)',
  },
  'ivory-gold': {
    id: 'ivory-gold',
    name: 'Trắng Viền Vàng',
    subtitle: 'Thanh lịch, sang trọng',
    envelopeColor: '#F3EBDC',
    envelopeAccent: '#D4AF5A',
    paperBg: '#F6EFE0',
    paperBgAlt: '#E7DAC0',
    inkColor: '#2E2012',
    inkMuted: '#574027',
    accentColor: '#B57F27',
    waxColor: '#C99636',
    ribbonColor: '#DEC07C',
    borderColor: '#C89B4B',
    foilColor: '#E5C474',
    tieStyle: 'gold-ribbon',
    sealStyle: 'snowflake-wax',
    bodyFont: "'Cormorant Garamond', Georgia, serif",
    bodyItalic: true,
    bodyFontClass: 'text-[1.28rem] leading-[1.72] font-medium',
    pattern: 'ivory-gold',
    cardImage: assetUrl('assets/letters/card-ivory-gold.jpg'),
    envelopeImage: assetUrl('assets/letters/env-ivory-gold.jpg'),
    flapTipRatio: 0.630,
    flapShoulderRatio: 0.071,
    sealMonogram: '❄',
    swatchGradient: 'linear-gradient(135deg, #faf5e9 0%, #e4d2ad 100%)',
  },
  snowfall: {
    id: 'snowfall',
    name: 'Họa Tiết Tuyết',
    subtitle: 'Tinh khôi, lãng mạn',
    envelopeColor: '#234F82',
    envelopeAccent: '#D8E8F8',
    paperBg: '#EAF3FC',
    paperBgAlt: '#C4D9EF',
    inkColor: '#132B4C',
    inkMuted: '#2E517A',
    accentColor: '#1E4E86',
    waxColor: '#DCEBFA',
    ribbonColor: '#CBDDF0',
    borderColor: 'rgba(54, 102, 158, 0.42)',
    foilColor: '#E4F0FC',
    tieStyle: 'silver-ribbon',
    sealStyle: 'snowflake-charm',
    bodyFont: "'Dancing Script', 'Be Vietnam Pro', cursive",
    bodyFontClass: 'text-[1.32rem] leading-[1.7]',
    pattern: 'snowfall',
    cardImage: assetUrl('assets/letters/card-snowfall.jpg'),
    envelopeImage: assetUrl('assets/letters/env-snowfall.jpg'),
    flapTipRatio: 0.656,
    flapShoulderRatio: 0.067,
    sealMonogram: '❄',
    swatchGradient: 'linear-gradient(135deg, #2d629c 0%, #193b66 100%)',
  },
  'velvet-red': {
    id: 'velvet-red',
    name: 'Nhung Đỏ',
    subtitle: 'Cao cấp, trang trọng',
    envelopeColor: '#7A0D1C',
    envelopeAccent: '#D4A94E',
    paperBg: '#660916',
    paperBgAlt: '#44040D',
    isDarkCard: true,
    inkColor: '#FFF7E8',
    inkMuted: '#EDD6A8',
    accentColor: '#F5D27E',
    waxColor: '#CFA03E',
    ribbonColor: '#DFBA63',
    borderColor: 'rgba(232, 192, 108, 0.65)',
    foilColor: '#F0CF80',
    isVelvet: true,
    tieStyle: 'gold-ribbon',
    sealStyle: 'tree-wax',
    bodyFont: "'Charm', 'Cormorant Garamond', cursive",
    bodyFontClass: 'text-[1.22rem] leading-[1.78]',
    pattern: 'velvet-red',
    cardImage: assetUrl('assets/letters/card-velvet-red.jpg'),
    envelopeImage: assetUrl('assets/letters/env-velvet-red.jpg'),
    flapTipRatio: 0.658,
    flapShoulderRatio: 0.135,
    sealMonogram: '♣',
    swatchGradient: 'linear-gradient(135deg, #911226 0%, #4e0611 100%)',
  },
  'forest-green': {
    id: 'forest-green',
    name: 'Xanh Rừng',
    subtitle: 'Tinh tế, thiên nhiên',
    envelopeColor: '#153C2A',
    envelopeAccent: '#C99E52',
    paperBg: '#103122',
    paperBgAlt: '#091D14',
    isDarkCard: true,
    inkColor: '#F7F4EC',
    inkMuted: '#D6DFD4',
    accentColor: '#F2CE7A',
    waxColor: '#8B5A2B',
    ribbonColor: '#B79566',
    borderColor: 'rgba(218, 179, 98, 0.55)',
    foilColor: '#E3BF72',
    isVelvet: true,
    tieStyle: 'pinecone-sprig',
    sealStyle: 'pinecone',
    bodyFont: "'Lora', Georgia, serif",
    bodyItalic: true,
    bodyFontClass: 'text-[1.08rem] leading-[1.82]',
    pattern: 'forest-green',
    cardImage: assetUrl('assets/letters/card-forest-green.jpg'),
    envelopeImage: assetUrl('assets/letters/env-forest-green.jpg'),
    flapTipRatio: 0.658,
    flapShoulderRatio: 0.135,
    sealMonogram: '♣',
    swatchGradient: 'linear-gradient(135deg, #1d5139 0%, #0b2419 100%)',
  },
  parchment: {
    id: 'parchment',
    name: 'Giấy Giả Da Cổ',
    subtitle: 'Cổ điển, hoài niệm',
    envelopeColor: '#C19252',
    envelopeAccent: '#683D18',
    paperBg: '#DEC08A',
    paperBgAlt: '#A8783C',
    inkColor: '#261408',
    inkMuted: '#4C2E14',
    accentColor: '#5C220D',
    waxColor: '#7D161A',
    ribbonColor: '#684527',
    borderColor: 'rgba(92, 54, 24, 0.55)',
    tieStyle: 'leather-twine',
    sealStyle: 'tree-wax',
    bodyFont: "'Charm', 'Cormorant Garamond', cursive",
    bodyFontClass: 'text-[1.2rem] leading-[1.8]',
    pattern: 'parchment',
    cardImage: assetUrl('assets/letters/card-parchment.png'),
    envelopeImage: assetUrl('assets/letters/env-parchment.jpg'),
    flapTipRatio: 0.544,
    flapShoulderRatio: 0.105,
    sealMonogram: '♣',
    swatchGradient: 'linear-gradient(135deg, #d7b27a 0%, #865726 100%)',
  },
};

export const TEMPLATE_LIST: LetterTemplate[] = Object.values(LETTER_TEMPLATES);
