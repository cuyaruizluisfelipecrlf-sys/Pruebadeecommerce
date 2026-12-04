import type { ShopifyProduct } from './types/shopify';

export const HS = 0.84;
export const BH = (754 + 8) / (486 + 8); // ~1.54251 aspect ratio preserved from original 3D pack geometry

export const PALETTE_COLORS: readonly string[] = [
  '#f2a98a',
  '#a7b4e3',
  '#e9c98a',
  '#ee9e5c',
  '#c98d9c',
  '#9dc8b7',
  '#d7b48a',
  '#9ebcd9',
] as const;

export const ARC_SLOTS = [
  { dx: 0, dy: 0, h: 430, rz: 0, ry: 0 },
  { dx: 245, dy: 24, h: 330, rz: 4, ry: 16 },
  { dx: 452, dy: 44, h: 312, rz: 8, ry: 26 },
  { dx: 660, dy: 80, h: 296, rz: 12, ry: 34 },
  { dx: 860, dy: 118, h: 280, rz: 15, ry: 40 },
] as const;

export const HERO_BITS_SPEC = [
  { xFrac: 0.12, yFrac: 0.2, size: 108, rot: -14, offset: 1, mobileKeep: true },
  { xFrac: 0.86, yFrac: 0.18, size: 92, rot: 16, offset: 2, mobileKeep: false },
  { xFrac: 0.07, yFrac: 0.74, size: 84, rot: 10, offset: 3, mobileKeep: true },
  { xFrac: 0.655, yFrac: 0.15, size: 78, rot: -8, offset: 4, mobileKeep: false },
  { xFrac: 0.205, yFrac: 0.885, size: 74, rot: 22, offset: 5, mobileKeep: false },
] as const;

export interface InsideStep {
  num: string;
  lines: string[];
  caption: string[];
  angle: number;
}

export const INSIDE_STATIC_STEPS: readonly InsideStep[] = [
  {
    num: '01',
    lines: ['DISEÑO', 'EN VIVO'],
    caption: ['Catálogo oficial Shopify.', 'Explora cada detalle en 3D.'],
    angle: 0,
  },
  {
    num: '02',
    lines: ['DATOS', 'REALES'],
    caption: ['Ficha técnica al reverso.', 'Precio y stock en vivo.'],
    angle: 180,
  },
  {
    num: '03',
    lines: ['ELIGE TU', 'VARIANTE'],
    caption: ['Múltiples opciones reales.', 'Listas para elegir.'],
    angle: 360,
  },
  {
    num: '04',
    lines: [],
    caption: ['Disponible en tienda.', 'Stock directo de Shopify.'],
    angle: 720,
  },
];

export function getRecipeColor(idx: number): string {
  return PALETTE_COLORS[((idx % PALETTE_COLORS.length) + PALETTE_COLORS.length) % PALETTE_COLORS.length];
}

export function modN(n: number, len: number): number {
  if (len <= 0) return 0;
  return ((n % len) + len) % len;
}

export function formatMoney(amount: string, currencyCode: string): string {
  const num = Number(amount);
  if (Number.isNaN(num)) return `${amount} ${currencyCode}`;
  try {
    return new Intl.NumberFormat('es-PE', {
      style: 'currency',
      currency: currencyCode,
    }).format(num);
  } catch {
    return `${num.toFixed(2)} ${currencyCode}`;
  }
}

export function shortenProductTitle(title: string, maxWords = 4): string {
  const cleaned = title.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'PRODUCTO';
  const beforeComma = cleaned.split(/[,(|/]/)[0]?.trim() || cleaned;
  const words = beforeComma.split(' ').filter(Boolean);
  const picked: string[] = [];
  let charTotal = 0;
  for (const w of words) {
    if (picked.length >= maxWords) break;
    if (picked.length >= 2 && charTotal + w.length > 26) break;
    picked.push(w);
    charTotal += w.length + 1;
  }
  return picked.join(' ') || words.slice(0, 2).join(' ');
}

export function extractProductSpecs(product: ShopifyProduct): [string, string][] {
  const specs: [string, string][] = [];
  const raw = (product.description || '').replace(/^SPECIFICATIONS/i, '').trim();

  // Match "Key: Value" pairs commonly found in Shopify descriptions
  const pairRegex = /([A-Za-zÀ-ÿ0-9\s/()-]{2,26}):\s*([^:\n]{1,28})(?=\s+[A-Z][A-Za-z0-9\s/()-]{1,24}:|$|\n)/g;
  let match: RegExpExecArray | null;
  while ((match = pairRegex.exec(raw)) !== null && specs.length < 4) {
    const k = match[1].trim();
    const v = match[2].trim().replace(/[,.;]+$/, '');
    if (k && v && !/^none$/i.test(v) && !/^high-concerned/i.test(k)) {
      specs.push([k.slice(0, 18), v.slice(0, 18)]);
    }
  }

  return specs;
}

export function clamp(v: number, min = 0, max = 1): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeInOutSine(t: number): number {
  const c = clamp(t, 0, 1);
  return -(Math.cos(Math.PI * c) - 1) / 2;
}

export function easeInOutQuad(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

export function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): (t: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let u = x;
    for (let i = 0; i < 6; i++) {
      const err = sampleX(u) - x;
      if (Math.abs(err) < 1e-6) break;
      const d = sampleDX(u);
      if (Math.abs(d) < 1e-6) break;
      u -= err / d;
    }
    if (u < 0 || u > 1 || Number.isNaN(u)) {
      let lo = 0;
      let hi = 1;
      u = x;
      for (let i = 0; i < 16; i++) {
        const val = sampleX(u);
        if (Math.abs(val - x) < 1e-6) break;
        if (x > val) lo = u;
        else hi = u;
        u = (lo + hi) * 0.5;
      }
    }
    return sampleY(clamp(u, 0, 1));
  };
}

export const glideCurve = cubicBezier(0.25, 0.75, 0.2, 1);
export const entranceCurve = cubicBezier(0.16, 1, 0.3, 1);

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const r = Math.round(lerp(r1, r2, ratioB));
  const g = Math.round(lerp(g1, g2, ratioB));
  const b = Math.round(lerp(b1, b2, ratioB));
  return `rgb(${r}, ${g}, ${b})`;
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
