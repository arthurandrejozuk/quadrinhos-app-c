import { intersects, unionRect, type Layer, type Quadro, type Rect, type Stroke, type StrokeStyle } from '../dados/model';
import { BRUSHES, getGrainTile } from './brushes';
import { StrokePainter } from './painter';

interface Surface { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
interface LayerSurface extends Surface { strokes: readonly Stroke[] }

/**
 * Metade "pixels" do motor híbrido. Mantém uma imagem por camada, derivada dos
 * traços. Pode ser descartada e refeita a qualquer momento, em qualquer escala.
 */
export class Raster {
  private readonly w: number;
  private readonly h: number;
  private readonly layers = new Map<string, LayerSurface>();
  private readonly buffer: Surface; // traço isolado, antes de aplicar a opacidade
  private readonly scratch: Surface; // traço com a textura do papel
  private preview: Surface | null = null; // camada ativa + traço em andamento
  private live: { painter: StrokePainter; style: StrokeStyle; layerId: string } | null = null;
  private grain: CanvasPattern | null = null;

  constructor(readonly width: number, readonly height: number, readonly scale = 1) {
    this.w = Math.round(width * scale);
    this.h = Math.round(height * scale);
    this.buffer = this.surface();
    this.scratch = this.surface();
  }

  /** Atualiza as imagens para refletir as camadas. Só refaz a área que mudou. */
  sync(layers: readonly Layer[]): void {
    const alive = new Set(layers.map((l) => l.id));
    for (const [id, s] of this.layers) {
      if (!alive.has(id)) { s.canvas.width = s.canvas.height = 0; this.layers.delete(id); }
    }
    for (const layer of layers) {
      const s = this.layerSurface(layer.id);
      if (s.strokes === layer.strokes) continue;
      const before = s.strokes, after = layer.strokes;
      s.strokes = after;
      if (before.length <= after.length && before.every((st, i) => st === after[i])) {
        for (let i = before.length; i < after.length; i++) this.drawStroke(s.ctx, after[i]);
        continue;
      }
      const a = new Set(before), b = new Set(after);
      let area: Rect | null = null;
      for (const st of before) if (!b.has(st)) area = unionRect(area, st.bbox);
      for (const st of after) if (!a.has(st)) area = unionRect(area, st.bbox);
      if (area) this.repaint(s, area);
    }
  }

  /** Descarta e refaz tudo (ex.: o navegador perdeu a memória de vídeo). */
  rebuild(layers: readonly Layer[]): void {
    for (const s of this.layers.values()) {
      s.strokes = [];
      s.ctx.setTransform(1, 0, 0, 1, 0, 0);
      s.ctx.clearRect(0, 0, this.w, this.h);
    }
    this.sync(layers);
  }

  dispose(): void {
    const all: (Surface | null)[] = [...this.layers.values(), this.buffer, this.scratch, this.preview];
    for (const s of all) if (s) s.canvas.width = s.canvas.height = 0;
    this.layers.clear();
  }

  // ---- traço ao vivo ----

  beginLive(style: StrokeStyle, layerId: string): void {
    this.preview ??= this.surface();
    const { ctx } = this.preview;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(this.layerSurface(layerId).canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    this.live = { painter: new StrokePainter(this.buffer.ctx, style, this.scale), style, layerId };
  }

  addLive(x: number, y: number, p: number): void {
    this.live?.painter.add(x, y, p);
  }

  /** Leva para a tela só o pedaço do traço desenhado desde o último quadro. */
  flushLive(): void {
    if (!this.live || !this.preview) return;
    const area = this.live.painter.takeDirty();
    const r = area && this.toDevice(area);
    if (!r) return;
    const { ctx } = this.preview;
    ctx.clearRect(r.x, r.y, r.w, r.h);
    ctx.drawImage(this.layerSurface(this.live.layerId).canvas, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
    this.composite(ctx, this.live.style, r);
  }

  /** Grava o traço na camada. `strokes` já inclui o traço novo. */
  commitLive(stroke: Stroke, strokes: readonly Stroke[]): void {
    if (!this.live) return;
    this.live.painter.finish();
    const s = this.layerSurface(this.live.layerId);
    const r = this.toDevice(stroke.bbox);
    if (r) this.composite(s.ctx, stroke, r);
    s.strokes = strokes;
    this.cancelLive();
  }

  cancelLive(): void {
    this.live = null;
    this.clear(this.buffer.ctx);
  }

  // ---- saída ----

  /** Desenha o quadro montado em `ctx`, em unidades do quadro. */
  compose(ctx: CanvasRenderingContext2D, layers: readonly Layer[]): void {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.width, this.height);
    for (const layer of layers) {
      if (!layer.visible || layer.opacity === 0) continue;
      const src = this.live?.layerId === layer.id && this.preview ? this.preview : this.layerSurface(layer.id);
      ctx.globalAlpha = layer.opacity;
      ctx.drawImage(src.canvas, 0, 0, this.width, this.height);
    }
    ctx.globalAlpha = 1;
  }

  layerSurfaceFor(id: string): HTMLCanvasElement {
    return this.layerSurface(id).canvas;
  }

  // ---- interno ----

  private surface(): Surface {
    const canvas = document.createElement('canvas');
    canvas.width = this.w;
    canvas.height = this.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Sem memória para criar a área de desenho.');
    return { canvas, ctx };
  }

  private layerSurface(id: string): LayerSurface {
    let s = this.layers.get(id);
    if (!s) { s = { ...this.surface(), strokes: [] }; this.layers.set(id, s); }
    return s;
  }

  private clear(ctx: CanvasRenderingContext2D, r = { x: 0, y: 0, w: this.w, h: this.h }): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(r.x, r.y, r.w, r.h);
  }

  /** Converte para pixels inteiros, dentro da imagem. Null se ficar de fora. */
  private toDevice(a: Rect): { x: number; y: number; w: number; h: number } | null {
    const x = Math.max(0, Math.floor(a.x0 * this.scale)), y = Math.max(0, Math.floor(a.y0 * this.scale));
    const w = Math.min(this.w, Math.ceil(a.x1 * this.scale)) - x;
    const h = Math.min(this.h, Math.ceil(a.y1 * this.scale)) - y;
    return w > 0 && h > 0 ? { x, y, w, h } : null;
  }

  private repaint(s: LayerSurface, area: Rect): void {
    const r = this.toDevice(area);
    if (!r) return;
    const { ctx } = s;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.clearRect(r.x, r.y, r.w, r.h);
    for (const st of s.strokes) if (intersects(st.bbox, area)) this.drawStroke(ctx, st);
    ctx.restore();
  }

  private drawStroke(target: CanvasRenderingContext2D, stroke: Stroke): void {
    const spec = BRUSHES[stroke.tool];
    // Sem opacidade nem textura, pintar direto dá o mesmo resultado e é mais rápido.
    const direct = stroke.opacity === 1 && spec.grain === 0;
    const ctx = direct ? target : this.buffer.ctx;
    if (direct) target.globalCompositeOperation = spec.erase ? 'destination-out' : 'source-over';
    const painter = new StrokePainter(ctx, stroke, this.scale);
    const { points } = stroke;
    for (let i = 0; i < points.length; i += 3) painter.add(points[i], points[i + 1], points[i + 2]);
    painter.finish();
    if (direct) {
      target.globalCompositeOperation = 'source-over';
      target.globalAlpha = 1;
      return;
    }
    const r = this.toDevice(stroke.bbox);
    if (r) { this.composite(target, stroke, r); this.clear(this.buffer.ctx, r); }
  }

  private composite(
    target: CanvasRenderingContext2D, style: StrokeStyle, r: { x: number; y: number; w: number; h: number },
  ): void {
    const spec = BRUSHES[style.tool];
    let src = this.buffer.canvas;
    if (spec.grain > 0) {
      const { ctx, canvas } = this.scratch;
      this.grain ??= ctx.createPattern(getGrainTile(), 'repeat')!;
      this.grain.setTransform(new DOMMatrix().scale(this.scale));
      this.clear(ctx, r);
      ctx.drawImage(src, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = spec.grain;
      ctx.fillStyle = this.grain;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      src = canvas;
    }
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.globalCompositeOperation = spec.erase ? 'destination-out' : 'source-over';
    target.globalAlpha = style.opacity;
    target.drawImage(src, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
    target.globalCompositeOperation = 'source-over';
    target.globalAlpha = 1;
  }
}

/** Redesenha os traços na escala pedida — não amplia pixels. */
export function renderFlat(quadro: Quadro, scale: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.round(quadro.width * scale);
  out.height = Math.round(quadro.height * scale);
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Imagem grande demais para este aparelho.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  // Uma camada por vez, para não ocupar memória com todas em alta resolução.
  for (const layer of quadro.layers) {
    if (!layer.visible || layer.opacity === 0 || layer.strokes.length === 0) continue;
    const raster = new Raster(quadro.width, quadro.height, scale);
    raster.sync([layer]);
    ctx.globalAlpha = layer.opacity;
    ctx.drawImage(raster.layerSurfaceFor(layer.id), 0, 0);
    raster.dispose();
  }
  return out;
}
