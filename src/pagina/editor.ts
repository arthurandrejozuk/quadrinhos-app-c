import type { Quadro } from '../dados/model';
import { View, pinchView, type Point } from '../engine/view';
import {
  applyTemplate, boxFrom, contains, ELLIPSE, fitContent, newFrame, outline, rounded, tracePath,
  type Box, type Frame, type Pagina,
} from './modelo';
import { frameImage, paintFrame, type FrameImage } from './render';

export type PageTool = 'mover' | 'retangulo' | 'elipse' | 'livre';
type Event = 'conteudo' | 'vista' | 'aviso' | 'abrir';
type Drag =
  | { kind: 'mover'; frame: Frame; x: number; y: number; started: boolean }
  | { kind: 'alca'; frame: Frame; hx: number; hy: number }
  | { kind: 'forma'; x: number; y: number; box: Box | null }
  | { kind: 'livre'; pts: number[] }
  | { kind: 'pan'; at: Point };

const AZUL = '#17699a';
const MIN = 64;
const HANDLES: readonly Point[] = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => ({ x, y }))).filter((h) => h.x || h.y);

export class PageEditor {
  pagina!: Pagina;
  readonly view = new View();
  tool: PageTool = 'mover';
  selectedId: string | null = null;
  straighten = true;
  active = false;

  private viewW = 1; private viewH = 1; private dpr = 1;
  private past: Pagina[] = []; private future: Pagina[] = [];
  /** Estado antes do arraste em andamento. */
  private base: Pagina | null = null;
  private drag: Drag | null = null;
  private guides: { x?: number; y?: number }[] = [];
  private frame = 0;
  private readonly images = new Map<string, { img: FrameImage; of: Frame }>();
  private readonly quadros = new Map<string, Quadro>();
  private job = 0;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly listeners: ((e: Event, msg?: string) => void)[] = [];

  constructor(readonly canvas: HTMLCanvasElement, private readonly load: (id: string) => Promise<Quadro | undefined>) {
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('contextrestored', () => { this.dropImages(); void this.refreshImages(); });
    this.bind();
  }

  on(fn: (e: Event, msg?: string) => void): void { this.listeners.push(fn); }
  private emit(e: Event, msg?: string): void { for (const fn of this.listeners) fn(e, msg); }

  get selected(): Frame | null { return this.pagina.frames.find((f) => f.id === this.selectedId) ?? null; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  open(p: Pagina): void {
    this.dropImages();
    this.quadros.clear();
    this.pagina = p;
    this.past = []; this.future = []; this.base = this.drag = null;
    this.selectedId = null;
    this.tool = 'mover';
    this.fit();
    this.emit('conteudo');
    void this.refreshImages();
  }

  /** Troca a página sem passar pelo histórico (ex.: um quadro ganhou desenho). */
  replace(p: Pagina): void {
    this.pagina = p;
    this.past = []; this.future = [];
    this.emit('conteudo');
  }

  // ---- edição ----

  private preview(p: Pagina): void {
    this.base ??= this.pagina;
    this.pagina = p;
    this.requestRender();
  }

  private commit(p: Pagina): void {
    this.past.push(this.base ?? this.pagina);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.base = null;
    this.show({ ...p, updatedAt: Date.now() });
  }

  private show(p: Pagina): void {
    this.pagina = p;
    if (!this.selected) this.selectedId = null;
    this.requestRender();
    this.emit('conteudo');
    void this.refreshImages();
  }

  undo(): void { this.travel(this.past, this.future); }
  redo(): void { this.travel(this.future, this.past); }
  private travel(from: Pagina[], to: Pagina[]): void {
    if (this.drag || this.base) return;
    const p = from.pop();
    if (!p) return;
    to.push(this.pagina);
    this.show(p);
  }

  setTool(tool: PageTool): void { this.tool = tool; this.requestRender(); this.emit('conteudo'); }
  select(id: string | null): void { this.selectedId = id; this.requestRender(); this.emit('conteudo'); }

  setLayout(id: string): void {
    const before = this.pagina.frames.filter((f) => f.quadroId).length;
    const next = applyTemplate(this.pagina, id);
    const lost = before - next.frames.filter((f) => f.quadroId).length;
    this.commit(next);
    if (lost > 0) this.emit('aviso', `${lost === 1 ? '1 desenho não coube e foi' : `${lost} desenhos não couberam e foram`} para Quadros avulsos. Desfazer traz de volta.`);
  }

  /** Margem, calha e contorno. Com um layout pronto em uso, ele se reajusta. */
  setSpacing(patch: Partial<Pick<Pagina, 'margin' | 'gutter' | 'border'>>, done: boolean): void {
    let p = { ...this.pagina, ...patch };
    if (p.layout && !('border' in patch)) p = applyTemplate(p, p.layout);
    if (done) this.commit(p); else this.preview(p);
  }

  private patch(id: string, patch: Partial<Frame>): Pagina {
    return { ...this.pagina, layout: null, frames: this.pagina.frames.map((f) => (f.id === id ? { ...f, ...patch } : f)) };
  }

  fitSelected(mode: 'preencher' | 'caber'): void {
    const f = this.selected;
    if (f?.quadroId) this.commit(this.patch(f.id, fitContent(f, mode)));
  }

  attach(q: { id: string; width: number; height: number }): void {
    const f = this.selected;
    if (f) this.commit(this.patch(f.id, fitContent({ ...f, quadroId: q.id, qw: q.width, qh: q.height }, 'preencher')));
  }

  reorder(dir: 1 | -1): void {
    const frames = [...this.pagina.frames], i = frames.findIndex((f) => f.id === this.selectedId), j = i + dir;
    if (i < 0 || j < 0 || j >= frames.length) return;
    [frames[i], frames[j]] = [frames[j], frames[i]];
    this.commit({ ...this.pagina, layout: null, frames });
  }

  remove(): void {
    const f = this.selected;
    if (!f) return;
    this.commit({ ...this.pagina, layout: null, frames: this.pagina.frames.filter((x) => x !== f) });
    this.emit('aviso', f.quadroId ? 'Quadro retirado da página. O desenho continua em Quadros avulsos.' : 'Quadro retirado da página.');
  }

  nudge(dx: number, dy: number): void {
    const f = this.selected;
    if (f) this.commit(this.patch(f.id, { x: f.x + dx, y: f.y + dy }));
  }

  private create(b: Box): void {
    const f = newFrame(rounded(b));
    this.tool = 'mover';
    this.selectedId = f.id;
    this.commit({ ...this.pagina, layout: null, frames: [...this.pagina.frames, f] });
  }

  // ---- imagens dos quadros ----

  forget(quadroId: string): void {
    this.quadros.delete(quadroId);
    for (const [id, e] of this.images) if (e.of.quadroId === quadroId) this.images.delete(id);
  }

  private dropImages(): void { this.job++; this.images.clear(); }

  /** Gera, uma por vez, as imagens que faltam ou mudaram. */
  async refreshImages(): Promise<void> {
    const job = ++this.job;
    const alive = new Set(this.pagina.frames.map((f) => f.id));
    for (const id of this.images.keys()) if (!alive.has(id)) this.images.delete(id);
    for (const f of this.pagina.frames) {
      if (!f.quadroId) { this.images.delete(f.id); continue; }
      const had = this.images.get(f.id)?.of;
      if (had && had.quadroId === f.quadroId && had.w === f.w && had.h === f.h && had.s === f.s && had.dx === f.dx && had.dy === f.dy) continue;
      try {
        let q = this.quadros.get(f.quadroId);
        if (!q) {
          q = await this.load(f.quadroId);
          if (job !== this.job) return;
          if (!q) continue;
          this.quadros.set(f.quadroId, q);
        }
        await new Promise((r) => setTimeout(r)); // deixa a tela responder entre um e outro
        if (job !== this.job) return;
        const fit = Math.min(this.viewW / this.pagina.width, this.viewH / this.pagina.height) * this.dpr;
        this.images.set(f.id, { img: frameImage(q, f, Math.min(1, Math.max(0.5, fit))), of: f });
        this.requestRender();
      } catch (err) {
        console.error(err);
        this.emit('aviso', 'Não foi possível mostrar um dos desenhos.');
      }
    }
  }

  thumbnail(): string {
    const { width, height } = this.pagina;
    const s = Math.min(1, 240 / Math.max(width, height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(width * s));
    c.height = Math.max(1, Math.round(height * s));
    const ctx = c.getContext('2d')!;
    ctx.scale(s, s);
    ctx.imageSmoothingQuality = 'high';
    this.paint(ctx, Math.max(this.pagina.border, 1 / s));
    return c.toDataURL('image/jpeg', 0.8);
  }

  // ---- tela ----

  resize(w: number, h: number, dpr: number): void {
    const dx = (w - this.viewW) / 2, dy = (h - this.viewH) / 2;
    this.viewW = w; this.viewH = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (!this.pagina) return;
    if (this.view.fitted) this.fit(); else { this.view.x += dx; this.view.y += dy; }
    this.render();
  }

  fit(): void {
    this.view.fit(this.pagina.width, this.pagina.height, this.viewW, this.viewH);
    this.viewChanged();
  }
  zoomBy(f: number, x = this.viewW / 2, y = this.viewH / 2): void {
    this.view.pinch(x, y, x, y, f, 0);
    this.viewChanged();
  }
  viewChanged(): void { this.requestRender(); this.emit('vista'); }

  requestRender(): void {
    this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.render(); });
  }

  private paint(ctx: CanvasRenderingContext2D, border: number): void {
    const { pagina: p } = this;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, p.width, p.height);
    for (const f of p.frames) paintFrame(ctx, f, this.images.get(f.id)?.img ?? null, border, '#eaf4fb');
  }

  private render(): void {
    if (!this.pagina || !this.active) return;
    const { ctx, view, dpr, pagina: p } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    view.apply(ctx, dpr);
    ctx.imageSmoothingQuality = 'medium';
    this.paint(ctx, p.border);
    const px = 1 / view.scale; // um pixel de tela, em unidades da página

    ctx.strokeStyle = AZUL;
    ctx.lineWidth = px;
    ctx.setLineDash([5 * px, 5 * px]);
    ctx.globalAlpha = 0.45;
    ctx.strokeRect(p.margin, p.margin, p.width - p.margin * 2, p.height - p.margin * 2);
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    for (const g of this.guides) {
      if (g.x !== undefined) { ctx.moveTo(g.x, 0); ctx.lineTo(g.x, p.height); }
      if (g.y !== undefined) { ctx.moveTo(0, g.y); ctx.lineTo(p.width, g.y); }
    }
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    p.frames.forEach((f, i) => {
      const r = 11 * px, on = f.id === this.selectedId;
      const [x, y] = badge(f, r);
      ctx.fillStyle = on ? AZUL : 'rgb(27 32 36 / .72)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${12 * px}px system-ui, sans-serif`;
      ctx.fillText(String(i + 1), x, y + 0.5 * px);
    });

    const d = this.drag;
    ctx.lineWidth = 2 * px;
    if (d?.kind === 'forma' && d.box) { ctx.beginPath(); tracePath(ctx, d.box); ctx.fillStyle = 'rgb(23 105 154 / .12)'; ctx.fill(); ctx.stroke(); }
    if (d?.kind === 'livre') {
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < d.pts.length; i += 2) ctx.lineTo(d.pts[i], d.pts[i + 1]);
      ctx.stroke();
      ctx.setLineDash([4 * px, 6 * px]);
      ctx.beginPath();
      ctx.moveTo(d.pts[d.pts.length - 2], d.pts[d.pts.length - 1]);
      ctx.lineTo(d.pts[0], d.pts[1]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const s = this.selected;
    if (!s || this.tool !== 'mover') return;
    ctx.beginPath(); tracePath(ctx, s); ctx.stroke();
    if (s.shape) { ctx.lineWidth = px; ctx.strokeRect(s.x, s.y, s.w, s.h); }
    ctx.lineWidth = 1.5 * px;
    ctx.fillStyle = '#ffffff';
    for (const h of HANDLES) {
      const x = s.x + (s.w * (h.x + 1)) / 2, y = s.y + (s.h * (h.y + 1)) / 2;
      ctx.beginPath(); ctx.rect(x - 4.5 * px, y - 4.5 * px, 9 * px, 9 * px); ctx.fill(); ctx.stroke();
    }
  }

  // ---- encaixe nas margens e calhas ----

  /** Quanto somar a `value` para encostar numa linha próxima. */
  private snap(axis: 'x' | 'y', value: number, side: 'inicio' | 'fim', skip: string | null, free: boolean): number {
    if (free) return 0;
    const p = this.pagina, len = axis === 'x' ? 'w' : 'h';
    const end = axis === 'x' ? p.width : p.height;
    const lines = side === 'inicio' ? [0, p.margin] : [end, end - p.margin];
    for (const f of p.frames) {
      if (f.id === skip) continue;
      const a = f[axis], b = a + f[len];
      if (side === 'inicio') lines.push(a, b + p.gutter); else lines.push(b, a - p.gutter);
    }
    let best = Infinity;
    for (const l of lines) if (Math.abs(l - value) < Math.abs(best)) best = l - value;
    if (Math.abs(best) * this.view.scale > 8) return 0;
    this.guides.push({ [axis]: value + best });
    return best;
  }

  private snapMove(axis: 'x' | 'y', at: number, size: number, skip: string, free: boolean): number {
    const n = this.guides.length;
    const a = this.snap(axis, at, 'inicio', skip, free), hasA = this.guides.length > n;
    const b = this.snap(axis, at + size, 'fim', skip, free), hasB = this.guides.length > n + (hasA ? 1 : 0);
    if (hasA && hasB && a !== b) {
      const useA = Math.abs(a) <= Math.abs(b);
      this.guides.splice(useA ? n + 1 : n, 1);
      return useA ? a : b;
    }
    return hasA ? a : b;
  }

  // ---- ponteiro ----

  private bind(): void {
    const el = this.canvas;
    const fingers = new Map<number, Point>();
    let owner: number | null = null;
    let gesture: { start: number; moved: number; max: number } | null = null;
    let lastTap = { id: '', t: 0 };
    let down = { x: 0, y: 0 };
    let space = false;

    const at = (e: MouseEvent): Point => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const abort = () => {
      this.drag = null; this.guides = []; owner = null;
      if (this.base) { this.pagina = this.base; this.base = null; }
      this.requestRender();
    };

    el.addEventListener('pointerdown', (e) => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      e.preventDefault();
      const pos = at(e);
      if (e.pointerType === 'touch') {
        fingers.set(e.pointerId, pos);
        if (fingers.size > 1) {
          abort();
          gesture ??= { start: e.timeStamp, moved: 0, max: 0 };
          gesture.max = Math.max(gesture.max, fingers.size);
        }
        if (gesture) return;
      }
      if (owner !== null || e.button > 1) return;
      try { el.setPointerCapture(e.pointerId); } catch { /* ponteiro já solto */ }
      owner = e.pointerId;
      down = pos;
      if (e.button === 1 || space) { this.drag = { kind: 'pan', at: pos }; return; }
      this.start(pos, e.pointerType === 'mouse' ? 9 : 22, e.altKey);
    });

    el.addEventListener('pointermove', (e) => {
      const pos = at(e);
      if (gesture && fingers.has(e.pointerId)) {
        const before = [...fingers.values()];
        const old = fingers.get(e.pointerId)!;
        gesture.moved += Math.hypot(pos.x - old.x, pos.y - old.y);
        fingers.set(e.pointerId, pos);
        pinchView(this.view, before, [...fingers.values()], false);
        this.viewChanged();
      } else if (owner === e.pointerId) this.move(pos, down, e.altKey);
      else if (owner === null) el.style.cursor = space ? 'grab' : this.cursorAt(pos);
    });

    const release = (e: PointerEvent) => {
      const known = fingers.delete(e.pointerId);
      if (gesture) {
        if (!known || fingers.size) return;
        const g = gesture;
        gesture = null;
        if (g.moved < 14 && e.timeStamp - g.start < 350 && e.type === 'pointerup') {
          if (g.max === 2) this.undo();
          if (g.max === 3) this.redo();
        }
        return;
      }
      if (owner !== e.pointerId) return;
      owner = null;
      if (e.type === 'pointercancel') { abort(); return; }
      const d = this.drag, pos = at(e);
      this.finish();
      const tapped = d?.kind === 'mover' && !d.started && Math.hypot(pos.x - down.x, pos.y - down.y) < 6 ? d.frame.id : '';
      if (tapped && tapped === lastTap.id && e.timeStamp - lastTap.t < 420) { lastTap = { id: '', t: 0 }; this.emit('abrir'); }
      else lastTap = { id: tapped, t: e.timeStamp };
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.drag) return;
      const { x, y } = at(e);
      this.zoomBy(Math.exp(-(e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 33 : 1) * (e.ctrlKey ? 0.008 : 0.0015)), x, y);
    }, { passive: false });
    addEventListener('keydown', (e) => {
      if (this.active && e.code === 'Space' && !(e.target as HTMLElement).closest('button, input, select, dialog')) { e.preventDefault(); space = true; el.style.cursor = 'grab'; }
    });
    addEventListener('keyup', (e) => { if (e.code === 'Space') space = false; });
    addEventListener('blur', () => { space = false; });
  }

  private handleAt(pos: Point, reach: number): Point | null {
    const s = this.selected;
    if (!s || this.tool !== 'mover') return null;
    let best: Point | null = null, min = reach;
    for (const h of HANDLES) {
      const [x, y] = this.view.toScreen(s.x + (s.w * (h.x + 1)) / 2, s.y + (s.h * (h.y + 1)) / 2);
      const d = Math.hypot(x - pos.x, y - pos.y);
      if (d < min) { min = d; best = h; }
    }
    return best;
  }

  private frameAt(pos: Point): Frame | null {
    const [x, y] = this.view.toDoc(pos.x, pos.y);
    // O selecionado tem prioridade quando há quadros sobrepostos.
    if (this.selected && contains(this.selected, x, y)) return this.selected;
    return [...this.pagina.frames].reverse().find((f) => contains(f, x, y)) ?? null;
  }

  private cursorAt(pos: Point): string {
    if (this.tool !== 'mover') return 'crosshair';
    const h = this.handleAt(pos, 9);
    if (h) return !h.x ? 'ns-resize' : !h.y ? 'ew-resize' : h.x === h.y ? 'nwse-resize' : 'nesw-resize';
    return this.frameAt(pos) ? 'move' : 'default';
  }

  private start(pos: Point, reach: number, free: boolean): void {
    let [x, y] = this.view.toDoc(pos.x, pos.y);
    if (this.tool === 'livre') { this.drag = { kind: 'livre', pts: [x, y] }; return; }
    if (this.tool !== 'mover') {
      // O primeiro canto pode ser início ou fim: encaixa no que estiver mais perto.
      x += this.snapMove('x', x, 0, '', free);
      y += this.snapMove('y', y, 0, '', free);
      this.drag = { kind: 'forma', x, y, box: null };
      this.requestRender();
      return;
    }
    const h = this.handleAt(pos, reach);
    if (h) { this.drag = { kind: 'alca', frame: this.selected!, hx: h.x, hy: h.y }; return; }
    const f = this.frameAt(pos);
    if ((f?.id ?? null) !== this.selectedId) this.select(f?.id ?? null);
    this.drag = f ? { kind: 'mover', frame: f, x, y, started: false } : { kind: 'pan', at: pos };
  }

  private move(pos: Point, down: Point, free: boolean): void {
    const d = this.drag;
    if (!d) return;
    const [x, y] = this.view.toDoc(pos.x, pos.y);
    this.guides = [];
    if (d.kind === 'pan') {
      this.view.pan(pos.x - d.at.x, pos.y - d.at.y);
      d.at = pos;
      this.viewChanged();
      return;
    }
    if (d.kind === 'livre') {
      const n = d.pts.length;
      if (Math.hypot(x - d.pts[n - 2], y - d.pts[n - 1]) * this.view.scale > 2) d.pts.push(x, y);
    } else if (d.kind === 'forma') {
      const ex = x + this.snap('x', x, x < d.x ? 'inicio' : 'fim', null, free);
      const ey = y + this.snap('y', y, y < d.y ? 'inicio' : 'fim', null, free);
      d.box = {
        x: Math.min(d.x, ex), y: Math.min(d.y, ey), w: Math.abs(ex - d.x), h: Math.abs(ey - d.y),
        shape: this.tool === 'elipse' ? ELLIPSE : null,
      };
    } else if (d.kind === 'mover') {
      if (!d.started && Math.hypot(pos.x - down.x, pos.y - down.y) < 5) return;
      d.started = true;
      const f = d.frame, p = this.pagina, keep = MIN / 2;
      let nx = f.x + x - d.x, ny = f.y + y - d.y;
      nx += this.snapMove('x', nx, f.w, f.id, free);
      ny += this.snapMove('y', ny, f.h, f.id, free);
      // Sempre sobra um pedaço dentro da página para pegar de volta.
      nx = Math.round(Math.min(p.width - keep, Math.max(keep - f.w, nx)));
      ny = Math.round(Math.min(p.height - keep, Math.max(keep - f.h, ny)));
      this.preview(this.patch(f.id, { x: nx, y: ny }));
      return;
    } else {
      const f = d.frame;
      let x0 = f.x, y0 = f.y, x1 = f.x + f.w, y1 = f.y + f.h;
      if (d.hx < 0) x0 = Math.min(x1 - MIN, x + this.snap('x', x, 'inicio', f.id, free));
      if (d.hx > 0) x1 = Math.max(x0 + MIN, x + this.snap('x', x, 'fim', f.id, free));
      if (d.hy < 0) y0 = Math.min(y1 - MIN, y + this.snap('y', y, 'inicio', f.id, free));
      if (d.hy > 0) y1 = Math.max(y0 + MIN, y + this.snap('y', y, 'fim', f.id, free));
      const b = rounded({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, shape: f.shape });
      // O desenho fica parado na página; a janela é que cresce ou diminui.
      const content = f.quadroId ? { dx: f.dx + f.x - b.x, dy: f.dy + f.y - b.y } : { qw: b.w, qh: b.h };
      this.preview(this.patch(f.id, { ...b, ...content }));
      return;
    }
    this.requestRender();
  }

  private finish(): void {
    const d = this.drag;
    this.drag = null;
    this.guides = [];
    this.requestRender();
    if (!d) return;
    if (d.kind === 'mover' || d.kind === 'alca') { if (this.base) this.commit(this.pagina); return; }
    if (d.kind === 'forma') {
      if (d.box && d.box.w >= MIN && d.box.h >= MIN) this.create(d.box);
      else this.emit('aviso', 'Arraste na página para definir o tamanho do quadro.');
    }
    if (d.kind === 'livre') {
      const poly = outline(d.pts, this.straighten);
      const b = poly && boxFrom(poly);
      if (b && b.w >= MIN && b.h >= MIN) this.create(b);
      else this.emit('aviso', 'Desenhe o contorno dando a volta no quadro, como se o cercasse.');
    }
  }
}

/** Posição do número: canto superior esquerdo, puxado para dentro do contorno. */
function badge(f: Frame, r: number): [number, number] {
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  for (let t = 0; t < 1; t += 0.1) {
    const x = f.x + r * 1.6 + (cx - f.x - r * 1.6) * t, y = f.y + r * 1.6 + (cy - f.y - r * 1.6) * t;
    if (contains(f, x - r, y - r) && contains(f, x + r, y + r)) return [x, y];
  }
  return [cx, cy];
}
