import { estado, numero, page } from '../app/estado';
import { showHistory } from '../app/paineis';
import { $, input } from '../ui/dom';
import { icon } from '../ui/icons';
import type { PageTool } from './editor';
import { slots, TEMPLATES } from './modelo';

/** Ferramenta, nome, tecla de atalho e dica. */
export const FERRAMENTAS_PAGINA: [PageTool, string, string, string][] = [
  ['mover', 'Selecionar', 'V', 'Toque num quadro para selecionar. Arraste para mover e puxe as alças para mudar o tamanho.'],
  ['retangulo', 'Retângulo', 'R', 'Arraste na página para criar um quadro do tamanho que quiser.'],
  ['elipse', 'Elipse', 'E', 'Arraste na página para criar um quadro oval.'],
  ['livre', 'À mão', 'L', 'Desenhe o contorno do quadro com um traço só, em qualquer formato.'],
];
const pageButtons = new Map<PageTool, HTMLButtonElement>();
for (const [id, nome, tecla] of FERRAMENTAS_PAGINA) {
  const b = document.createElement('button');
  b.innerHTML = `${icon(id)}<span>${nome}</span>`;
  b.title = `${nome} (${tecla})`;
  b.onclick = () => page.setTool(id);
  $('ferramentas-pagina').append(b);
  pageButtons.set(id, b);
}

for (const t of TEMPLATES) {
  const b = document.createElement('button');
  const shapes = slots(t, 68, 100, 2, 5).map((s) => {
    const pts = s.shape ?? [0, 0, 1, 0, 1, 1, 0, 1];
    const at: string[] = [];
    for (let i = 0; i < pts.length; i += 2) at.push(`${s.x + pts[i] * s.w},${s.y + pts[i + 1] * s.h}`);
    return `<polygon points="${at.join(' ')}"/>`;
  });
  b.innerHTML = `<svg viewBox="0 0 68 100" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">${shapes.join('')}</svg><span>${t.name}</span>`;
  b.dataset.id = t.id;
  b.onclick = () => page.setLayout(t.id);
  $('layouts').append(b);
}

for (const [id, key] of [['calha', 'gutter'], ['margem', 'margin'], ['borda', 'border']] as const) {
  const read = (e: Event) => +(e.target as HTMLInputElement).value;
  input(id).oninput = (e) => { page.setSpacing({ [key]: read(e) }, false); $(`v-${id}`).textContent = `${read(e)} px`; };
  input(id).onchange = (e) => page.setSpacing({ [key]: read(e) }, true);
}
$('p-preencher').onclick = () => page.fitSelected('preencher');
$('p-caber').onclick = () => page.fitSelected('caber');
$('p-antes').onclick = () => page.reorder(-1);
$('p-depois').onclick = () => page.reorder(1);
$('p-excluir').onclick = () => page.remove();
input('endireitar').onchange = (e) => { page.straighten = (e.target as HTMLInputElement).checked; };

export function showPage(): void {
  const { pagina: p, selected } = page;
  $('abrir-quadros').hidden = false;
  showHistory(estado.hq.name, `${estado.hq.name}, página ${numero()}`);
  $('pagina-pos').textContent = `Pág. ${numero()} de ${estado.hq.paginas.length}`;
  $<HTMLButtonElement>('pagina-antes').disabled = numero() <= 1;
  $<HTMLButtonElement>('pagina-depois').disabled = numero() >= estado.hq.paginas.length;
  for (const [id, b] of pageButtons) b.setAttribute('aria-pressed', String(id === page.tool));
  for (const b of $('layouts').children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === p.layout));
  for (const [id, v] of [['calha', p.gutter], ['margem', p.margin], ['borda', p.border]] as const) {
    input(id).value = String(v);
    $(`v-${id}`).textContent = `${v} px`;
  }
  const n = selected ? p.frames.indexOf(selected) + 1 : 0;
  const choosing = selected !== null && page.tool === 'mover';
  $('p-titulo').textContent = choosing ? `Quadro ${n}` : FERRAMENTAS_PAGINA.find((t) => t[0] === page.tool)![1];
  $('p-dica').textContent = choosing
    ? `${selected.w} × ${selected.h} px`
    : p.frames.length || page.tool !== 'mover'
      ? FERRAMENTAS_PAGINA.find((t) => t[0] === page.tool)![3]
      : 'Escolha um layout pronto ou use Retângulo, Elipse ou À mão para criar o primeiro quadro.';
  $('l-endireitar').hidden = page.tool !== 'livre';
  $('p-acoes').hidden = $('desenhar').hidden = !choosing;
  $('navegar-pagina').classList.toggle('cede', choosing); // no celular não cabem os dois
  $('p-encaixe').hidden = !selected?.quadroId;
  $('p-colocar').hidden = !!selected?.quadroId;
  $('p-ordem').textContent = `${n} de ${p.frames.length}`;
  $<HTMLButtonElement>('p-antes').disabled = n <= 1;
  $<HTMLButtonElement>('p-depois').disabled = n >= p.frames.length;
}
