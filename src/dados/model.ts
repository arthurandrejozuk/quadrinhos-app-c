// Estrutura do conteúdo: Quadro > Camadas > Traços.
// Tudo aqui é tratado como imutável: editar = criar um novo array de camadas.
// Isso deixa o desfazer/refazer simples (guarda-se a referência antiga).

export type BrushId =
  | 'lapis' | 'caneta' | 'pena'
  | 'pincel' | 'aerografo' | 'giz'
  | 'borracha' | 'borracha-macia';

export type ToolId = BrushId | 'borracha-traco';

export interface Rect { x0: number; y0: number; x1: number; y1: number }

export interface StrokeStyle {
  tool: BrushId;
  color: string;
  size: number;
  opacity: number;
  /** Se a pressão altera tamanho/intensidade. */
  pressure: boolean;
  /** Semente da textura: o mesmo traço sai sempre igual, em qualquer escala. */
  seed: number;
}

export interface Stroke extends StrokeStyle {
  id: string;
  /** x, y, pressão, x, y, pressão… em unidades do quadro. */
  points: Float32Array;
  bbox: Rect;
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  strokes: readonly Stroke[];
}

export interface Quadro {
  formato: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  layers: readonly Layer[];
  activeLayerId: string;
  updatedAt: number;
}

// crypto.randomUUID só existe em HTTPS/localhost; no celular via rede local não há.
export const newId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export const newLayer = (name: string): Layer => ({
  id: newId(), name, visible: true, opacity: 1, strokes: [],
});

export function newQuadro(name: string, width: number, height: number): Quadro {
  const rascunho = newLayer('Rascunho');
  const arte = newLayer('Arte-final');
  return {
    formato: 1, id: newId(), name, width, height,
    layers: [rascunho, arte], activeLayerId: arte.id, updatedAt: Date.now(),
  };
}

export const unionRect = (a: Rect | null, b: Rect): Rect => a
  ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }
  : { ...b };

export const intersects = (a: Rect, b: Rect): boolean =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
