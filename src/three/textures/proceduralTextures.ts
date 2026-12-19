import * as THREE from 'three';

export interface BarkTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface SnowGroundTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface CandyCaneTextureSet {
  map: THREE.CanvasTexture;
  dispose: () => void;
}

export interface NeedleTextureSet {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function wrapInt(value: number, period: number): number {
  return ((value % period) + period) % period;
}

function periodicNoise(
  u: number,
  v: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const x = u * periodX;
  const y = v * periodY;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);

  const ix0 = wrapInt(x0, periodX);
  const ix1 = wrapInt(x0 + 1, periodX);
  const iy0 = wrapInt(y0, periodY);
  const iy1 = wrapInt(y0 + 1, periodY);

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function periodicFbm(
  u: number,
  v: number,
  basePeriodX: number,
  basePeriodY: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePeriodX;
  let py = basePeriodY;

  for (let i = 0; i < octaves; i += 1) {
    sum += periodicNoise(u, v, px, py, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    px *= 2;
    py *= 2;
  }

  return sum / norm;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function configureTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildSobelNormalCanvas(
  heightField: Float32Array,
  width: number,
  height: number,
  strength: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(width, height);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = wrapInt(x, width);
    const wy = wrapInt(y, height);
    return heightField[wy * width + wx];
  };

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dZ = 1.0;

      const invLen = 1.0 / Math.hypot(dX, dY, dZ);
      const idx = (y * width + x) * 4;
      data[idx] = clampByte((-dX * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = clampByte((-dY * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = clampByte((dZ * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function createBarkTextures(): BarkTextureSet {
  const size = 256;
  const heightField = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');

  if (albedoCtx && roughCtx) {
    const albedoImg = albedoCtx.createImageData(size, size);
    const roughImg = roughCtx.createImageData(size, size);
    const aData = albedoImg.data;
    const rData = roughImg.data;

    for (let y = 0; y < size; y += 1) {
      const v = y / size;
      for (let x = 0; x < size; x += 1) {
        const u = x / size;

        // Vertical spruce bark furrows distorted by low-frequency wander
        const warp = (periodicFbm(u, v, 4, 4, 3, 17) - 0.5) * 0.09;
        const furrowWave = Math.sin((u + warp) * Math.PI * 2 * 14);
        const ridgeProfile = Math.pow(Math.max(0, furrowWave * 0.5 + 0.5), 0.72);

        // Overlapping scaly bark plates characteristic of Norway/Nordmann spruce
        const plateNoise = periodicFbm(u, v, 10, 22, 4, 43);
        const fineGrain = periodicFbm(u, v, 28, 48, 3, 97);
        const plateStep = Math.floor(plateNoise * 5.0) / 5.0;

        // Occasional horizontal lenticels
        const lenticel = Math.max(0, periodicNoise(u, v, 12, 64, 151) - 0.78) / 0.22;

        // Frost / pale lichen fleck in high sheltered pockets
        const frostMask = Math.max(0, periodicFbm(u, v, 8, 8, 3, 211) - 0.69) / 0.31;

        const h = Math.max(
          0,
          Math.min(1, ridgeProfile * 0.58 + plateStep * 0.28 + fineGrain * 0.22 - lenticel * 0.14),
        );
        heightField[y * size + x] = h;

        // Warm dark reddish-brown spruce bark palette
        const deepR = 34;
        const deepG = 23;
        const deepB = 18;
        const midR = 76;
        const midG = 51;
        const midB = 36;
        const hiR = 108;
        const hiG = 74;
        const hiB = 50;

        let r = deepR + (midR - deepR) * Math.min(1, h * 1.15);
        let g = deepG + (midG - deepG) * Math.min(1, h * 1.15);
        let b = deepB + (midB - deepB) * Math.min(1, h * 1.15);

        const highlight = Math.max(0, h - 0.62) / 0.38;
        r += (hiR - midR) * highlight * (0.7 + plateNoise * 0.5);
        g += (hiG - midG) * highlight * (0.7 + plateNoise * 0.5);
        b += (hiB - midB) * highlight * (0.7 + plateNoise * 0.5);

        // Subtle cool frost dusting on outer ridges
        const frostAmount = frostMask * ridgeProfile * 0.34;
        r = r + (192 - r) * frostAmount;
        g = g + (206 - g) * frostAmount;
        b = b + (222 - b) * frostAmount;

        const idx = (y * size + x) * 4;
        aData[idx] = clampByte(r);
        aData[idx + 1] = clampByte(g);
        aData[idx + 2] = clampByte(b);
        aData[idx + 3] = 255;

        // Crevices very rough (0.95), worn scaly plates slightly smoother (0.76)
        const rough = 0.96 - h * 0.19 - frostAmount * 0.08;
        const rByte = clampByte(rough * 255);
        rData[idx] = rByte;
        rData[idx + 1] = rByte;
        rData[idx + 2] = rByte;
        rData[idx + 3] = 255;
      }
    }

    albedoCtx.putImageData(albedoImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
  }

  const normalCanvas = buildSobelNormalCanvas(heightField, size, size, 3.3);

  const map = configureTexture(albedoCanvas, THREE.SRGBColorSpace, 2, 6);
  const normalMap = configureTexture(normalCanvas, THREE.NoColorSpace, 2, 6);
  const roughnessMap = configureTexture(roughCanvas, THREE.NoColorSpace, 2, 6);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createSnowGroundTextures(): SnowGroundTextureSet {
  const size = 512;
  const heightField = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');

  if (albedoCtx && roughCtx) {
    const albedoImg = albedoCtx.createImageData(size, size);
    const roughImg = roughCtx.createImageData(size, size);
    const aData = albedoImg.data;
    const rData = roughImg.data;

    for (let y = 0; y < size; y += 1) {
      const v = y / size;
      for (let x = 0; x < size; x += 1) {
        const u = x / size;

        // Crisp wind-carved sastrugi ripples, soft pillows & fine powder grain
        const macroDrift = periodicFbm(u, v, 3, 2, 4, 307);
        const rippleWarp = (periodicFbm(u, v, 5, 5, 2, 349) - 0.5) * 0.16;
        const windRipple =
          Math.sin((v + rippleWarp + macroDrift * 0.2) * Math.PI * 2 * 6) * 0.5 + 0.5;
        const sharpRipple = Math.pow(windRipple, 1.35);
        const pillow = periodicFbm(u, v, 8, 8, 4, 401);
        const fineGrain = periodicFbm(u, v, 24, 24, 2, 439);
        const powder = periodicNoise(u, v, 64, 64, 463);

        const h =
          macroDrift * 0.38 +
          sharpRipple * 0.26 +
          pillow * 0.22 +
          fineGrain * 0.09 +
          powder * 0.05;
        heightField[y * size + x] = h;

        // Shade smoothly between cool twilight-blue troughs and crisp bright moonlit crests
        const crestT = Math.max(0, Math.min(1, (h - 0.2) / 0.62));
        const r = 176 + (238 - 176) * crestT + (powder - 0.5) * 10;
        const g = 198 + (245 - 198) * crestT + (powder - 0.5) * 10;
        const b = 224 + (252 - 224) * crestT + (powder - 0.5) * 8;

        const idx = (y * size + x) * 4;
        aData[idx] = clampByte(r);
        aData[idx + 1] = clampByte(g);
        aData[idx + 2] = clampByte(b);
        aData[idx + 3] = 255;

        // Crystalline micro-sparkle pits scattered naturally across dry winter snow
        const sparkleSeedA = hash2D(x, y, 709);
        const sparkleSeedB = hash2D(x + 17, y + 53, 821);
        const isSparkle = sparkleSeedA > 0.991 && sparkleSeedB > 0.42;

        let rough = 0.72 + (1.0 - sharpRipple) * 0.14 + (powder - 0.5) * 0.12;
        if (isSparkle) {
          rough = 0.14 + (1.0 - sparkleSeedB) * 0.1;
        }
        rough = Math.max(0.14, Math.min(0.9, rough));

        const rByte = clampByte(rough * 255);
        rData[idx] = rByte;
        rData[idx + 1] = rByte;
        rData[idx + 2] = rByte;
        rData[idx + 3] = 255;
      }
    }

    albedoCtx.putImageData(albedoImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
  }

  const normalCanvas = buildSobelNormalCanvas(heightField, size, size, 2.75);

  const map = configureTexture(albedoCanvas, THREE.SRGBColorSpace, 14, 14);
  const normalMap = configureTexture(normalCanvas, THREE.NoColorSpace, 14, 14);
  const roughnessMap = configureTexture(roughCanvas, THREE.NoColorSpace, 14, 14);
  map.anisotropy = 8;
  normalMap.anisotropy = 8;
  roughnessMap.anisotropy = 8;

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createCandyCaneTexture(): CandyCaneTextureSet {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const v = y / size;
      for (let x = 0; x < size; x += 1) {
        const u = x / size;

        // Seamless diagonal stripes along UV wrap (integer multiples guarantee exact tile wrap)
        const stripeCoord = ((u * 2.0 + v * 2.0) % 1 + 1) % 1;

        // Hand-pulled peppermint sugar micro-streak
        const sugarSheen = Math.sin((u * 32 - v * 32) * Math.PI * 2) * 3;

        // Cream ivory base
        let r = 246 + sugarSheen;
        let g = 239 + sugarSheen;
        let b = 228 + sugarSheen;

        // Bold classic peppermint crimson main band [0.06, 0.34]
        const inMainBand = stripeCoord >= 0.06 && stripeCoord <= 0.34;
        // Crisp thin pinstripe accent [0.43, 0.485]
        const inThinStripe = stripeCoord >= 0.43 && stripeCoord <= 0.485;
        // Second subtle pinstripe [0.76, 0.79]
        const inMicroStripe = stripeCoord >= 0.76 && stripeCoord <= 0.79;

        if (inMainBand) {
          // Slightly deeper ruby edge inside wide band for glass candy depth
          const bandT = (stripeCoord - 0.06) / 0.28;
          const edgeDark = 1.0 - Math.pow(Math.abs(bandT - 0.5) * 2.0, 4.0) * 0.16;
          r = 186 * edgeDark + sugarSheen * 0.7;
          g = 22 * edgeDark + sugarSheen * 0.3;
          b = 40 * edgeDark + sugarSheen * 0.3;
        } else if (inThinStripe) {
          r = 212 + sugarSheen * 0.5;
          g = 36 + sugarSheen * 0.2;
          b = 56 + sugarSheen * 0.2;
        } else if (inMicroStripe) {
          r = 166;
          g = 112;
          b = 116;
        }

        const idx = (y * size + x) * 4;
        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
  }

  const map = configureTexture(canvas, THREE.SRGBColorSpace, 3, 1);

  return {
    map,
    dispose: () => {
      map.dispose();
    },
  };
}

export function createNeedleTextures(): NeedleTextureSet {
  const size = 128;
  const heightField = new Float32Array(size * size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');

  if (roughCtx) {
    const roughImg = roughCtx.createImageData(size, size);
    const rData = roughImg.data;

    for (let y = 0; y < size; y += 1) {
      const v = y / size; // 0 = base, 1 = needle tip
      for (let x = 0; x < size; x += 1) {
        const u = x / size;
        // Central pine-needle midrib ridge & subtle waxy longitudinal striation
        const distCenter = Math.abs(u - 0.5) * 2.0;
        const midrib = Math.max(0, 1.0 - distCenter * 1.45);
        const flute = Math.sin(u * Math.PI * 10.0) * 0.08 * (1.0 - distCenter * 0.5);
        heightField[y * size + x] = Math.max(0, Math.min(1, midrib * 0.8 + flute + 0.1));

        // Matte woody base (0.78) transitioning smoothly to waxy cuticle tip (0.36)
        const rough = Math.max(0.28, Math.min(0.88, 0.78 - v * 0.42 + distCenter * 0.06));
        const rByte = clampByte(rough * 255);
        const idx = (y * size + x) * 4;
        rData[idx] = rByte;
        rData[idx + 1] = rByte;
        rData[idx + 2] = rByte;
        rData[idx + 3] = 255;
      }
    }

    roughCtx.putImageData(roughImg, 0, 0);
  }

  const normalCanvas = buildSobelNormalCanvas(heightField, size, size, 2.2);
  const normalMap = configureTexture(normalCanvas, THREE.NoColorSpace, 1, 1);
  const roughnessMap = configureTexture(roughCanvas, THREE.NoColorSpace, 1, 1);
  normalMap.wrapS = THREE.ClampToEdgeWrapping;
  normalMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
