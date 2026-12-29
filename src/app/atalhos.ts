import { MAX_SIZE } from '../desenho/painel';
import { TOOLS } from '../desenho/tools';
import { FERRAMENTAS_PAGINA } from '../pagina/painel';
import { ativo, editor, estado, numero, page } from './estado';
import { toggleMeter } from './medidor';
import { desenharQuadro, irPara } from './navegacao';
import { folha, recolher } from './paineis';
import { $ } from '../ui/dom';

addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (document.querySelector('dialog[open]') || target.matches('input:not([type=range]):not([type=checkbox]), select')) return;
  const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && key === 'z') { e.preventDefault(); if (e.shiftKey) ativo().redo(); else ativo().undo(); }
  else if (ctrl && key === 'y') { e.preventDefault(); ativo().redo(); }
  else if (ctrl || e.altKey) return;
  else if (key === '0') ativo().fit();
  else if (key === 'h') recolher();
  else if (key === 'i') $(estado.tela === 'pagina' ? 'ver-desenhos' : 'ver-inserir').click();
  else if (key === 'escape' && document.body.dataset.folha) folha(null);
  else if (estado.tela === 'pagina') pageKey(e, key, target);
  else if (key === '[' || key === ']') {
    const s = editor.settings.size, step = Math.max(1, Math.round(s * 0.12));
    editor.setSettings({ size: Math.min(MAX_SIZE, Math.max(1, s + (key === ']' ? step : -step))) });
  } else if (key === 'm') toggleMeter();
  else if (/^[1-9]$/.test(key) && TOOLS[+key - 1]) editor.setTool(TOOLS[+key - 1].id);
});

function pageKey(e: KeyboardEvent, key: string, target: HTMLElement): void {
  const tool = FERRAMENTAS_PAGINA.find((t) => t[2].toLowerCase() === key);
  const step = e.shiftKey ? 20 : 2;
  if (key === 'pageup' && numero() > 1) void irPara(numero() - 2);
  else if (key === 'pagedown' && numero() < estado.hq.paginas.length) void irPara(numero());
  else if (tool) page.setTool(tool[0]);
  else if (key === 'escape') { page.setTool('mover'); page.select(null); }
  else if (target.matches('button, input') || !page.selected) return;
  else if (key === 'enter') void desenharQuadro(page.selected.id);
  else if (key === 'delete' || key === 'backspace') page.remove();
  else if (key.startsWith('arrow')) {
    e.preventDefault();
    page.nudge(key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0, key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0);
  }
}
