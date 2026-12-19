import * as THREE from 'three';

export interface NormalSnowShaderOptions {
  cacheKey: string;
  /** Normal.y threshold where snow starts settling (0 = flat up, 1 = vertical tip) */
  threshold: number;
  /** Softness of the snow edge transition */
  softness: number;
  /** Maximum blend coverage (0..1) */
  coverage: number;
  /** Adds extra snow higher up the tree (y ~ 0.6..6.6) */
  heightBias: number;
  /** Crystalline glint intensity (0..0.4) */
  sparkleStrength: number;
  /** Keep deep shadowed inner core free of snow by checking r/outerR >= minRadialFrac */
  minRadialFrac?: number;
  /** Whether the geometry is rendered with DoubleSide (flips backface normal cleanly) */
  doubleSided?: boolean;
  /** Subtle fake blue subsurface tint for snow shadows */
  sssStrength?: number;
}

const SNOW_GLSL_NOISE = /* glsl */ `
  float snowHash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float snowValueNoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    float n000 = snowHash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = snowHash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = snowHash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = snowHash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = snowHash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = snowHash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = snowHash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = snowHash31(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
  }

  float snowFbm3(vec3 p) {
    float v = 0.0;
    v += snowValueNoise3(p) * 0.62;
    v += snowValueNoise3(p * 2.13 + 7.1) * 0.38;
    return v;
  }
`;

export function applyNormalSnowShader(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  opts: NormalSnowShaderOptions,
): void {
  const {
    cacheKey,
    threshold,
    softness,
    coverage,
    heightBias,
    sparkleStrength,
    minRadialFrac = 0.0,
    doubleSided = false,
    sssStrength = 0.14,
  } = opts;

  material.customProgramCacheKey = () => cacheKey;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnowThreshold = { value: threshold };
    shader.uniforms.uSnowSoftness = { value: softness };
    shader.uniforms.uSnowCoverage = { value: coverage };
    shader.uniforms.uSnowHeightBias = { value: heightBias };
    shader.uniforms.uSnowSparkle = { value: sparkleStrength };
    shader.uniforms.uSnowMinRadial = { value: minRadialFrac };
    shader.uniforms.uSnowSSS = { value: sssStrength };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSnowWorldPos;
varying vec3 vSnowWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 _snowWp = vec4( transformed, 1.0 );
vec3 _snowWn = objectNormal;
#ifdef USE_INSTANCING
  _snowWp = instanceMatrix * _snowWp;
  _snowWn = mat3( instanceMatrix ) * _snowWn;
#endif
_snowWp = modelMatrix * _snowWp;
_snowWn = mat3( modelMatrix ) * _snowWn;
vSnowWorldPos = _snowWp.xyz;
vSnowWorldNormal = normalize( _snowWn );`,
      );

    const faceSignExpr = doubleSided ? '(gl_FrontFacing ? 1.0 : -1.0)' : '1.0';

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSnowWorldPos;
varying vec3 vSnowWorldNormal;
uniform float uSnowThreshold;
uniform float uSnowSoftness;
uniform float uSnowCoverage;
uniform float uSnowHeightBias;
uniform float uSnowSparkle;
uniform float uSnowMinRadial;
uniform float uSnowSSS;
${SNOW_GLSL_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 _snNorm = normalize(vSnowWorldNormal) * ${faceSignExpr};
float _snUp = _snNorm.y;
float _snNoise = snowFbm3(vSnowWorldPos * 2.85 + vec3(1.4, 0.7, 2.3));
float _snFine = snowValueNoise3(vSnowWorldPos * 9.5);
float _snHNorm = clamp((vSnowWorldPos.y - 0.5) / 5.8, 0.0, 1.0);
float _snTreeR = max(0.24, 2.25 * pow(max(0.05, 1.0 - _snHNorm * 0.92), 0.9));
float _snRadial = length(vSnowWorldPos.xz) / _snTreeR;
float _snRadMask = uSnowMinRadial > 0.001
  ? smoothstep(uSnowMinRadial, uSnowMinRadial + 0.34, _snRadial)
  : 1.0;
float _snScore = _snUp + (_snNoise - 0.50) * 0.58 + (_snFine - 0.5) * 0.16 + _snHNorm * uSnowHeightBias;
float _snMask = smoothstep(uSnowThreshold, uSnowThreshold + max(0.05, uSnowSoftness), _snScore);
_snMask *= _snRadMask * uSnowCoverage;
vec3 _snCol = mix(vec3(0.79, 0.86, 0.95), vec3(0.86, 0.91, 0.97), _snFine * 0.65 + clamp(_snUp, 0.0, 1.0) * 0.35);
diffuseColor.rgb = mix(diffuseColor.rgb, _snCol, _snMask);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.86, _snMask);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 _snViewDir = normalize(cameraPosition - vSnowWorldPos);
float _snSide = 1.0 - clamp(abs(dot(_snNorm, _snViewDir)), 0.0, 1.0);
// Fake cool-blue subsurface scattering in shaded/glancing snow
totalEmissiveRadiance += vec3(0.045, 0.105, 0.21) * uSnowSSS * _snMask * (0.45 + 0.55 * _snSide);
// Subtle crisp crystalline sparkle flecks under fairy/moonlight
float _snCell = snowHash31(floor(vSnowWorldPos * 38.0));
float _snTwinkle = pow(max(0.0, 1.0 - abs(fract(_snCell * 17.3 + dot(_snViewDir, vec3(3.1, 2.7, 4.3))) - 0.5) * 2.0), 10.0);
float _snSpark = step(0.955, _snCell) * _snTwinkle * _snMask;
totalEmissiveRadiance += vec3(0.92, 0.95, 1.0) * (_snSpark * uSnowSparkle);`,
      );
  };
  material.needsUpdate = true;
}

/**
 * Shared sculptural snow drift material for branch pillows and trunk-base snow banks.
 * Features cool-blue subsurface shadow tint and delicate crystalline micro-sparkles
 * while staying below the Bloom luminance threshold (0.92).
 */
export function createSnowDriftMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#dce8f6',
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.65,
  });

  mat.customProgramCacheKey = () => 'alpine-snow-drift-v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vDriftWorldPos;
varying vec3 vDriftWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 _drWp = vec4( transformed, 1.0 );
vec3 _drWn = objectNormal;
#ifdef USE_INSTANCING
  _drWp = instanceMatrix * _drWp;
  _drWn = mat3( instanceMatrix ) * _drWn;
#endif
_drWp = modelMatrix * _drWp;
_drWn = mat3( modelMatrix ) * _drWn;
vDriftWorldPos = _drWp.xyz;
vDriftWorldNormal = normalize( _drWn );`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vDriftWorldPos;
varying vec3 vDriftWorldNormal;
${SNOW_GLSL_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 _drN = normalize(vDriftWorldNormal);
float _drNoise = snowFbm3(vDriftWorldPos * 3.4);
float _drShadowBlue = smoothstep(0.45, -0.35, _drN.y);
vec3 _drTop = vec3(0.84, 0.90, 0.96);
vec3 _drShade = vec3(0.56, 0.68, 0.84);
diffuseColor.rgb = mix(_drTop, _drShade, _drShadowBlue * 0.58) * (0.94 + _drNoise * 0.08);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 _drN2 = normalize(vDriftWorldNormal);
vec3 _drV = normalize(cameraPosition - vDriftWorldPos);
// Fake cool-blue subsurface bounce on lower/shaded flanks
float _drSub = smoothstep(0.35, -0.45, _drN2.y);
totalEmissiveRadiance += vec3(0.06, 0.13, 0.25) * (0.14 + 0.24 * _drSub);
// Crisp crystalline snow micro-sparkles
float _drCell = snowHash31(floor(vDriftWorldPos * 42.0));
float _drGlint = pow(max(0.0, 1.0 - abs(fract(_drCell * 13.7 + dot(_drV, vec3(2.9, 3.7, 2.3))) - 0.5) * 2.0), 12.0);
totalEmissiveRadiance += vec3(0.95, 0.97, 1.0) * (step(0.96, _drCell) * _drGlint * 0.34);`,
      );
  };
  mat.needsUpdate = true;

  return mat;
}
