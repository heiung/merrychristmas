import type { QualityConfig, QualityTier } from '../types/scene';

const QUALITY_BUDGETS: Record<QualityTier, QualityConfig> = {
  high: {
    tier: 'high',
    dpr: [1, 2],
    needleCount: 96000,
    snowCapCount: 1350,
    snowFlakes: 1800,
    baubleCount: 84,
    fairyBulbs: 300,
    shadowMapSize: 2048,
    enableShadows: true,
    enableDOF: false,
    enableGrain: false,
    multisampling: 4,
  },
  medium: {
    tier: 'medium',
    dpr: [1, 2],
    needleCount: 64000,
    snowCapCount: 920,
    snowFlakes: 1000,
    baubleCount: 64,
    fairyBulbs: 220,
    shadowMapSize: 1024,
    enableShadows: true,
    enableDOF: false,
    enableGrain: false,
    multisampling: 4,
  },
  low: {
    tier: 'low',
    dpr: [1, 1.5],
    needleCount: 38000,
    snowCapCount: 580,
    snowFlakes: 450,
    baubleCount: 48,
    fairyBulbs: 150,
    shadowMapSize: 512,
    enableShadows: false,
    enableDOF: false,
    enableGrain: false,
    multisampling: 2,
  },
};

function createProbeContext(): WebGLRenderingContext | WebGL2RenderingContext | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  try {
    const canvas = document.createElement('canvas');
    const attrs: WebGLContextAttributes = {
      antialias: false,
      depth: false,
      stencil: false,
      failIfMajorPerformanceCaveat: false,
      powerPreference: 'default',
    };

    const gl2 = canvas.getContext('webgl2', attrs);
    if (gl2) return gl2;

    const gl = canvas.getContext('webgl', attrs);
    if (gl) return gl;

    const expGl = canvas.getContext('experimental-webgl', attrs) as WebGLRenderingContext | null;
    return expGl;
  } catch {
    return null;
  }
}

function releaseProbeContext(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
  try {
    const loseExt = gl.getExtension('WEBGL_lose_context');
    if (loseExt) {
      loseExt.loseContext();
    }
  } catch {
    // Ignore errors when releasing temporary probe context.
  }
}

function getRendererString(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      const unmasked = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.length > 0) {
        return unmasked;
      }
    }
    const basic = gl.getParameter(gl.RENDERER);
    return typeof basic === 'string' ? basic : '';
  } catch {
    return '';
  }
}

export function probeWebGLAndQuality(): { supported: boolean; quality: QualityConfig } {
  const gl = createProbeContext();
  if (!gl) {
    return { supported: false, quality: { ...QUALITY_BUDGETS.low } };
  }

  const renderer = getRendererString(gl);
  releaseProbeContext(gl);

  const softwareRegex = /swiftshader|llvmpipe|software|microsoft basic/i;
  if (softwareRegex.test(renderer)) {
    return { supported: true, quality: { ...QUALITY_BUDGETS.low } };
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isMobileUA = /android|iphone|ipad|ipod|mobile|opera mini|iemobile/i.test(ua);
  const hasCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const isSmallViewport = typeof window !== 'undefined' && window.innerWidth <= 500;

  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency
    ? navigator.hardwareConcurrency
    : 4;
  const deviceMemory =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;

  if (isMobileUA && isSmallViewport) {
    return { supported: true, quality: { ...QUALITY_BUDGETS.low } };
  }

  if (isMobileUA || hasCoarsePointer) {
    if ((deviceMemory !== undefined && deviceMemory <= 3) || cores <= 4) {
      return { supported: true, quality: { ...QUALITY_BUDGETS.low } };
    }
    return { supported: true, quality: { ...QUALITY_BUDGETS.medium } };
  }

  const lowIntegratedRegex = /intel\(r\)\s*(hd|uhd)\s*graphics\s*(3000|4000|4400|4600|500|510|515|520|530|600|610|615|620)\b/i;
  if (
    (deviceMemory !== undefined && deviceMemory <= 4) ||
    cores <= 4 ||
    lowIntegratedRegex.test(renderer)
  ) {
    return { supported: true, quality: { ...QUALITY_BUDGETS.medium } };
  }

  return { supported: true, quality: { ...QUALITY_BUDGETS.high } };
}

export function detectWebGLSupport(): boolean {
  const gl = createProbeContext();
  if (!gl) {
    return false;
  }
  releaseProbeContext(gl);
  return true;
}

export function detectQualityTier(): QualityConfig {
  return probeWebGLAndQuality().quality;
}
