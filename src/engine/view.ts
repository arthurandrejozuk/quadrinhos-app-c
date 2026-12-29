/** Posição, zoom e rotação do papel na tela: tela = t + escala · R(ângulo) · quadro. */
export class View {
  x = 0; y = 0; scale = 1; angle = 0;
  /** Enquanto verdadeiro, o papel se reajusta sozinho quando a tela muda. */
  fitted = true;

  toDoc(sx: number, sy: number): [number, number] {
    const dx = (sx - this.x) / this.scale, dy = (sy - this.y) / this.scale;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    return [dx * c + dy * s, -dx * s + dy * c];
  }

  toScreen(x: number, y: number): [number, number] {
    const c = Math.cos(this.angle) * this.scale, s = Math.sin(this.angle) * this.scale;
    return [this.x + x * c - y * s, this.y + x * s + y * c];
  }

  apply(ctx: CanvasRenderingContext2D, dpr: number): void {
    const c = Math.cos(this.angle) * this.scale * dpr, s = Math.sin(this.angle) * this.scale * dpr;
    ctx.setTransform(c, s, -s, c, this.x * dpr, this.y * dpr);
  }

  fit(docW: number, docH: number, viewW: number, viewH: number): void {
    const pad = Math.min(24, viewW * 0.04);
    this.scale = Math.max(0.02, Math.min((viewW - pad * 2) / docW, (viewH - pad * 2) / docH));
    this.angle = 0;
    this.x = (viewW - docW * this.scale) / 2;
    this.y = (viewH - docH * this.scale) / 2;
    this.fitted = true;
  }

  pan(dx: number, dy: number): void {
    this.x += dx; this.y += dy;
    this.fitted = false;
  }

  /** Leva o ponto do papel que estava em (fx, fy) para (tx, ty), com zoom e giro. */
  pinch(fx: number, fy: number, tx: number, ty: number, zoom: number, turn: number): void {
    const [px, py] = this.toDoc(fx, fy);
    this.scale = Math.min(32, Math.max(0.03, this.scale * zoom));
    this.angle += turn;
    const c = Math.cos(this.angle) * this.scale, s = Math.sin(this.angle) * this.scale;
    this.x = tx - (px * c - py * s);
    this.y = ty - (px * s + py * c);
    this.fitted = false;
  }

  /** Encaixa em 0/90/180/270° quando está quase reto. */
  snapAngle(cx: number, cy: number): void {
    const q = Math.PI / 2, near = Math.round(this.angle / q) * q;
    if (Math.abs(this.angle - near) < 0.08) this.pinch(cx, cy, cx, cy, 1, near - this.angle);
  }
}

export interface Point { x: number; y: number }

/** Aplica o movimento de dois dedos (usa os dois primeiros). */
export function pinchView(view: View, before: readonly Point[], after: readonly Point[], rotate: boolean): void {
  if (before.length < 2 || after.length < 2) return;
  const m = (f: readonly Point[]) => ({
    x: (f[0].x + f[1].x) / 2, y: (f[0].y + f[1].y) / 2,
    d: Math.max(1, Math.hypot(f[1].x - f[0].x, f[1].y - f[0].y)),
    a: Math.atan2(f[1].y - f[0].y, f[1].x - f[0].x),
  });
  const a = m(before), b = m(after);
  view.pinch(a.x, a.y, b.x, b.y, b.d / a.d, rotate ? Math.atan2(Math.sin(b.a - a.a), Math.cos(b.a - a.a)) : 0);
}
