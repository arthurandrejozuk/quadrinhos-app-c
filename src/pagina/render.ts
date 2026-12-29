import { strokeBounds } from '../engine/painter';
import { renderFlat } from '../engine/raster';
import type { Quadro } from '../dados/model';
import { tracePath, type Frame, type Pagina } from './modelo';

/** Imagem de um quadro, com a janela em que foi gerada. */
export interface FrameImage { canvas: HTMLCanvasElement; w: number; h: number; s: number; dx: number; dy: number }

/** Reescreve os traços para que a janela vire o próprio quadro. Sem perda: são pontos, não pixels. */
export function bake(q: Quadro, f: Pick<Frame, 'w' | 'h' | 's' | 'dx' | 'dy'>): Quadro {
  const { s, dx, dy, w, h } = f;
  if (s === 1 && dx === 0 && dy === 0) return q.width === w && q.height === h ? q : { ...q, width: w, height: h };
  return {
    ...q, width: w, height: h,
    layers: q.layers.map((l) => ({
      ...l,
      strokes: l.strokes.map((st) => {
        const points = st.points.slice();
        for (let i = 0; i < points.length; i += 3) {
          points[i] = points[i] * s + dx;
          points[i + 1] = points[i + 1] * s + dy;
        }
        const next = { ...st, size: st.size * s, points };
        return { ...next, bbox: strokeBounds(points, next) };
      }),
    })),
  };
}

export function frameImage(q: Quadro, f: Frame, scale: number): FrameImage {
  const { w, h, s, dx, dy } = f;
  return { canvas: renderFlat(bake(q, f), scale), w, h, s, dx, dy };
}

export function paintFrame(ctx: CanvasRenderingContext2D, f: Frame, img: FrameImage | null, border: number, empty: string): void {
  ctx.save();
  ctx.beginPath();
  tracePath(ctx, f);
  ctx.clip();
  ctx.fillStyle = f.quadroId ? '#ffffff' : empty;
  ctx.fillRect(f.x, f.y, f.w, f.h);
  if (img) {
    // A janela pode ter mudado desde que a imagem foi gerada (arrastando a borda).
    const r = f.s / img.s;
    ctx.drawImage(img.canvas, f.x + f.dx - img.dx * r, f.y + f.dy - img.dy * r, img.w * r, img.h * r);
  }
  ctx.restore();
  if (border <= 0) return;
  ctx.beginPath();
  tracePath(ctx, f);
  ctx.strokeStyle = '#15181b';
  ctx.lineWidth = border;
  ctx.lineJoin = 'miter';
  ctx.stroke();
}

export async function renderPagina(p: Pagina, scale: number, load: (id: string) => Promise<Quadro | undefined>): Promise<HTMLCanvasElement> {
  const out = document.createElement('canvas');
  out.width = Math.round(p.width * scale);
  out.height = Math.round(p.height * scale);
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Imagem grande demais para este aparelho.');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, p.width, p.height);
  for (const f of p.frames) {
    const q = f.quadroId ? await load(f.quadroId) : undefined;
    // Exportar com um desenho faltando em silêncio seria pior do que falhar.
    if (f.quadroId && !q) throw new Error(`Desenho ${f.quadroId} não encontrado`);
    const img = q ? frameImage(q, f, scale) : null;
    paintFrame(ctx, f, img, p.border, '#ffffff');
    if (img) img.canvas.width = img.canvas.height = 0;
  }
  return out;
}
