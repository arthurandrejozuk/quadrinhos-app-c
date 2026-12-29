import { newId } from '../dados/model';

/**
 * Um quadro posicionado na página. Funciona como uma janela sobre o desenho:
 * mover ou redimensionar muda só a janela, nunca os traços.
 * Ponto do desenho -> ponto da janela: p · s + (dx, dy).
 */
export interface Frame {
  id: string;
  /** Null enquanto ninguém desenhou nele. */
  quadroId: string | null;
  x: number; y: number; w: number; h: number;
  /** Contorno em frações da caixa (x, y, x, y…). Null = retângulo. */
  shape: readonly number[] | null;
  s: number; dx: number; dy: number;
  /** Tamanho original do desenho, para "caber" e "preencher". */
  qw: number; qh: number;
}

export interface Pagina {
  formato: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  margin: number;
  gutter: number;
  border: number;
  /** Layout pronto em uso; null depois de um ajuste manual. */
  layout: string | null;
  /** A ordem da lista é a ordem de leitura. */
  frames: readonly Frame[];
  updatedAt: number;
}

/** A história completa: páginas em ordem de leitura. */
export interface Hq {
  formato: 1;
  id: string;
  name: string;
  /** Ids das páginas, na ordem. */
  paginas: readonly string[];
  updatedAt: number;
}

export const newHq = (name: string, paginas: readonly string[]): Hq => ({ formato: 1, id: newId(), name, paginas, updatedAt: Date.now() });

/** Nome, largura e altura em pixels, largura impressa em milímetros. */
export const FORMATOS_PAGINA: readonly (readonly [string, number, number, number?])[] = [
  ['Página americana', 1640, 2536, 168], ['Mangá (B5)', 1518, 2150, 182], ['A4', 1240, 1754, 210],
  ['Quadrada', 1800, 1800, 200], ['Tirinha', 2400, 800, 240], ['Celular (9:16)', 1080, 1920],
];

/** Tamanho impresso em pontos. Sem formato conhecido, considera 150 pixels por polegada. */
export function tamanhoImpresso(p: Pick<Pagina, 'width' | 'height'>): { largura: number; altura: number } {
  const mm = FORMATOS_PAGINA.find((f) => f[1] === p.width && f[2] === p.height)?.[3];
  const largura = mm ? (mm / 25.4) * 72 : (p.width / 150) * 72;
  return { largura, altura: (largura * p.height) / p.width };
}

/** Página em branco com o mesmo formato e espaçamento de outra. */
export const paginaComo = (p: Pagina): Pagina => ({ ...p, id: newId(), name: '', layout: null, frames: [], updatedAt: Date.now() });

export type Box = Pick<Frame, 'x' | 'y' | 'w' | 'h' | 'shape'>;

export const newPagina = (name: string, width: number, height: number): Pagina => {
  const u = Math.min(width, height);
  return {
    formato: 1, id: newId(), name, width, height,
    margin: Math.round(u * 0.05), gutter: Math.round(u * 0.018), border: Math.max(2, Math.round(u * 0.004)),
    layout: null, frames: [], updatedAt: Date.now(),
  };
};

export const newFrame = (b: Box): Frame => ({
  ...b, id: newId(), quadroId: null, s: 1, dx: 0, dy: 0, qw: b.w, qh: b.h,
});

/** Ajusta o desenho à janela: 'preencher' cobre tudo, 'caber' mostra inteiro. */
export function fitContent(f: Frame, mode: 'preencher' | 'caber'): Frame {
  if (!f.quadroId) return { ...f, s: 1, dx: 0, dy: 0, qw: f.w, qh: f.h };
  const s = Math[mode === 'preencher' ? 'max' : 'min'](f.w / f.qw, f.h / f.qh);
  return { ...f, s, dx: (f.w - f.qw * s) / 2, dy: (f.h - f.qh * s) / 2 };
}

// ---- layouts prontos ----

export interface Template { id: string; name: string; rows: readonly { h: number; cols: readonly number[] }[]; slant?: number }

export const TEMPLATES: readonly Template[] = [
  { id: 'inteira', name: 'Página inteira', rows: [{ h: 1, cols: [1] }] },
  { id: 'faixas', name: '3 faixas', rows: [{ h: 1, cols: [1] }, { h: 1, cols: [1] }, { h: 1, cols: [1] }] },
  { id: '2x2', name: '2 × 2', rows: [{ h: 1, cols: [1, 1] }, { h: 1, cols: [1, 1] }] },
  { id: 'abertura', name: 'Abertura', rows: [{ h: 2, cols: [1] }, { h: 1, cols: [1, 1] }] },
  { id: 'ritmo', name: 'Ritmo', rows: [{ h: 1, cols: [2, 1] }, { h: 1, cols: [1, 2] }, { h: 1, cols: [2, 1] }] },
  { id: '3x3', name: '3 × 3', rows: [{ h: 1, cols: [1, 1, 1] }, { h: 1, cols: [1, 1, 1] }, { h: 1, cols: [1, 1, 1] }] },
  { id: 'acao', name: 'Ação', slant: 0.28, rows: [{ h: 1, cols: [1, 1] }, { h: 1.2, cols: [1] }, { h: 1, cols: [3, 2] }] },
];

export function slots(t: Template, width: number, height: number, margin: number, gutter: number): Box[] {
  const out: Box[] = [];
  const innerW = width - margin * 2, innerH = height - margin * 2;
  const sumH = t.rows.reduce((a, r) => a + r.h, 0);
  const freeH = innerH - gutter * (t.rows.length - 1);
  let y = margin;
  t.rows.forEach((row, ri) => {
    const h = (freeH * row.h) / sumH;
    const sumW = row.cols.reduce((a, c) => a + c, 0);
    const freeW = innerW - gutter * (row.cols.length - 1);
    const lean = ((t.slant ?? 0) * h * (ri % 2 ? -1 : 1)) / 2;
    let x = margin;
    row.cols.forEach((c, i) => {
      const w = (freeW * c) / sumW;
      const l = i ? lean : 0, r = i < row.cols.length - 1 ? lean : 0;
      if (l || r) out.push(boxFrom([x + l, y, x + w + r, y, x + w - r, y + h, x - l, y + h]));
      else out.push(rounded({ x, y, w, h, shape: null }));
      x += w + gutter;
    });
    y += h + gutter;
  });
  return out;
}

/** Encaixa os quadros existentes, na ordem de leitura, no layout. */
export function applyTemplate(p: Pagina, id: string): Pagina {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return p;
  // Desenhos têm prioridade sobre quadros vazios quando faltar lugar.
  const boxes = slots(t, p.width, p.height, p.margin, p.gutter);
  let spare = Math.max(0, p.frames.length - boxes.length);
  const keep = p.frames.filter((f) => f.quadroId || spare-- <= 0);
  const frames = boxes.map((b, i) => (keep[i] ? fitContent({ ...keep[i], ...b }, 'preencher') : newFrame(b)));
  return { ...p, layout: id, frames };
}

// ---- geometria ----

export const rounded = (b: Box): Box => {
  const x = Math.round(b.x), y = Math.round(b.y);
  return { x, y, w: Math.max(1, Math.round(b.x + b.w) - x), h: Math.max(1, Math.round(b.y + b.h) - y), shape: b.shape };
};

/** Caixa + contorno relativo a partir de um polígono em pontos da página. */
export function boxFrom(pts: readonly number[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
  }
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  return rounded({ x: x0, y: y0, w, h, shape: pts.map((v, i) => (i % 2 ? (v - y0) / h : (v - x0) / w)) });
}

export const ELLIPSE: readonly number[] = Array.from({ length: 64 }, (_, i) => {
  const a = (Math.floor(i / 2) / 32) * Math.PI * 2;
  return 0.5 + 0.5 * (i % 2 ? Math.sin(a) : Math.cos(a));
});

/** Desenha o caminho do contorno em `ctx`, dentro da caixa dada. */
export function tracePath(ctx: CanvasRenderingContext2D, b: Box): void {
  if (!b.shape) { ctx.rect(b.x, b.y, b.w, b.h); return; }
  for (let i = 0; i < b.shape.length; i += 2) {
    const x = b.x + b.shape[i] * b.w, y = b.y + b.shape[i + 1] * b.h;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

export function contains(b: Box, px: number, py: number): boolean {
  if (px < b.x || py < b.y || px > b.x + b.w || py > b.y + b.h) return false;
  if (!b.shape) return true;
  const x = (px - b.x) / b.w, y = (py - b.y) / b.h, s = b.shape;
  let inside = false;
  for (let i = 0, j = s.length - 2; i < s.length; j = i, i += 2) {
    if ((s[i + 1] > y) !== (s[j + 1] > y) && x < ((s[j] - s[i]) * (y - s[i + 1])) / (s[j + 1] - s[i + 1]) + s[i]) inside = !inside;
  }
  return inside;
}

type Pt = [number, number];

function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let far = 0, max = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (pts[i][1] - ay) - (by - ay) * (pts[i][0] - ax)) / len;
    if (d > max) { max = d; far = i; }
  }
  if (max <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, far + 1), tol).slice(0, -1), ...simplify(pts.slice(far), tol)];
}

/**
 * Contorno feito à mão -> polígono fechado. Com `straighten`, vira retas e
 * alinha as que estão quase na horizontal ou vertical. Null se for só um risco.
 */
export function outline(raw: readonly number[], straighten: boolean): number[] | null {
  const pts: Pt[] = [];
  for (let i = 0; i < raw.length; i += 2) pts.push([raw[i], raw[i + 1]]);
  if (pts.length < 3) return null;
  const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // Dois pontos bem distantes são cantos (ou quase): a divisão começa por eles.
  let a = 0, b = 0;
  pts.forEach((p, i) => { if (dist(p, pts[0]) > dist(pts[a], pts[0])) a = i; });
  pts.forEach((p, i) => { if (dist(p, pts[a]) > dist(pts[b], pts[a])) b = i; });
  const size = dist(pts[a], pts[b]);
  const loop = [...pts.slice(a), ...pts.slice(0, a)];
  const cut = (b - a + pts.length) % pts.length;
  const tol = size * (straighten ? 0.06 : 0.004);
  let poly = [
    ...simplify(loop.slice(0, cut + 1), tol).slice(0, -1),
    ...simplify([...loop.slice(cut), loop[0]], tol).slice(0, -1),
  ];
  if (straighten) {
    // Um canto arredondado vira dois vértices colados: junta.
    poly = poly.filter((p, i) => dist(p, poly[(i + 1) % poly.length]) > size * 0.08);
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const dx = Math.abs(p[0] - q[0]), dy = Math.abs(p[1] - q[1]);
      if (dy < dx * 0.14) p[1] = q[1] = (p[1] + q[1]) / 2;
      else if (dx < dy * 0.14) p[0] = q[0] = (p[0] + q[0]) / 2;
    }
  }
  let area = 0;
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; });
  return poly.length >= 3 && Math.abs(area) / 2 > size * size * 0.03 ? poly.flat() : null;
}
