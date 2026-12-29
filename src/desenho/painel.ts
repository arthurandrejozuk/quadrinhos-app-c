import { editor, estado, numero, page } from '../app/estado';
import { showHistory } from '../app/paineis';
import type { ToolId } from '../dados/model';
import { aviso } from '../ui/avisos';
import { $, input } from '../ui/dom';
import { icon } from '../ui/icons';
import { TOOLS } from './tools';

// ---- ferramentas ----

const toolButtons = new Map<ToolId, HTMLButtonElement>();
TOOLS.forEach((t, i) => {
  if (i && TOOLS[i - 1].group !== t.group) $('ferramentas').append(document.createElement('hr'));
  const b = document.createElement('button');
  b.innerHTML = `${icon(t.id)}<span>${t.label}</span>`;
  b.title = `${t.name} (${i + 1})`;
  b.setAttribute('aria-label', t.name);
  b.onclick = () => editor.setTool(t.id);
  $('ferramentas').append(b);
  toolButtons.set(t.id, b);
});

const CORES: [string, string][] = [
  ['#15181b', 'Nanquim'], ['#5b6166', 'Cinza escuro'], ['#a3a8ac', 'Cinza'], ['#d9dcde', 'Cinza claro'], ['#ffffff', 'Branco'], ['#7cc4ee', 'Azul de rascunho'],
  ['#c8322b', 'Vermelho'], ['#e98a2d', 'Laranja'], ['#f3c93f', 'Amarelo'], ['#3f8f52', 'Verde'], ['#2b5ca8', 'Azul'], ['#e3b08c', 'Pele'],
];
for (const [cor, nome] of CORES) {
  const b = document.createElement('button');
  b.style.setProperty('--c', cor);
  b.dataset.cor = cor;
  b.title = nome;
  b.setAttribute('aria-label', nome);
  b.onclick = () => editor.setColor(cor);
  $('amostras').append(b);
}

// Escala logarítmica de 1 a 300 px: controle fino nos tamanhos pequenos.
export const MAX_SIZE = 300;
const toSize = (v: number) => Math.max(1, Math.round(MAX_SIZE ** (v / 100)));
const fromSize = (s: number) => (Math.log(s) / Math.log(MAX_SIZE)) * 100;

input('tamanho').oninput = (e) => editor.setSettings({ size: toSize(+(e.target as HTMLInputElement).value) });
input('opacidade').oninput = (e) => editor.setSettings({ opacity: +(e.target as HTMLInputElement).value / 100 });
input('suave').oninput = (e) => editor.setSettings({ smooth: +(e.target as HTMLInputElement).value / 100 });
input('pressao').onchange = (e) => editor.setSettings({ pressure: (e.target as HTMLInputElement).checked });
input('cor').oninput = (e) => editor.setColor((e.target as HTMLInputElement).value);

export function showTool(): void {
  const { tool, color } = editor.tools, s = editor.settings;
  const info = TOOLS.find((t) => t.id === tool)!;
  for (const [id, b] of toolButtons) b.setAttribute('aria-pressed', String(id === tool));
  $('ferramenta-nome').textContent = info.name;
  if (document.activeElement !== input('tamanho')) input('tamanho').value = String(fromSize(s.size));
  $('v-tamanho').textContent = `${s.size} px`;
  input('opacidade').value = String(Math.round(s.opacity * 100));
  $('v-opacidade').textContent = `${Math.round(s.opacity * 100)}%`;
  input('suave').value = String(Math.round(s.smooth * 100));
  $('v-suave').textContent = `${Math.round(s.smooth * 100)}%`;
  input('pressao').checked = s.pressure;
  const wholeStroke = tool === 'borracha-traco';
  for (const id of ['l-opacidade', 'l-suave', 'l-pressao']) $(id).hidden = wholeStroke;
  if (tool === 'caneta' || tool === 'borracha') $('l-pressao').hidden = true; // espessura fixa
  $('cores').hidden = info.group === 'borracha';
  input('cor').value = color;
  for (const b of $('amostras').children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.cor === color));
}

// ---- camadas ----

export function showContent(): void {
  const { quadro, activeLayer } = editor;
  showHistory(quadro.name);
  $('voltar').hidden = $('navegar').hidden = !estado.naPagina;
  $('abrir-quadros').hidden = !!estado.naPagina;
  if (estado.naPagina) {
    const { frames } = page.pagina, i = frames.findIndex((f) => f.id === estado.naPagina);
    $('nome-volta').textContent = `Página ${numero()}`;
    $('quadro-pos').textContent = `${i + 1} de ${frames.length}`;
    $<HTMLButtonElement>('quadro-antes').disabled = i <= 0;
    $<HTMLButtonElement>('quadro-depois').disabled = i >= frames.length - 1;
  }

  const list = $('lista-camadas');
  list.replaceChildren(...[...quadro.layers].reverse().map((l) => {
    const li = document.createElement('li');
    li.classList.toggle('ativa', l === activeLayer);
    const eye = document.createElement('button');
    eye.className = 'icone';
    eye.innerHTML = icon(l.visible ? 'olho' : 'olho-fechado');
    eye.setAttribute('aria-label', `${l.visible ? 'Ocultar' : 'Mostrar'} ${l.name}`);
    eye.onclick = () => editor.patchLayer(l.id, { visible: !l.visible });
    const name = document.createElement('button');
    name.className = 'escolher';
    name.classList.toggle('oculta', !l.visible);
    name.textContent = l.name;
    name.setAttribute('aria-pressed', String(l === activeLayer));
    name.onclick = () => editor.selectLayer(l.id);
    li.append(eye, name);
    return li;
  }));
  const i = quadro.layers.indexOf(activeLayer);
  $<HTMLButtonElement>('c-subir').disabled = i === quadro.layers.length - 1;
  $<HTMLButtonElement>('c-descer').disabled = i === 0;
  $<HTMLButtonElement>('c-excluir').disabled = quadro.layers.length === 1;
  input('c-opacidade').value = String(Math.round(activeLayer.opacity * 100));
  $('v-camada').textContent = `${Math.round(activeLayer.opacity * 100)}%`;
}
$('c-nova').onclick = () => editor.addLayer();
$('c-excluir').onclick = () => { editor.removeLayer(); aviso('Camada excluída. Use desfazer para recuperar.'); };
$('c-subir').onclick = () => editor.moveLayer(1);
$('c-descer').onclick = () => editor.moveLayer(-1);
input('c-opacidade').oninput = (e) => {
  const v = +(e.target as HTMLInputElement).value;
  $('v-camada').textContent = `${v}%`;
  editor.previewLayerOpacity(v / 100);
};
input('c-opacidade').onchange = (e) =>
  editor.patchLayer(editor.activeLayer.id, { opacity: +(e.target as HTMLInputElement).value / 100 });
