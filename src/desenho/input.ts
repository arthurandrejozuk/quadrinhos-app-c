import type { Editor } from './editor';
import { pinchView, type Point as Finger } from '../engine/view';

/** Um segundo dedo dentro deste prazo transforma o traço em gesto de zoom. */
const GESTURE_GRACE = 250;

export function bindInput(editor: Editor, cursor: HTMLElement): void {
  const el = editor.canvas;
  const fingers = new Map<number, Finger>();
  let drawing: { id: number; type: string; start: number } | null = null;
  let panning: { id: number; x: number; y: number } | null = null;
  let gesture: { start: number; moved: number; max: number } | null = null;
  let penSeen = false; // depois da primeira caneta, o dedo só move o papel
  let space = false;
  let sim = { x: 0, y: 0, t: 0, p: 0 };

  const at = (e: MouseEvent): Finger => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // Mouse e dedo não medem pressão: simula pela velocidade (rápido = fino).
  const pressure = (e: PointerEvent, first: boolean): number => {
    if (e.pointerType === 'pen') return Math.max(0.01, e.pressure);
    const { x, y } = at(e);
    if (first) { sim = { x, y, t: e.timeStamp, p: 0.25 }; return sim.p; }
    const dt = Math.max(1, e.timeStamp - sim.t), dist = Math.hypot(x - sim.x, y - sim.y);
    const target = Math.min(0.85, Math.max(0.2, 0.9 - (dist / dt) * 0.28));
    // Mistura por distância, para não depender da taxa de eventos do aparelho.
    sim = { x, y, t: e.timeStamp, p: sim.p + (target - sim.p) * (1 - Math.exp(-dist / 28)) };
    return sim.p;
  };

  const capture = (id: number) => { try { el.setPointerCapture(id); } catch { /* ponteiro já solto */ } };

  const startDrawing = (e: PointerEvent) => {
    const { x, y } = at(e);
    const penEraser = e.pointerType === 'pen' && (e.buttons & 32) !== 0;
    if (editor.begin(x, y, pressure(e, true), penEraser ? 'borracha' : undefined)) {
      drawing = { id: e.pointerId, type: e.pointerType, start: e.timeStamp };
    }
  };

  el.addEventListener('pointerdown', (e) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    e.preventDefault();
    capture(e.pointerId);
    if (e.pointerType === 'touch') {
      if (drawing && (drawing.type === 'pen' || e.timeStamp - drawing.start > GESTURE_GRACE)) return; // palma da mão
      fingers.set(e.pointerId, at(e));
      if (fingers.size === 1 && !penSeen) { startDrawing(e); return; }
      if (drawing) { editor.cancel(); drawing = null; }
      gesture ??= { start: e.timeStamp, moved: 0, max: 0 };
      gesture.max = Math.max(gesture.max, fingers.size);
      return;
    }
    if (e.pointerType === 'pen') {
      penSeen = true;
      if (drawing?.type === 'touch') { editor.cancel(); drawing = null; }
      fingers.clear(); gesture = null;
    }
    if (e.button === 1 || (space && e.button === 0)) {
      panning = { id: e.pointerId, ...at(e) };
      el.classList.add('movendo');
    } else if ((e.button === 0 || e.button === 5) && !drawing) startDrawing(e);
  });

  el.addEventListener('pointermove', (e) => {
    const pos = at(e);
    moveCursor(e, pos);
    if (drawing?.id === e.pointerId) {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, pos);
      const merged = e.getCoalescedEvents?.() ?? [];
      for (const c of merged.length ? merged : [e]) {
        const q = at(c);
        editor.extend(q.x, q.y, pressure(c, false), e.timeStamp);
      }
    } else if (panning?.id === e.pointerId) {
      editor.view.pan(pos.x - panning.x, pos.y - panning.y);
      panning = { id: e.pointerId, ...pos };
      editor.viewChanged();
    } else if (gesture && fingers.has(e.pointerId)) moveGesture(e.pointerId, pos);
  });

  const moveGesture = (id: number, pos: Finger) => {
    const before = [...fingers.values()].slice(0, 2);
    const old = fingers.get(id)!;
    gesture!.moved += Math.hypot(pos.x - old.x, pos.y - old.y);
    fingers.set(id, pos);
    const after = [...fingers.values()].slice(0, 2);
    if (after.length === 1) {
      if (penSeen && gesture!.max === 1) editor.view.pan(pos.x - old.x, pos.y - old.y);
    } else {
      pinchView(editor.view, before, after, true);
    }
    editor.viewChanged();
  };

  const release = (e: PointerEvent) => {
    const pos = at(e);
    const known = fingers.delete(e.pointerId);
    if (drawing?.id === e.pointerId) { drawing = null; editor.end(); }
    if (panning?.id === e.pointerId) { panning = null; el.classList.remove('movendo'); }
    if (gesture && known && fingers.size === 0) {
      const g = gesture;
      gesture = null;
      if (g.moved < 14 && e.timeStamp - g.start < 350 && e.type === 'pointerup') {
        if (g.max === 2) editor.undo();
        if (g.max === 3) editor.redo();
      } else if (g.max > 1) { editor.view.snapAngle(pos.x, pos.y); editor.viewChanged(); }
    }
  };
  el.addEventListener('pointerup', release);
  // Interrompido pelo sistema (ligação, notificação): mantém o que já foi traçado.
  el.addEventListener('pointercancel', release);

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (editor.busy) return;
    const { x, y } = at(e);
    const delta = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 33 : 1);
    if (e.shiftKey) { editor.view.pinch(x, y, x, y, 1, delta * 0.0012); editor.viewChanged(); }
    else editor.zoomBy(Math.exp(-delta * (e.ctrlKey ? 0.008 : 0.0015)), x, y);
  }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  // Contorno do tamanho real da ponta.
  const moveCursor = (e: PointerEvent, pos: Finger) => {
    const d = editor.settings.size * editor.view.scale;
    const show = e.pointerType !== 'touch' && d >= 6 && !panning && !space;
    cursor.hidden = !show;
    el.classList.toggle('com-ponta', show);
    if (show) {
      cursor.style.width = cursor.style.height = `${d}px`;
      cursor.style.transform = `translate(${pos.x - d / 2}px, ${pos.y - d / 2}px)`;
    }
  };
  el.addEventListener('pointerleave', () => { cursor.hidden = true; });

  const setSpace = (on: boolean) => { space = on; el.classList.toggle('mao', on); if (on) cursor.hidden = true; };
  addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !(e.target as HTMLElement).closest('button, input, select, dialog')) { e.preventDefault(); setSpace(true); }
  });
  addEventListener('keyup', (e) => { if (e.code === 'Space') setSpace(false); });
  addEventListener('blur', () => setSpace(false));
}
