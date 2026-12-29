import { strokeBounds } from '../engine/painter';
import { BRUSHES } from '../engine/brushes';
import { Raster } from '../engine/raster';
import { newId, newLayer, type BrushId, type Layer, type Quadro, type Stroke, type StrokeStyle, type ToolId } from '../dados/model';
import { loadToolState, saveToolState, type ToolSettings } from './tools';
import { View } from '../engine/view';

const MAX_UNDO = 200;
type Event = 'conteudo' | 'ferramenta' | 'vista' | 'aviso';

export class Editor {
  quadro!: Quadro;
  raster!: Raster;
  readonly view = new View();
  readonly tools = loadToolState();
  viewW = 1; viewH = 1; dpr = 1;
  /** Milissegundos entre o evento de entrada e o fim do desenho, por quadro de tela. */
  readonly latency: number[] = [];

  private past: (readonly Layer[])[] = [];
  private future: (readonly Layer[])[] = [];
  private live: { style: StrokeStyle; points: number[]; sx: number; sy: number; sp: number; smooth: number; rawX: number; rawY: number } | null = null;
  private erasing: { before: readonly Layer[]; x: number; y: number } | null = null;
  private mask: readonly number[] | null = null;
  private inputTime = 0;
  private frame = 0;
  private readonly listeners: ((e: Event, msg?: string) => void)[] = [];
  private readonly ctx: CanvasRenderingContext2D;

  constructor(readonly canvas: HTMLCanvasElement, lowLatency: boolean) {
    this.ctx = canvas.getContext('2d', { desynchronized: lowLatency })!;
    // O navegador pode descartar a memória de vídeo; os traços continuam salvos.
    canvas.addEventListener('contextrestored', () => this.rebuild());
  }

  on(fn: (e: Event, msg?: string) => void): void { this.listeners.push(fn); }
  private emit(e: Event, msg?: string): void { for (const fn of this.listeners) fn(e, msg); }

  // ---- quadro ----

  /** `mask`: contorno do quadro na página, em frações do tamanho. */
  open(quadro: Quadro, mask: readonly number[] | null = null): void {
    const raster = new Raster(quadro.width, quadro.height);
    raster.sync(quadro.layers);
    this.raster?.dispose();
    this.raster = raster;
    this.quadro = quadro;
    this.mask = mask;
    this.live = this.erasing = null;
    this.past = []; this.future = [];
    this.fit();
    this.emit('conteudo');
  }

  rebuild(): void {
    this.raster.rebuild(this.quadro.layers);
    this.requestRender();
  }

  get activeLayer(): Layer {
    return this.quadro.layers.find((l) => l.id === this.quadro.activeLayerId) ?? this.quadro.layers[0];
  }

  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  get busy(): boolean { return this.live !== null || this.erasing !== null; }

  private setLayers(layers: readonly Layer[]): void {
    const active = layers.some((l) => l.id === this.quadro.activeLayerId)
      ? this.quadro.activeLayerId : layers[layers.length - 1].id;
    this.quadro = { ...this.quadro, layers, activeLayerId: active, updatedAt: Date.now() };
    this.raster.sync(layers);
    this.requestRender();
  }

  private remember(before: readonly Layer[]): void {
    this.past.push(before);
    if (this.past.length > MAX_UNDO) this.past.shift();
    this.future = [];
  }

  private commit(layers: readonly Layer[]): void {
    if (this.busy) return; // ex.: palma da mão no painel durante um traço
    this.remember(this.quadro.layers);
    this.setLayers(layers);
    this.emit('conteudo');
  }

  undo(): void { this.travel(this.past, this.future); }
  redo(): void { this.travel(this.future, this.past); }
  private travel(from: (readonly Layer[])[], to: (readonly Layer[])[]): void {
    if (this.busy) return;
    const target = from.pop();
    if (!target) return;
    to.push(this.quadro.layers);
    this.setLayers(target);
    this.emit('conteudo');
  }

  // ---- camadas ----

  selectLayer(id: string): void {
    if (this.busy) return;
    this.quadro = { ...this.quadro, activeLayerId: id };
    this.emit('conteudo');
  }

  addLayer(): void {
    const { layers } = this.quadro;
    let n = layers.length + 1;
    while (layers.some((l) => l.name === `Camada ${n}`)) n++;
    const layer = newLayer(`Camada ${n}`);
    const at = layers.indexOf(this.activeLayer) + 1;
    this.commit([...layers.slice(0, at), layer, ...layers.slice(at)]);
    this.selectLayer(layer.id);
  }

  removeLayer(): void {
    if (this.quadro.layers.length > 1) this.commit(this.quadro.layers.filter((l) => l !== this.activeLayer));
  }

  moveLayer(dir: 1 | -1): void {
    const layers = [...this.quadro.layers];
    const i = layers.indexOf(this.activeLayer), j = i + dir;
    if (j < 0 || j >= layers.length) return;
    [layers[i], layers[j]] = [layers[j], layers[i]];
    this.commit(layers);
  }

  patchLayer(id: string, patch: Partial<Pick<Layer, 'name' | 'visible' | 'opacity'>>): void {
    this.commit(this.quadro.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  /** Mostra a opacidade enquanto o controle é arrastado, sem criar histórico. */
  previewLayerOpacity(opacity: number): void {
    const id = this.activeLayer.id;
    this.render(this.quadro.layers.map((l) => (l.id === id ? { ...l, opacity } : l)));
  }

  // ---- ferramentas ----

  get settings(): ToolSettings { return this.tools.settings[this.tools.tool]; }
  setTool(tool: ToolId): void { this.tools.tool = tool; this.toolChanged(); }
  setColor(color: string): void { this.tools.color = color; this.toolChanged(); }
  setSettings(patch: Partial<ToolSettings>): void { Object.assign(this.settings, patch); this.toolChanged(); }
  private toolChanged(): void { saveToolState(this.tools); this.emit('ferramenta'); }

  // ---- desenhar (coordenadas da tela) ----

  begin(sx: number, sy: number, p: number, tool: ToolId = this.tools.tool): boolean {
    if (this.busy) return false;
    if (!this.activeLayer.visible) {
      this.emit('aviso', `A camada “${this.activeLayer.name}” está oculta. Mostre-a para desenhar nela.`);
      return false;
    }
    const [x, y] = this.view.toDoc(sx, sy);
    if (tool === 'borracha-traco') {
      this.erasing = { before: this.quadro.layers, x, y };
      this.eraseStrokes(x, y);
      return true;
    }
    const s = this.tools.settings[tool];
    const style: StrokeStyle = {
      tool: tool as BrushId, color: this.tools.color, size: s.size, opacity: s.opacity,
      pressure: s.pressure, seed: (Math.random() * 0x7fffffff) | 0,
    };
    this.live = { style, points: [], sx: x, sy: y, sp: p, smooth: s.smooth, rawX: x, rawY: y };
    this.raster.beginLive(style, this.activeLayer.id);
    this.push(x, y, p);
    return true;
  }

  extend(sx: number, sy: number, p: number, time: number): void {
    const [x, y] = this.view.toDoc(sx, sy);
    this.inputTime = time;
    if (this.erasing) { this.eraseStrokes(x, y); return; }
    const l = this.live;
    if (!l) return;
    l.rawX = x; l.rawY = y;
    const k = 1 - l.smooth * 0.92;
    l.sx += (x - l.sx) * k; l.sy += (y - l.sy) * k; l.sp += (p - l.sp) * k;
    // Pontos colados não acrescentam nada e engrossam a borda do traço.
    const n = l.points.length;
    if (Math.hypot(l.sx - l.points[n - 3], l.sy - l.points[n - 2]) * this.view.scale < 0.7) return;
    this.push(l.sx, l.sy, l.sp);
  }

  end(): void {
    if (this.erasing) {
      const { before } = this.erasing;
      this.erasing = null;
      if (before !== this.quadro.layers) { this.remember(before); this.emit('conteudo'); }
      return;
    }
    const l = this.live;
    if (!l) return;
    // O estabilizador anda atrás da mão: no fim, alcança o ponto onde ela parou.
    if (l.points.length > 3) this.push(l.rawX, l.rawY, l.sp);
    this.live = null;
    const points = new Float32Array(l.points);
    const stroke: Stroke = { ...l.style, id: newId(), points, bbox: strokeBounds(points, l.style) };
    const active = this.activeLayer;
    const strokes = [...active.strokes, stroke];
    this.raster.commitLive(stroke, strokes);
    this.commit(this.quadro.layers.map((x) => (x === active ? { ...x, strokes } : x)));
  }

  cancel(): void {
    if (this.erasing) { const { before } = this.erasing; this.erasing = null; this.setLayers(before); }
    if (this.live) { this.live = null; this.raster.cancelLive(); this.requestRender(); }
  }

  private push(x: number, y: number, p: number): void {
    this.live!.points.push(x, y, p);
    this.raster.addLive(x, y, p);
    this.requestRender();
  }

  private eraseStrokes(x: number, y: number): void {
    const e = this.erasing!;
    const radius = this.settings.size / 2;
    const layer = this.activeLayer;
    const strokes = layer.strokes.filter((s) => BRUSHES[s.tool].erase || !hits(s, e.x, e.y, x, y, radius));
    e.x = x; e.y = y;
    if (strokes.length !== layer.strokes.length) {
      this.setLayers(this.quadro.layers.map((l) => (l === layer ? { ...l, strokes } : l)));
    }
  }

  // ---- tela ----

  resize(w: number, h: number, dpr: number): void {
    const dx = (w - this.viewW) / 2, dy = (h - this.viewH) / 2;
    this.viewW = w; this.viewH = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (!this.quadro) return;
    if (this.view.fitted) this.fit();
    else { this.view.x += dx; this.view.y += dy; }
    this.render(); // já, para não piscar vazio
  }

  fit(): void {
    this.view.fit(this.quadro.width, this.quadro.height, this.viewW, this.viewH);
    this.viewChanged();
  }

  zoomBy(f: number, x = this.viewW / 2, y = this.viewH / 2): void {
    this.view.pinch(x, y, x, y, f, 0);
    this.viewChanged();
  }

  viewChanged(): void { this.requestRender(); this.emit('vista'); }

  requestRender(): void {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
      if (this.inputTime) {
        this.latency.push(performance.now() - this.inputTime);
        if (this.latency.length > 240) this.latency.shift();
        this.inputTime = 0;
      }
    });
  }

  /** Escurece o que fica fora do contorno; os traços de lá continuam guardados. */
  private drawMask(mask: readonly number[]): void {
    const { ctx } = this, { width, height } = this.quadro;
    const path = new Path2D();
    for (let i = 0; i < mask.length; i += 2) path.lineTo(mask[i] * width, mask[i + 1] * height);
    path.closePath();
    const outside = new Path2D();
    outside.rect(0, 0, width, height);
    outside.addPath(path);
    ctx.fillStyle = 'rgb(110 120 128 / .6)';
    ctx.fill(outside, 'evenodd');
    ctx.strokeStyle = '#15181b';
    ctx.lineWidth = 2 / this.view.scale;
    ctx.stroke(path);
  }

  private render(layers = this.quadro.layers): void {
    const { ctx, view, dpr } = this;
    this.raster.flushLive();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    view.apply(ctx, dpr);
    // Muito ampliado, mostra os pixels; reduzido, suaviza.
    ctx.imageSmoothingEnabled = view.scale * dpr < 4;
    ctx.imageSmoothingQuality = 'medium';
    this.raster.compose(ctx, layers);
    if (this.mask) this.drawMask(this.mask);
  }
}

/** O segmento (ax,ay)-(bx,by) da borracha encosta no traço? */
function hits(s: Stroke, ax: number, ay: number, bx: number, by: number, radius: number): boolean {
  const b = s.bbox;
  if (Math.max(ax, bx) + radius < b.x0 || Math.min(ax, bx) - radius > b.x1
    || Math.max(ay, by) + radius < b.y0 || Math.min(ay, by) - radius > b.y1) return false;
  const reach = radius + s.size / 2, p = s.points;
  if (p.length === 3) return pointToSegment(p[0], p[1], ax, ay, bx, by) <= reach;
  for (let i = 0; i + 5 < p.length; i += 3) {
    if (segmentDistance(ax, ay, bx, by, p[i], p[i + 1], p[i + 3], p[i + 4]) <= reach) return true;
  }
  return false;
}

function pointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function segmentDistance(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  const side = (ox: number, oy: number, px: number, py: number, qx: number, qy: number) => (px - ox) * (qy - oy) - (py - oy) * (qx - ox);
  const crosses = side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0
    && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
  return crosses ? 0 : Math.min(
    pointToSegment(cx, cy, ax, ay, bx, by), pointToSegment(dx, dy, ax, ay, bx, by),
    pointToSegment(ax, ay, cx, cy, dx, dy), pointToSegment(bx, by, cx, cy, dx, dy),
  );
}
