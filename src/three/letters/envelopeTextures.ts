import * as THREE from 'three';
import { LETTER_TEMPLATES, type LetterTemplate } from '../../data/templates';
import { waitForPrimaryFonts } from '../../lib/fontLoader';
import type { TemplateId } from '../../../shared/templates';
import { getEnvelopeSenderDisplay } from './envelopeSlots';
import {
  BoundedLruCache,
  ENVELOPE_FRONT_CACHE_MAX_ENTRIES,
  fitEnvelopeFrontLabel,
  getEnvelopeFrontCacheKey,
  getEnvelopeFrontLabelStyle,
  normalizeEnvelopeRecipient,
} from './envelopeFrontLabel';

const ENV_W = 768;
const ENV_H = 524;
const INNER_W = 384;
const INNER_H = 512;
const TAG_W = 288;
const TAG_H = 168;
const CP_SIZE = 512;
const MAX_ANISOTROPY = 8;

interface CachedPlainEntry {
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  template: TemplateId;
}

interface CachedFrontEntry extends CachedPlainEntry {
  recipient: string;
}

interface CachedInnerEntry {
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  template: TemplateId;
  sender: string;
  recipient: string;
}

interface CachedTagEntry {
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  template: TemplateId;
  sender: string;
}

export interface CenterpieceTextures {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
}

interface ImageEntry {
  img: HTMLImageElement;
  loaded: boolean;
  failed: boolean;
  callbacks: Array<(img: HTMLImageElement) => void>;
}

const imageCache = new Map<string, ImageEntry>();
const frontCache = new BoundedLruCache<CachedFrontEntry>(
  ENVELOPE_FRONT_CACHE_MAX_ENTRIES,
  (entry) => {
    entry.texture.dispose();
  },
);
const plainCache = new Map<TemplateId, CachedPlainEntry>();
const backCache = new Map<TemplateId, CachedPlainEntry>();
const interiorCache = new Map<TemplateId, CachedPlainEntry>();
const innerCache = new Map<string, CachedInnerEntry>();
const tagCache = new Map<string, CachedTagEntry>();
const centerpieceCache = new Map<TemplateId, CenterpieceTextures>();
let bumpTexture: THREE.CanvasTexture | null = null;
let fontRefreshBound = false;

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Non-suspending shared HTMLImageElement loader so Three.js CanvasTextures update seamlessly
 * as soon as photorealistic raster artwork finishes loading (never triggers React Suspense).
 */
function loadImageAsset(url: string, onLoad: (img: HTMLImageElement) => void): void {
  if (typeof Image === 'undefined') return;
  const existing = imageCache.get(url);
  if (existing) {
    if (existing.loaded) {
      onLoad(existing.img);
    } else if (!existing.failed) {
      existing.callbacks.push(onLoad);
    }
    return;
  }

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  const entry: ImageEntry = {
    img,
    loaded: false,
    failed: false,
    callbacks: [onLoad],
  };
  imageCache.set(url, entry);

  img.onload = () => {
    entry.loaded = true;
    const cbs = entry.callbacks.splice(0, entry.callbacks.length);
    for (let i = 0; i < cbs.length; i++) {
      cbs[i](img);
    }
  };
  img.onerror = () => {
    entry.failed = true;
    entry.callbacks.length = 0;
  };
  img.src = url;
}

function truncateTextToWidth(
  ctx: CanvasRenderingContext2D,
  raw: string,
  maxWidth: number,
  maxChars: number,
): string {
  const normalized = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  let chars = Array.from(normalized);
  if (chars.length > maxChars) {
    chars = chars.slice(0, maxChars);
  }
  let candidate = chars.join('');
  if (candidate.length < normalized.length) {
    candidate = `${candidate.trimEnd()}…`;
  }
  if (ctx.measureText(candidate).width <= maxWidth) {
    return candidate;
  }
  while (chars.length > 1) {
    chars.pop();
    const attempt = `${chars.join('').trimEnd()}…`;
    if (ctx.measureText(attempt).width <= maxWidth) {
      return attempt;
    }
  }
  return '…';
}

function createConfiguredTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = MAX_ANISOTROPY;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function drawEnvelopeFallback(canvas: HTMLCanvasElement, tpl: LetterTemplate): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, tpl.envelopeColor);
  grad.addColorStop(1, tpl.envelopeAccent);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawPlainFromPhoto(canvas: HTMLCanvasElement, img: HTMLImageElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  // Draw folded envelope texture cleanly edge-to-edge for back face & flap alignment
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
}

function renderEnvelopeFrontCanvas(
  canvas: HTMLCanvasElement,
  template: TemplateId,
  recipient: string,
  bgImg?: HTMLImageElement,
): void {
  const tpl = LETTER_TEMPLATES[template];
  if (bgImg) {
    drawPlainFromPhoto(canvas, bgImg);
  } else {
    drawEnvelopeFallback(canvas, tpl);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Render "Gửi {tên Chủ cây}" cleanly in the lower-left pocket area (clear of wax seal & right tag)
  const labelStyle = getEnvelopeFrontLabelStyle(template);
  const maxWidth = 440;
  const fitted = fitEnvelopeFrontLabel(
    recipient,
    (text, fontSize) => {
      ctx.font = `italic 700 ${fontSize}px "Fraunces", Georgia, serif`;
      return ctx.measureText(text).width;
    },
    maxWidth,
  );

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 700 ${fitted.fontSize}px "Fraunces", Georgia, serif`;
  ctx.fillStyle = labelStyle.fillStyle;
  ctx.shadowColor = labelStyle.shadowColor;
  ctx.shadowBlur = labelStyle.isLightInk ? 5 : 3;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;
  ctx.fillText(fitted.text, 48, ENV_H - 48);
  ctx.restore();
}

function renderInnerLetterCanvas(
  canvas: HTMLCanvasElement,
  template: TemplateId,
  sender: string | null,
  recipient: string,
  bgImg?: HTMLImageElement,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const tpl = LETTER_TEMPLATES[template];

  ctx.clearRect(0, 0, INNER_W, INNER_H);
  if (bgImg) {
    ctx.drawImage(bgImg, 0, 0, INNER_W, INNER_H);
  } else {
    const grad = ctx.createLinearGradient(0, 0, INNER_W, INNER_H);
    grad.addColorStop(0, tpl.paperBg);
    grad.addColorStop(1, tpl.paperBgAlt);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, INNER_W, INNER_H);
  }

  // Live handwritten greeting & delicate prose hint so opening 3D letter matches the 2D card 1-to-1
  const recClean = recipient.normalize('NFC').trim() || 'Bạn thân yêu';
  const senderClean = getEnvelopeSenderDisplay(sender);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  const topY = template === 'forest-green' ? 142 : 132;
  ctx.fillStyle = tpl.accentColor;
  ctx.font = 'italic 600 22px "Fraunces", Georgia, serif';
  const greeting = truncateTextToWidth(ctx, `Gửi ${recClean}!`, INNER_W - 96, 28);
  ctx.fillText(greeting, INNER_W * 0.5, topY);

  // Subtle handwritten ink lines evoking the full message inside
  ctx.strokeStyle = tpl.inkColor;
  ctx.lineCap = 'round';
  const lineWidths = [220, 242, 232, 206, 226, 168];
  const rand = mulberry32(hashString(`${template}::${senderClean}::${recipient}`));
  for (let i = 0; i < lineWidths.length; i++) {
    const y = topY + 34 + i * 24;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.6;
    const lw = lineWidths[i];
    const startX = (INNER_W - lw) * 0.5;
    ctx.beginPath();
    ctx.moveTo(startX, y);
    for (let dx = 12; dx < lw; dx += 12) {
      const wave = Math.sin(dx * 0.2 + i * 1.9) * 2.1 + (rand() - 0.5) * 1.2;
      ctx.quadraticCurveTo(startX + dx - 6, y + wave, startX + dx, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Signature heading & sender name (Fraunces with full Vietnamese diacritics)
  ctx.fillStyle = tpl.accentColor;
  ctx.font = '700 21px "Fraunces", Georgia, serif';
  ctx.fillText('Merry Christmas! ♡', INNER_W * 0.5, 360);

  ctx.textAlign = 'right';
  ctx.fillStyle = tpl.inkColor;
  ctx.font = '600 17px "Fraunces", Georgia, serif';
  ctx.fillText(truncateTextToWidth(ctx, `Từ: ${senderClean}`, 185, 22), INNER_W - 50, 405);
  ctx.restore();
}

function renderNameTagCanvas(
  canvas: HTMLCanvasElement,
  template: TemplateId,
  sender: string | null,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const tpl = LETTER_TEMPLATES[template];
  const senderClean = getEnvelopeSenderDisplay(sender);
  const rand = mulberry32(hashString(`tag::${template}::${senderClean}`));

  ctx.clearRect(0, 0, TAG_W, TAG_H);

  // Warm kraft / cream hanging gift tag stock matching the reference photo ("From: Anna")
  const bg = ctx.createLinearGradient(0, 0, TAG_W, TAG_H);
  if (tpl.id === 'ivory-gold') {
    bg.addColorStop(0, '#FBF5E8');
    bg.addColorStop(1, '#E7D7B8');
  } else if (tpl.id === 'snowfall') {
    bg.addColorStop(0, '#F5EBDC');
    bg.addColorStop(1, '#DFCAA8');
  } else if (tpl.id === 'parchment') {
    bg.addColorStop(0, '#DFBE87');
    bg.addColorStop(1, '#B3844A');
  } else {
    bg.addColorStop(0, '#E3C698');
    bg.addColorStop(1, '#BE9664');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, TAG_W, TAG_H);

  // Soft aged fiber texture
  for (let i = 0; i < 200; i++) {
    ctx.fillStyle = rand() > 0.48 ? 'rgba(72, 44, 18, 0.085)' : 'rgba(255, 245, 224, 0.14)';
    ctx.fillRect(rand() * TAG_W, rand() * TAG_H, 1.5, 1.2);
  }

  // Gentle edge patina
  ctx.strokeStyle = 'rgba(74, 46, 20, 0.34)';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, TAG_W - 16, TAG_H - 16);

  // Punched eyelet circle at top-left matching anchor pivot
  const holeX = 28;
  const holeY = 28;
  ctx.fillStyle = '#8F6B36';
  ctx.beginPath();
  ctx.arc(holeX, holeY, 10.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2A180A';
  ctx.beginPath();
  ctx.arc(holeX, holeY, 5.5, 0, Math.PI * 2);
  ctx.fill();

  // Crisp "Từ:" label + auto-fitted sender name (Nunito + Fraunces, full Vietnamese diacritics)
  const centerX = TAG_W * 0.5 + 10;
  const maxW = TAG_W - 52;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#4B2B13';
  ctx.font = '700 24px "Nunito", system-ui, sans-serif';
  ctx.fillText('Từ:', centerX, 64);

  ctx.fillStyle = '#221105';
  const candidateSizes = [36, 30, 25, 21, 18];
  let chosenSize = candidateSizes[candidateSizes.length - 1];
  for (const size of candidateSizes) {
    ctx.font = `700 ${size}px "Fraunces", Georgia, serif`;
    if (ctx.measureText(senderClean).width <= maxW) {
      chosenSize = size;
      break;
    }
  }
  ctx.font = `700 ${chosenSize}px "Fraunces", Georgia, serif`;
  const senderLabel = truncateTextToWidth(ctx, senderClean, maxW, 24);
  ctx.fillText(senderLabel, centerX, chosenSize <= 25 ? 118 : 122);
}

// ---------------------------------------------------------------------------
// 512x512 Studio Centerpiece Albedo + Heightmap (Bump) Generators
// ---------------------------------------------------------------------------

function traceWaxBlobPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, baseR: number, seed: number): void {
  const segs = 96;
  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const wobble =
      Math.sin(a * 5 + seed) * 10.5 +
      Math.cos(a * 7 - seed * 0.7) * 7.5 +
      Math.sin(a * 11 + seed * 1.4) * 4.2 +
      Math.cos(a * 3 + seed * 0.4) * 6.0;
    const r = baseR + wobble;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawEmbossedPineTree(ctx: CanvasRenderingContext2D, cx: number, cy: number, fillStyle: string | CanvasGradient): void {
  ctx.save();
  ctx.translate(cx, cy + 4);
  ctx.fillStyle = fillStyle;
  // Trunk
  ctx.fillRect(-10, 52, 20, 30);
  // 4 lush tiered pine bough layers
  const tiers = [
    { topY: -86, botY: -36, w: 38 },
    { topY: -50, botY: -2, w: 58 },
    { topY: -18, botY: 30, w: 74 },
    { topY: 14, botY: 56, w: 86 },
  ];
  for (const t of tiers) {
    ctx.beginPath();
    ctx.moveTo(0, t.topY);
    ctx.quadraticCurveTo(t.w * 0.48, (t.topY + t.botY) * 0.52, t.w, t.botY);
    ctx.quadraticCurveTo(t.w * 0.42, t.botY - 8, 0, t.botY + 5);
    ctx.quadraticCurveTo(-t.w * 0.42, t.botY - 8, -t.w, t.botY);
    ctx.quadraticCurveTo(-t.w * 0.48, (t.topY + t.botY) * 0.52, 0, t.topY);
    ctx.closePath();
    ctx.fill();
  }
  // Tiny delicate 5-point Bethlehem star on peak
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 15 : 6.5;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const sx = Math.cos(ang) * r;
    const sy = -94 + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawEmbossedSnowflake(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color: string | CanvasGradient, lineScale = 1): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);

    // Tapered crystalline spoke
    ctx.lineWidth = Math.max(2, radius * 0.088 * lineScale);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -radius);
    ctx.stroke();

    // Outer chevron barbs
    ctx.lineWidth = Math.max(1.5, radius * 0.058 * lineScale);
    const b1 = radius * 0.68;
    const l1 = radius * 0.27;
    ctx.beginPath();
    ctx.moveTo(-l1, -(b1 + l1 * 0.72));
    ctx.lineTo(0, -b1);
    ctx.lineTo(l1, -(b1 + l1 * 0.72));
    ctx.stroke();

    // Mid chevron barbs
    const b2 = radius * 0.44;
    const l2 = radius * 0.22;
    ctx.beginPath();
    ctx.moveTo(-l2, -(b2 + l2 * 0.72));
    ctx.lineTo(0, -b2);
    ctx.lineTo(l2, -(b2 + l2 * 0.72));
    ctx.stroke();

    // Tip diamond facet
    ctx.beginPath();
    ctx.moveTo(0, -radius - radius * 0.08);
    ctx.lineTo(radius * 0.055, -radius + radius * 0.03);
    ctx.lineTo(0, -radius + radius * 0.11);
    ctx.lineTo(-radius * 0.055, -radius + radius * 0.03);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  // Delicate hexagonal filigree ring linking arms
  ctx.lineWidth = Math.max(1.5, radius * 0.045 * lineScale);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    const rx = Math.cos(a) * radius * 0.28;
    const ry = Math.sin(a) * radius * 0.28;
    if (i === 0) ctx.moveTo(rx, ry);
    else ctx.lineTo(rx, ry);
  }
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function buildWaxSealTextures(isGold: boolean, motif: 'tree' | 'snowflake', seed: number): CenterpieceTextures {
  const cMap = document.createElement('canvas');
  cMap.width = CP_SIZE;
  cMap.height = CP_SIZE;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = CP_SIZE;
  cBump.height = CP_SIZE;
  const btx = cBump.getContext('2d')!;

  const cx = CP_SIZE * 0.5;
  const cy = CP_SIZE * 0.5;

  // Background neutral height for bump
  btx.fillStyle = '#000000';
  btx.fillRect(0, 0, CP_SIZE, CP_SIZE);

  // 1. Organic melted outer wax blob
  ctx.save();
  traceWaxBlobPath(ctx, cx, cy, 206, seed);
  const bodyGrad = ctx.createRadialGradient(cx - 58, cy - 64, 18, cx, cy, 232);
  if (isGold) {
    bodyGrad.addColorStop(0, '#FBE294');
    bodyGrad.addColorStop(0.32, '#DFAC48');
    bodyGrad.addColorStop(0.7, '#B07B20');
    bodyGrad.addColorStop(1, '#68440B');
  } else {
    bodyGrad.addColorStop(0, '#D4343B');
    bodyGrad.addColorStop(0.34, '#A1151E');
    bodyGrad.addColorStop(0.74, '#680810');
    bodyGrad.addColorStop(1, '#360307');
  }
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Clip inner shading passes to blob shape
  ctx.clip();

  // Soft outer rim bevel highlight (top-left warm specular, bottom-right shadow)
  const rimGrad = ctx.createLinearGradient(cx - 190, cy - 190, cx + 190, cy + 190);
  rimGrad.addColorStop(0, 'rgba(255, 245, 215, 0.42)');
  rimGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  rimGrad.addColorStop(1, 'rgba(18, 4, 2, 0.55)');
  ctx.lineWidth = 48;
  ctx.strokeStyle = rimGrad;
  traceWaxBlobPath(ctx, cx, cy, 198, seed);
  ctx.stroke();

  // Recessed circular valley stamped by brass die
  const innerGrad = ctx.createRadialGradient(cx + 12, cy + 14, 16, cx, cy, 164);
  if (isGold) {
    innerGrad.addColorStop(0, '#C7922E');
    innerGrad.addColorStop(0.78, '#9A6918');
    innerGrad.addColorStop(0.95, '#6C470A');
    innerGrad.addColorStop(1, '#ECC266');
  } else {
    innerGrad.addColorStop(0, '#8E111A');
    innerGrad.addColorStop(0.78, '#660911');
    innerGrad.addColorStop(0.95, '#420308');
    innerGrad.addColorStop(1, '#BD2832');
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 158, 0, Math.PI * 2);
  ctx.fillStyle = innerGrad;
  ctx.fill();

  // Crisp raised inner rim ring framing the motif
  ctx.lineWidth = 10;
  ctx.strokeStyle = isGold ? 'rgba(255, 234, 158, 0.7)' : 'rgba(235, 92, 92, 0.58)';
  ctx.beginPath();
  ctx.arc(cx, cy, 162, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 3.5;
  ctx.strokeStyle = isGold ? 'rgba(92, 58, 8, 0.7)' : 'rgba(42, 4, 6, 0.75)';
  ctx.beginPath();
  ctx.arc(cx, cy, 148, 0, Math.PI * 2);
  ctx.stroke();

  // Bas-relief embossed shadow + highlight motif matching reference seals
  const shadowColor = isGold ? 'rgba(66, 40, 4, 0.68)' : 'rgba(32, 2, 4, 0.75)';
  const reliefGrad = ctx.createLinearGradient(cx - 75, cy - 85, cx + 80, cy + 85);
  if (isGold) {
    reliefGrad.addColorStop(0, '#FFF1BE');
    reliefGrad.addColorStop(0.52, '#E5B44F');
    reliefGrad.addColorStop(1, '#9E6A1A');
  } else {
    reliefGrad.addColorStop(0, '#F08078');
    reliefGrad.addColorStop(0.42, '#BE242D');
    reliefGrad.addColorStop(1, '#6D0911');
  }

  if (motif === 'tree') {
    drawEmbossedPineTree(ctx, cx + 4, cy + 5, shadowColor);
    drawEmbossedPineTree(ctx, cx, cy, reliefGrad);
  } else {
    drawEmbossedSnowflake(ctx, cx + 4, cy + 5, 114, shadowColor, 0.95);
    drawEmbossedSnowflake(ctx, cx, cy, 114, reliefGrad, 0.95);
  }

  // Glossy melted wax crescent highlight at top-left
  ctx.fillStyle = 'rgba(255, 250, 232, 0.28)';
  ctx.beginPath();
  ctx.ellipse(cx - 98, cy - 118, 48, 16, -0.68, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Bump map matching raised wax rim + recessed valley + tall embossed motif
  btx.save();
  traceWaxBlobPath(btx, cx, cy, 206, seed);
  btx.fillStyle = '#E8E8E8';
  btx.fill();
  btx.fillStyle = '#5C5C5C';
  btx.beginPath();
  btx.arc(cx, cy, 158, 0, Math.PI * 2);
  btx.fill();
  btx.strokeStyle = '#FFFFFF';
  btx.lineWidth = 14;
  btx.beginPath();
  btx.arc(cx, cy, 162, 0, Math.PI * 2);
  btx.stroke();
  if (motif === 'tree') {
    drawEmbossedPineTree(btx, cx, cy, '#F2F2F2');
  } else {
    drawEmbossedSnowflake(btx, cx, cy, 114, '#F2F2F2', 0.95);
  }
  btx.restore();

  return {
    map: createConfiguredTexture(cMap, true),
    bump: createConfiguredTexture(cBump, false),
  };
}

function buildSilverSnowflakeCharmTextures(): CenterpieceTextures {
  const cMap = document.createElement('canvas');
  cMap.width = CP_SIZE;
  cMap.height = CP_SIZE;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = CP_SIZE;
  cBump.height = CP_SIZE;
  const btx = cBump.getContext('2d')!;

  const cx = CP_SIZE * 0.5;
  const cy = CP_SIZE * 0.5;

  btx.fillStyle = '#000000';
  btx.fillRect(0, 0, CP_SIZE, CP_SIZE);

  // Subtle dark contact outline for crisp separation against royal blue snowflake paper
  drawEmbossedSnowflake(ctx, cx, cy + 5, 204, 'rgba(18, 36, 62, 0.45)', 1.15);

  const silverGrad = ctx.createLinearGradient(cx - 190, cy - 200, cx + 190, cy + 200);
  silverGrad.addColorStop(0, '#FFFFFF');
  silverGrad.addColorStop(0.28, '#DCE8F5');
  silverGrad.addColorStop(0.55, '#F9FCFF');
  silverGrad.addColorStop(0.78, '#9FB7D0');
  silverGrad.addColorStop(1, '#E9F2FB');

  drawEmbossedSnowflake(ctx, cx, cy, 204, silverGrad, 1.05);

  // Sparkling crystalline core jewel facet
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#9BB5CE';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  drawEmbossedSnowflake(btx, cx, cy, 204, '#E6E6E6', 1.05);
  btx.fillStyle = '#FFFFFF';
  btx.beginPath();
  btx.arc(cx, cy, 19, 0, Math.PI * 2);
  btx.fill();

  return {
    map: createConfiguredTexture(cMap, true),
    bump: createConfiguredTexture(cBump, false),
  };
}

function buildPineconeClusterTextures(): CenterpieceTextures {
  const cMap = document.createElement('canvas');
  cMap.width = CP_SIZE;
  cMap.height = CP_SIZE;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = CP_SIZE;
  cBump.height = CP_SIZE;
  const btx = cBump.getContext('2d')!;

  const cx = CP_SIZE * 0.5;
  const cy = CP_SIZE * 0.5;
  const rand = mulberry32(20261224);

  btx.fillStyle = '#000000';
  btx.fillRect(0, 0, CP_SIZE, CP_SIZE);

  // 6 natural fanned evergreen spruce boughs radiating outward matching reference panel #5
  const twigs = [
    { ang: -0.22, len: 215 },
    { ang: 0.28, len: 195 },
    { ang: Math.PI + 0.22, len: 215 },
    { ang: Math.PI - 0.28, len: 195 },
    { ang: -0.82, len: 155 },
    { ang: Math.PI + 0.82, len: 155 },
  ];

  // Woody stem lines
  for (const tw of twigs) {
    ctx.strokeStyle = '#3C2312';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(tw.ang) * tw.len * 0.82, cy + Math.sin(tw.ang) * tw.len * 0.82);
    ctx.stroke();
  }

  // ~210 overlapping shaded pine needles radiating along each twig
  const needlePalette = ['#132E1E', '#1E462C', '#2B5E3C', '#38764C', '#4E8F60'];
  for (const tw of twigs) {
    const steps = 36;
    for (let i = 3; i < steps; i++) {
      const t = i / steps;
      const sx = cx + Math.cos(tw.ang) * tw.len * t * 0.85;
      const sy = cy + Math.sin(tw.ang) * tw.len * t * 0.85;
      for (const side of [-1, 1]) {
        const nAng = tw.ang + side * (0.42 + rand() * 0.56);
        const nLen = (1 - t * 0.36) * (36 + rand() * 24);
        const ex = sx + Math.cos(nAng) * nLen;
        const ey = sy + Math.sin(nAng) * nLen;
        const col = needlePalette[Math.floor(rand() * needlePalette.length)];

        ctx.strokeStyle = col;
        ctx.lineWidth = 2.6 + rand() * 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(
          (sx + ex) * 0.5 + (rand() - 0.5) * 6,
          (sy + ey) * 0.5 + (rand() - 0.5) * 6,
          ex,
          ey,
        );
        ctx.stroke();

        btx.strokeStyle = '#9A9A9A';
        btx.lineWidth = 3;
        btx.beginPath();
        btx.moveTo(sx, sy);
        btx.lineTo(ex, ey);
        btx.stroke();
      }
    }
  }

  // Soft shadow directly under center cedar pinecone
  const sh = ctx.createRadialGradient(cx + 6, cy + 12, 16, cx + 6, cy + 12, 110);
  sh.addColorStop(0, 'rgba(6, 12, 8, 0.7)');
  sh.addColorStop(1, 'rgba(6, 12, 8, 0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(cx + 6, cy + 12, 110, 0, Math.PI * 2);
  ctx.fill();

  // Layered brown cedar pinecone using overlapping phyllotaxis petal scales
  ctx.save();
  ctx.translate(cx, cy - 2);
  ctx.rotate(0.18);
  const rows = [
    { y: 58, count: 4, w: 28, h: 24, shade: 0.72 },
    { y: 40, count: 5, w: 32, h: 28, shade: 0.8 },
    { y: 18, count: 6, w: 34, h: 30, shade: 0.9 },
    { y: -4, count: 6, w: 32, h: 28, shade: 0.98 },
    { y: -26, count: 5, w: 28, h: 25, shade: 1.04 },
    { y: -46, count: 4, w: 23, h: 22, shade: 1.1 },
    { y: -62, count: 3, w: 18, h: 18, shade: 1.14 },
  ];
  for (const row of rows) {
    for (let i = 0; i < row.count; i++) {
      const frac = row.count === 1 ? 0 : (i / (row.count - 1)) * 2 - 1;
      const sx = frac * row.w * 1.15;
      const sy = row.y + (Math.abs(frac) * 7);
      const sg = ctx.createRadialGradient(sx - 4, sy - 6, 2, sx, sy, row.w);
      sg.addColorStop(0, '#CFA068');
      sg.addColorStop(0.42, '#8F582D');
      sg.addColorStop(0.84, '#4B2811');
      sg.addColorStop(1, '#241005');

      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.ellipse(sx, sy, row.w * 0.62, row.h * 0.68, frac * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(225, 184, 128, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy + 2, row.w * 0.48, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();

      btx.fillStyle = '#EEEEEE';
      btx.beginPath();
      btx.ellipse(sx, sy, row.w * 0.56, row.h * 0.62, frac * 0.35, 0, Math.PI * 2);
      btx.fill();
    }
  }
  ctx.restore();

  // Three tiny glossy ruby holly berries nestled cleanly at bottom-left
  const berries = [
    { x: cx - 64, y: cy + 38, r: 16 },
    { x: cx - 84, y: cy + 16, r: 14 },
    { x: cx - 50, y: cy + 10, r: 13 },
  ];
  for (const br of berries) {
    const bg = ctx.createRadialGradient(br.x - 5, br.y - 5, 2, br.x, br.y, br.r);
    bg.addColorStop(0, '#F66862');
    bg.addColorStop(0.38, '#BC1820');
    bg.addColorStop(1, '#58060B');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(br.x, br.y, br.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 240, 240, 0.65)';
    ctx.beginPath();
    ctx.ellipse(br.x - 4, br.y - 5, br.r * 0.28, br.r * 0.16, -0.5, 0, Math.PI * 2);
    ctx.fill();

    btx.fillStyle = '#FFFFFF';
    btx.beginPath();
    btx.arc(br.x, br.y, br.r, 0, Math.PI * 2);
    btx.fill();
  }

  return {
    map: createConfiguredTexture(cMap, true),
    bump: createConfiguredTexture(cBump, false),
  };
}

function bindFontRefreshOnce(): void {
  if (fontRefreshBound || typeof document === 'undefined') return;
  fontRefreshBound = true;
  void waitForPrimaryFonts().then(() => {
    frontCache.forEach((entry) => {
      const tpl = LETTER_TEMPLATES[entry.template];
      const cached = imageCache.get(tpl.envelopeImage);
      renderEnvelopeFrontCanvas(
        entry.canvas,
        entry.template,
        entry.recipient,
        cached?.loaded ? cached.img : undefined,
      );
      entry.texture.needsUpdate = true;
    });
    tagCache.forEach((entry) => {
      renderNameTagCanvas(entry.canvas, entry.template, entry.sender);
      entry.texture.needsUpdate = true;
    });
    innerCache.forEach((entry) => {
      const tpl = LETTER_TEMPLATES[entry.template];
      const cached = imageCache.get(tpl.cardImage);
      renderInnerLetterCanvas(
        entry.canvas,
        entry.template,
        entry.sender,
        entry.recipient,
        cached?.loaded ? cached.img : undefined,
      );
      entry.texture.needsUpdate = true;
    });
  });
}

/**
 * Generates and caches a crisp 768×524 SRGB CanvasTexture using the generated photorealistic
 * folded envelope artwork (`public/assets/letters/env-*.jpg`) inscribed with `"Gửi {tên Chủ cây}"`
 * in Fraunces (spec §8), bounded to 32 entries with LRU disposal.
 */
export function getEnvelopeFrontTexture(
  template: TemplateId,
  recipient = '',
): THREE.CanvasTexture {
  bindFontRefreshOnce();
  const normalizedRecipient = normalizeEnvelopeRecipient(recipient);
  const key = getEnvelopeFrontCacheKey(template, normalizedRecipient);
  const existing = frontCache.get(key);
  if (existing) return existing.texture;

  const tpl = LETTER_TEMPLATES[template];
  const canvas = document.createElement('canvas');
  canvas.width = ENV_W;
  canvas.height = ENV_H;

  const cachedImage = imageCache.get(tpl.envelopeImage);
  renderEnvelopeFrontCanvas(
    canvas,
    template,
    normalizedRecipient,
    cachedImage?.loaded ? cachedImage.img : undefined,
  );

  const texture = createConfiguredTexture(canvas, true);
  const entry: CachedFrontEntry = {
    texture,
    canvas,
    template,
    recipient: normalizedRecipient,
  };
  frontCache.set(key, entry);

  loadImageAsset(tpl.envelopeImage, (img) => {
    if (frontCache.peek(key) !== entry) return;
    renderEnvelopeFrontCanvas(canvas, template, normalizedRecipient, img);
    texture.needsUpdate = true;
  });

  return texture;
}

/**
 * Matching photographic surface texture for the envelope back panel and triangular top flap.
 */
export function getEnvelopePlainTexture(template: TemplateId): THREE.CanvasTexture {
  const existing = plainCache.get(template);
  if (existing) return existing.texture;

  const tpl = LETTER_TEMPLATES[template];
  const canvas = document.createElement('canvas');
  canvas.width = ENV_W;
  canvas.height = ENV_H;
  drawEnvelopeFallback(canvas, tpl);

  const texture = createConfiguredTexture(canvas, true);
  plainCache.set(template, { texture, canvas, template });

  loadImageAsset(tpl.envelopeImage, (img) => {
    drawPlainFromPhoto(canvas, img);
    texture.needsUpdate = true;
  });

  return texture;
}

const BACK_W = 512;
const BACK_H = 350;

function darkenHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  const num = Number.parseInt(full, 16);
  const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((num & 255) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

function drawEnvelopeBackCanvas(canvas: HTMLCanvasElement, template: TemplateId): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const tpl = LETTER_TEMPLATES[template];
  const rand = mulberry32(hashString(`env-back::${template}`));

  // Seamless flap-free base gradient matching physical stock
  const bg = ctx.createLinearGradient(0, 0, BACK_W, BACK_H);
  if (template === 'ivory-gold') {
    bg.addColorStop(0, '#FAF4E7');
    bg.addColorStop(0.55, '#F2E9D7');
    bg.addColorStop(1, '#E5D8BD');
  } else if (template === 'snowfall') {
    bg.addColorStop(0, '#3C6994');
    bg.addColorStop(0.52, '#2B537B');
    bg.addColorStop(1, '#1E3D5E');
  } else if (template === 'velvet-red') {
    bg.addColorStop(0, '#8A1021');
    bg.addColorStop(0.52, '#690A17');
    bg.addColorStop(1, '#47050E');
  } else if (template === 'forest-green') {
    bg.addColorStop(0, '#1B4A34');
    bg.addColorStop(0.52, '#123524');
    bg.addColorStop(1, '#0B2117');
  } else if (template === 'parchment') {
    bg.addColorStop(0, '#D7B37B');
    bg.addColorStop(0.52, '#C2965B');
    bg.addColorStop(1, '#9E6F3A');
  } else {
    bg.addColorStop(0, '#C79B68');
    bg.addColorStop(0.52, '#B68854');
    bg.addColorStop(1, '#9C7040');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, BACK_W, BACK_H);

  // Velvet mottling / paper fibers
  const moteCount = tpl.isVelvet ? 420 : 520;
  for (let i = 0; i < moteCount; i++) {
    const x = rand() * BACK_W;
    const y = rand() * BACK_H;
    if (tpl.isVelvet) {
      ctx.fillStyle =
        rand() > 0.5 ? 'rgba(255, 225, 210, 0.045)' : 'rgba(12, 4, 6, 0.08)';
      ctx.beginPath();
      ctx.arc(x, y, 8 + rand() * 24, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle =
        rand() > 0.45 ? 'rgba(72, 44, 18, 0.07)' : 'rgba(255, 248, 232, 0.085)';
      ctx.fillRect(x, y, 1 + rand() * 2.2, 1 + rand() * 1.6);
    }
  }

  // Template-specific back embellishments (zero V-flap crease!)
  if (template === 'snowfall') {
    ctx.save();
    for (let i = 0; i < 12; i++) {
      const sx = 32 + rand() * (BACK_W - 64);
      const sy = 28 + rand() * (BACK_H - 56);
      const sr = 10 + rand() * 20;
      ctx.globalAlpha = 0.16 + rand() * 0.2;
      drawEmbossedSnowflake(ctx, sx, sy, sr, '#E8F3FF', 0.9);
    }
    ctx.globalAlpha = 0.25;
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(rand() * BACK_W, rand() * BACK_H, 0.8 + rand() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (template === 'parchment') {
    // Antique burnt perimeter patina
    const patina = ctx.createRadialGradient(
      BACK_W * 0.5,
      BACK_H * 0.5,
      BACK_H * 0.24,
      BACK_W * 0.5,
      BACK_H * 0.5,
      BACK_W * 0.62,
    );
    patina.addColorStop(0, 'rgba(92, 48, 14, 0)');
    patina.addColorStop(0.72, 'rgba(78, 38, 10, 0.26)');
    patina.addColorStop(1, 'rgba(42, 18, 4, 0.62)');
    ctx.fillStyle = patina;
    ctx.fillRect(0, 0, BACK_W, BACK_H);
  } else if (template === 'ivory-gold' || template === 'velvet-red' || template === 'forest-green') {
    ctx.save();
    ctx.strokeStyle = template === 'ivory-gold' ? 'rgba(196, 152, 68, 0.62)' : 'rgba(224, 186, 102, 0.42)';
    ctx.lineWidth = template === 'ivory-gold' ? 2.5 : 1.6;
    ctx.strokeRect(14, 14, BACK_W - 28, BACK_H - 28);
    ctx.restore();
  }

  // Soft perimeter vignette
  const vig = ctx.createRadialGradient(
    BACK_W * 0.5,
    BACK_H * 0.46,
    BACK_H * 0.28,
    BACK_W * 0.5,
    BACK_H * 0.5,
    BACK_W * 0.62,
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(14, 10, 8, 0.28)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, BACK_W, BACK_H);
}

function drawEnvelopeInteriorCanvas(canvas: HTMLCanvasElement, template: TemplateId): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const tpl = LETTER_TEMPLATES[template];
  const rand = mulberry32(hashString(`env-interior::${template}`));

  // Shadowed inner pocket cavity darkening steeply downward for unmistakable 3D depth
  const darkTop = darkenHex(tpl.envelopeColor, template === 'ivory-gold' ? 0.68 : 0.58);
  const darkMid = darkenHex(tpl.envelopeAccent, template === 'ivory-gold' ? 0.44 : 0.36);
  const darkDeep = darkenHex(tpl.envelopeColor, 0.18);

  const grad = ctx.createLinearGradient(0, 0, 0, BACK_H);
  grad.addColorStop(0, darkTop);
  grad.addColorStop(0.36, darkMid);
  grad.addColorStop(1, darkDeep);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, BACK_W, BACK_H);

  // Subtle paper/velvet fiber grain inside the cavity
  for (let i = 0; i < 360; i++) {
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(255, 240, 215, 0.035)' : 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(rand() * BACK_W, rand() * BACK_H, 1.5, 1.2);
  }

  // Deep ambient occlusion shadow hugging the left/right/bottom pocket seams
  const sideShadow = ctx.createLinearGradient(0, 0, BACK_W, 0);
  sideShadow.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
  sideShadow.addColorStop(0.12, 'rgba(0, 0, 0, 0)');
  sideShadow.addColorStop(0.88, 'rgba(0, 0, 0, 0)');
  sideShadow.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
  ctx.fillStyle = sideShadow;
  ctx.fillRect(0, 0, BACK_W, BACK_H);

  const topAO = ctx.createLinearGradient(0, 0, 0, 48);
  topAO.addColorStop(0, 'rgba(0, 0, 0, 0.25)');
  topAO.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topAO;
  ctx.fillRect(0, 0, BACK_W, 48);
}

/**
 * Seamless flap-free envelope back texture (zero duplicated front V-flap crease).
 */
export function getEnvelopeBackTexture(template: TemplateId): THREE.CanvasTexture {
  const existing = backCache.get(template);
  if (existing) return existing.texture;

  const canvas = document.createElement('canvas');
  canvas.width = BACK_W;
  canvas.height = BACK_H;
  drawEnvelopeBackCanvas(canvas, template);

  const texture = createConfiguredTexture(canvas, true);
  backCache.set(template, { texture, canvas, template });
  return texture;
}

/**
 * Shadowed recessed interior pocket wall texture visible behind the rising letter card.
 */
export function getEnvelopeInteriorTexture(template: TemplateId): THREE.CanvasTexture {
  const existing = interiorCache.get(template);
  if (existing) return existing.texture;

  const canvas = document.createElement('canvas');
  canvas.width = BACK_W;
  canvas.height = BACK_H;
  drawEnvelopeInteriorCanvas(canvas, template);

  const texture = createConfiguredTexture(canvas, true);
  interiorCache.set(template, { texture, canvas, template });
  return texture;
}

/**
 * Inner letter 3D sheet texture displaying the exact photorealistic 2D card artwork
 * peeking out with live Vietnamese greeting & flourish when an envelope opens.
 */
export function getInnerLetterTexture(
  template: TemplateId,
  sender: string | null = null,
  recipient = '',
): THREE.CanvasTexture {
  bindFontRefreshOnce();
  const safeSender = getEnvelopeSenderDisplay(sender);
  const safeRecipient = recipient.normalize('NFC');
  const key = `${template}::${safeSender}::${safeRecipient}`;
  const existing = innerCache.get(key);
  if (existing) return existing.texture;

  const tpl = LETTER_TEMPLATES[template];
  const canvas = document.createElement('canvas');
  canvas.width = INNER_W;
  canvas.height = INNER_H;
  renderInnerLetterCanvas(canvas, template, safeSender, safeRecipient);

  const texture = createConfiguredTexture(canvas, true);
  innerCache.set(key, {
    texture,
    canvas,
    template,
    sender: safeSender,
    recipient: safeRecipient,
  });

  loadImageAsset(tpl.cardImage, (img) => {
    renderInnerLetterCanvas(canvas, template, safeSender, safeRecipient, img);
    texture.needsUpdate = true;
  });

  return texture;
}

/**
 * Generates and caches a crisp 288×168 SRGB hanging kraft/ivory name tag texture
 * displaying `"Từ: <sender>"` matching the reference gift tags.
 */
export function getNameTagTexture(
  sender: string | null,
  template: TemplateId,
): THREE.CanvasTexture {
  bindFontRefreshOnce();
  const safeSender = getEnvelopeSenderDisplay(sender);
  const key = `${template}::${safeSender}`;
  const existing = tagCache.get(key);
  if (existing) return existing.texture;

  const canvas = document.createElement('canvas');
  canvas.width = TAG_W;
  canvas.height = TAG_H;
  renderNameTagCanvas(canvas, template, safeSender);

  const texture = createConfiguredTexture(canvas, true);
  tagCache.set(key, {
    texture,
    canvas,
    template,
    sender: safeSender,
  });

  return texture;
}

/**
 * Studio-shaded 512×512 albedo + bump heightmap textures for each template's 3D centerpiece:
 * embossed wax seals, crystalline silver snowflake charm, or pine sprig + cedar pinecone cluster.
 */
export function getCenterpieceTextures(template: TemplateId): CenterpieceTextures {
  const existing = centerpieceCache.get(template);
  if (existing) return existing;

  let pair: CenterpieceTextures;
  if (template === 'kraft') {
    pair = buildWaxSealTextures(false, 'tree', 0.4);
  } else if (template === 'parchment') {
    pair = buildWaxSealTextures(false, 'tree', 1.8);
  } else if (template === 'velvet-red') {
    pair = buildWaxSealTextures(true, 'tree', 0.9);
  } else if (template === 'ivory-gold') {
    pair = buildWaxSealTextures(true, 'snowflake', 2.4);
  } else if (template === 'snowfall') {
    pair = buildSilverSnowflakeCharmTextures();
  } else {
    pair = buildPineconeClusterTextures();
  }

  centerpieceCache.set(template, pair);
  return pair;
}

/**
 * Subtle procedural grayscale paper-grain heightmap for tactile bump mapping.
 */
export function getEnvelopeBumpTexture(): THREE.CanvasTexture {
  if (bumpTexture) return bumpTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(256, 256);
    const data = img.data;
    const rand = mulberry32(421225);
    for (let y = 0; y < 256; y++) {
      const laidWave = Math.sin(y * 1.15) * 8;
      for (let x = 0; x < 256; x++) {
        const idx = (y * 256 + x) * 4;
        const grain = (rand() - 0.5) * 42 + laidWave + Math.cos(x * 0.43 + y * 0.21) * 5;
        const v = Math.max(0, Math.min(255, Math.round(128 + grain)));
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  bumpTexture = createConfiguredTexture(canvas, false);
  bumpTexture.wrapS = THREE.RepeatWrapping;
  bumpTexture.wrapT = THREE.RepeatWrapping;
  return bumpTexture;
}

/**
 * Disposes every cached procedural & loaded envelope CanvasTexture cleanly.
 */
export function disposeEnvelopeTextureCache(): void {
  frontCache.clear();
  plainCache.forEach((entry) => entry.texture.dispose());
  plainCache.clear();
  backCache.forEach((entry) => entry.texture.dispose());
  backCache.clear();
  interiorCache.forEach((entry) => entry.texture.dispose());
  interiorCache.clear();
  innerCache.forEach((entry) => entry.texture.dispose());
  innerCache.clear();
  tagCache.forEach((entry) => entry.texture.dispose());
  tagCache.clear();
  centerpieceCache.forEach((pair) => {
    pair.map.dispose();
    pair.bump.dispose();
  });
  centerpieceCache.clear();
  if (bumpTexture) {
    bumpTexture.dispose();
    bumpTexture = null;
  }
}
