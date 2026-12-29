import { unionRect, type Rect, type StrokeStyle } from '../dados/model';
import { BRUSHES, TIP_VARIANTS, getTip, hash, type BrushSpec } from './brushes';

/**
 * Transforma pontos em pixels, um ponto por vez.
 * O traço ao vivo e o redesenho (desfazer, abrir, exportar em 2x) passam por
 * esta mesma classe, então o resultado é o mesmo nos dois casos.
 */
export class StrokePainter {
  private readonly spec: BrushSpec;
  private readonly color: string;
  private count = 0;
  private px = 0; private py = 0; private pp = 0; // último ponto recebido
  private mx = 0; private my = 0; private mp = 0; // até onde já foi pintado
  private nextDab = 0;
  private dabs = 0;
  private dirty: Rect | null = null;

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly style: StrokeStyle,
    private readonly scale: number,
  ) {
    this.spec = BRUSHES[style.tool];
    this.color = this.spec.erase ? '#000000' : style.color;
  }

  add(x: number, y: number, p: number): void {
    if (this.count++ === 0) {
      this.px = this.mx = x; this.py = this.my = y; this.pp = this.mp = p;
      if (this.spec.kind === 'linha') this.dot(x, y, p);
      else { this.dab(x, y, p); this.nextDab = this.spacing(p); }
      return;
    }
    // Curva pelos pontos médios: suaviza sem precisar conhecer o ponto seguinte.
    const nx = (this.px + x) / 2, ny = (this.py + y) / 2, np = (this.pp + p) / 2;
    this.curve(this.px, this.py, this.pp, nx, ny, np);
    this.mx = nx; this.my = ny; this.mp = np;
    this.px = x; this.py = y; this.pp = p;
  }

  finish(): void {
    if (this.count > 1) this.curve(this.px, this.py, this.pp, this.px, this.py, this.pp);
  }

  /** Área alterada desde a última chamada. */
  takeDirty(): Rect | null {
    const d = this.dirty;
    this.dirty = null;
    return d;
  }

  private width(p: number): number {
    const { size, pressure } = this.style;
    return pressure ? size * (this.spec.minSize + (1 - this.spec.minSize) * p) : size;
  }

  private spacing(p: number): number {
    return Math.max(0.35, this.width(p) * this.spec.spacing);
  }

  private touch(x: number, y: number, r: number): void {
    const m = r + 1.5;
    this.dirty = unionRect(this.dirty, { x0: x - m, y0: y - m, x1: x + m, y1: y + m });
  }

  private curve(cx: number, cy: number, cp: number, bx: number, by: number, bp: number): void {
    const { mx: ax, my: ay, mp: ap } = this;
    const len = Math.hypot(cx - ax, cy - ay) + Math.hypot(bx - cx, by - cy);
    if (len < 1e-4) return;
    const isLine = this.spec.kind === 'linha';

    if (isLine) {
      const { ctx, scale } = this;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = this.color;
      ctx.lineCap = ctx.lineJoin = 'round';
      const w = Math.max(this.width(ap), this.width(cp), this.width(bp));
      this.touch(ax, ay, w / 2); this.touch(cx, cy, w / 2); this.touch(bx, by, w / 2);
      if (this.width(ap) === this.width(bp) && this.width(ap) === this.width(cp)) {
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo(cx, cy, bx, by);
        ctx.stroke();
        return;
      }
    }

    const steps = Math.max(1, Math.ceil(len / 2));
    let sx = ax, sy = ay, sp = ap;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, k = 1 - t;
      const qx = k * k * ax + 2 * k * t * cx + t * t * bx;
      const qy = k * k * ay + 2 * k * t * cy + t * t * by;
      const qp = k * k * ap + 2 * k * t * cp + t * t * bp;
      if (isLine) {
        this.ctx.lineWidth = this.width((sp + qp) / 2);
        this.ctx.beginPath();
        this.ctx.moveTo(sx, sy);
        this.ctx.lineTo(qx, qy);
        this.ctx.stroke();
      } else {
        const d = Math.hypot(qx - sx, qy - sy);
        let pos = this.nextDab;
        while (pos <= d && d > 0) {
          const f = pos / d;
          const p = sp + (qp - sp) * f;
          this.dab(sx + (qx - sx) * f, sy + (qy - sy) * f, p);
          pos += this.spacing(p);
        }
        this.nextDab = pos - d;
      }
      sx = qx; sy = qy; sp = qp;
    }
  }

  private dot(x: number, y: number, p: number): void {
    const { ctx, scale } = this;
    const r = this.width(p) / 2;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    this.touch(x, y, r);
  }

  private dab(x: number, y: number, p: number): void {
    const { ctx, scale, spec, style } = this;
    const n = this.dabs++;
    const w = this.width(p), r = w / 2;
    if (spec.jitter) {
      x += (hash(style.seed, n * 4) - 0.5) * 2 * spec.jitter * w;
      y += (hash(style.seed, n * 4 + 1) - 0.5) * 2 * spec.jitter * w;
    }
    const variant = Math.floor(hash(style.seed, n * 4 + 2) * TIP_VARIANTS);
    const angle = spec.tip === 'giz' ? hash(style.seed, n * 4 + 3) * Math.PI * 2 : 0;
    const cos = Math.cos(angle) * scale, sin = Math.sin(angle) * scale;
    ctx.setTransform(cos, sin, -sin, cos, x * scale, y * scale);
    ctx.globalAlpha = spec.flow * (style.pressure && spec.flowByPressure ? 0.15 + 0.85 * p : 1);
    ctx.drawImage(getTip(spec.tip, this.color, style.size * scale, variant), -r, -r, w, w);
    this.touch(x, y, r);
  }
}

export function strokeBounds(points: ArrayLike<number>, style: StrokeStyle): Rect {
  const m = style.size * (0.5 + BRUSHES[style.tool].jitter) + 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    x0 = Math.min(x0, points[i]); x1 = Math.max(x1, points[i]);
    y0 = Math.min(y0, points[i + 1]); y1 = Math.max(y1, points[i + 1]);
  }
  return { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
}
