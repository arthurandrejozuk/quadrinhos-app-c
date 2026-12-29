import type { ToolId } from '../dados/model';

export interface ToolSettings { size: number; opacity: number; smooth: number; pressure: boolean }
export interface ToolInfo { id: ToolId; name: string; label: string; group: 'traco' | 'pincel' | 'borracha'; defaults: ToolSettings }

const t = (id: ToolId, name: string, label: string, group: ToolInfo['group'], size: number, opacity: number, smooth: number, pressure: boolean): ToolInfo =>
  ({ id, name, label, group, defaults: { size, opacity, smooth, pressure } });

export const TOOLS: readonly ToolInfo[] = [
  t('lapis', 'Lápis grafite', 'Lápis', 'traco', 7, 0.9, 0.1, true),
  t('caneta', 'Caneta técnica', 'Caneta', 'traco', 5, 1, 0.3, false),
  t('pena', 'Pena nanquim', 'Pena', 'traco', 14, 1, 0.4, true),
  t('pincel', 'Pincel redondo', 'Pincel', 'pincel', 36, 1, 0.2, true),
  t('aerografo', 'Aerógrafo', 'Aerógrafo', 'pincel', 120, 0.7, 0.1, true),
  t('giz', 'Giz', 'Giz', 'pincel', 40, 1, 0.1, true),
  t('borracha', 'Borracha dura', 'Dura', 'borracha', 30, 1, 0.1, false),
  t('borracha-macia', 'Borracha macia', 'Macia', 'borracha', 80, 0.8, 0.1, true),
  t('borracha-traco', 'Borracha de traço', 'De traço', 'borracha', 16, 1, 0, false),
];

const KEY = 'quadrinhos.ferramentas';
export interface ToolState { tool: ToolId; color: string; settings: Record<ToolId, ToolSettings> }

export function loadToolState(): ToolState {
  const state: ToolState = {
    tool: 'pena', color: '#15181b',
    settings: Object.fromEntries(TOOLS.map((x) => [x.id, { ...x.defaults }])) as ToolState['settings'],
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ToolState> | null;
    if (saved) {
      if (TOOLS.some((x) => x.id === saved.tool)) state.tool = saved.tool!;
      if (/^#[0-9a-f]{6}$/i.test(saved.color ?? '')) state.color = saved.color!;
      for (const x of TOOLS) Object.assign(state.settings[x.id], saved.settings?.[x.id]);
    }
  } catch { /* preferências ilegíveis: fica com o padrão */ }
  return state;
}

export function saveToolState(s: ToolState): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* só preferências */ }
}
