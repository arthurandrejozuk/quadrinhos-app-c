import type { BrushId } from '../dados/model';

export type TipShape = 'redondo' | 'macio' | 'giz';

export interface BrushSpec {
  /** 'linha' = contorno nítido; 'carimbo' = sequência de marcas da ponta. */
  kind: 'linha' | 'carimbo';
  tip: TipShape;
  erase: boolean;
  /** Distância entre carimbos, como fração do tamanho. */
  spacing: number;
  flow: number;
  /** Tamanho com pressão zero, como fração do tamanho cheio (1 = não varia). */
  minSize: number;
  flowByPressure: boolean;
  /** Quanto a textura do papel "come" o traço (0 = nada). */
  grain: number;
  jitter: number;
}

const base: BrushSpec = {
  kind: 'carimbo', tip: 'redondo', erase: false, spacing: 0.1, flow: 1,
  minSize: 1, flowByPressure: false, grain: 0, jitter: 0,
};

export const BRUSHES: Record<BrushId, BrushSpec> = {
  lapis: { ...base, spacing: 0.14, flow: 0.55, minSize: 0.55, flowByPressure: true, grain: 0.9, jitter: 0.08 },
  caneta: { ...base, kind: 'linha' },
  pena: { ...base, kind: 'linha', minSize: 0.08 },
  pincel: { ...base, spacing: 0.06, flow: 0.45, minSize: 0.3, flowByPressure: true },
  aerografo: { ...base, tip: 'macio', spacing: 0.06, flow: 0.12, flowByPressure: true },
  giz: { ...base, tip: 'giz', spacing: 0.12, flow: 0.6, minSize: 0.7, flowByPressure: true, grain: 1, jitter: 0.05 },
  borracha: { ...base, kind: 'linha', erase: true },
  'borracha-macia': { ...base, tip: 'macio', erase: true, spacing: 0.06, flow: 0.2, flowByPressure: true },
};

/** Aleatório determinístico em [0, 1). */
export function hash(seed: number, n: number): number {
  let h = Math.imul(seed ^ (n * 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Ruído suave que se repete a cada `period` células. */
function noise(x: number, y: number, seed: number, period: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const at = (cx: number, cy: number) =>
    hash(seed, ((cx % period) + period) % period + (((cy % period) + period) % period) * 4099);
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v)
    + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
}

function tipAlpha(shape: TipShape, u: number, v: number, variant: number): number {
  const r = Math.hypot(u, v);
  if (r >= 1) return 0;
  if (shape === 'macio') return (1 - r * r) ** 2;
  if (shape === 'redondo') return 1 - smoothstep(0.72, 1, r);
  return (1 - smoothstep(0.8, 1, r)) * smoothstep(0.3, 0.65, noise(u * 5 + 32, v * 5 + 32, 77 + variant, 64));
}

export const TIP_VARIANTS = 6;
const tips = new Map<string, HTMLCanvasElement>();

/** Ponta já colorida, gerada na resolução em que será usada. */
export function getTip(shape: TipShape, color: string, devicePx: number, variant: number): HTMLCanvasElement {
  // Arredonda para potências de 1,25 para não gerar uma ponta por tamanho.
  const px = Math.min(256, Math.max(6, Math.ceil(1.25 ** Math.ceil(Math.log(devicePx) / Math.log(1.25)))));
  const v = shape === 'giz' ? variant : 0;
  const key = `${shape}|${color}|${px}|${v}`;
  const cached = tips.get(key);
  if (cached) return cached;
  if (tips.size > 240) tips.clear();

  const c = document.createElement('canvas');
  c.width = c.height = px;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(px, px);
  const n = parseInt(color.slice(1), 16);
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const i = (y * px + x) * 4;
      img.data[i] = n >> 16;
      img.data[i + 1] = (n >> 8) & 255;
      img.data[i + 2] = n & 255;
      img.data[i + 3] = 255 * tipAlpha(shape, ((x + 0.5) / px) * 2 - 1, ((y + 0.5) / px) * 2 - 1, v);
    }
  }
  ctx.putImageData(img, 0, 0);
  tips.set(key, c);
  return c;
}

let grainTile: HTMLCanvasElement | null = null;

/** Furos do papel (alfa = quanto remover). Fixo no papel, não no traço. */
export function getGrainTile(): HTMLCanvasElement {
  if (grainTile) return grainTile;
  const px = 256;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(px, px);
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const n = noise(x / 2, y / 2, 11, 128) * 0.65 + noise(x / 4, y / 4, 23, 64) * 0.35;
      img.data[(y * px + x) * 4 + 3] = 255 * smoothstep(0.42, 0.72, n);
    }
  }
  ctx.putImageData(img, 0, 0);
  return (grainTile = c);
}
