import './style.css';
import { Autosave } from './autosave';
import { Editor } from './editor';
import { renderFlat } from './engine/raster';
import { bindInput } from './input';
import { newQuadro, type Quadro, type ToolId } from './model';
import { PageEditor, type PageTool } from './pagina/editor';
import { FORMATOS_PAGINA, newHq, newPagina, paginaComo, slots, tamanhoImpresso, TEMPLATES, type Hq, type Pagina } from './pagina/modelo';
import { bake, renderPagina } from './pagina/render';
import { gerarPdf } from './pdf';
import {
  adicionarPagina, adotarPaginasSoltas, criarHq, deleteHq, deletePagina, deleteQuadro, listar, loadQuadro,
  moverPagina, renomearHq, salvar, type PaginaSalva, type QuadroMeta,
} from './storage';
import { TOOLS } from './tools';
import { icon } from './ui/icons';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* só preferências */ } },
};
const LAST = 'quadrinhos.ultimo';

for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) el.innerHTML = icon(el.dataset.icon!);

const params = new URLSearchParams(location.search);
const editor = new Editor($<HTMLCanvasElement>('tela'), params.has('baixa-latencia'));
bindInput(editor, $('ponta'));
const page = new PageEditor($<HTMLCanvasElement>('tela-pagina'), loadQuadro);

/** Quadro da página que está sendo desenhado; null num quadro avulso. */
let naPagina: string | null = null;
/** HQ aberta. Só vale quando há uma página aberta. */
let hq: Hq = newHq('Minha HQ', []);
const numero = (id = page.pagina.id) => hq.paginas.indexOf(id) + 1;
let tela: 'pagina' | 'desenho' = 'desenho';
const ativo = () => (tela === 'pagina' ? page : editor);

function mostrar(qual: typeof tela): void {
  tela = qual;
  page.active = qual === 'pagina';
  document.body.dataset.tela = qual;
  $('ponta').hidden = true;
  folha(null);
}

// ---- avisos ----

let avisoTimer = 0;
function aviso(msg: string, ms = 3500): void {
  $('aviso').textContent = msg;
  $('aviso').hidden = false;
  clearTimeout(avisoTimer);
  avisoTimer = window.setTimeout(() => { $('aviso').hidden = true; }, ms);
}

// ---- salvamento automático ----

function status(s: 'salvando' | 'salvo' | 'erro' | 'leitura'): void {
  $('salvo').textContent = {
    salvando: 'Salvando…', salvo: 'Salvo',
    erro: 'Não foi possível salvar. Exporte o PNG para não perder.',
    leitura: 'Não foi possível ler o que estava salvo.',
  }[s];
  $('salvo').classList.toggle('erro', s === 'erro' || s === 'leitura');
}

function thumbnail(): string {
  const { width, height, layers } = editor.quadro;
  const s = Math.min(1, 240 / Math.max(width, height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width * s));
  c.height = Math.max(1, Math.round(height * s));
  const ctx = c.getContext('2d')!;
  ctx.scale(s, s);
  ctx.imageSmoothingQuality = 'high';
  editor.raster.compose(ctx, layers);
  return c.toDataURL('image/jpeg', 0.8);
}

const salvaQuadro = new Autosave<Quadro>((quadro) => salvar({ quadro, quadroThumb: thumbnail() }), status);
const salvaPagina = new Autosave<Pagina>((pagina) => salvar({ pagina, paginaThumb: page.thumbnail() }), status);
const saveNow = async (): Promise<boolean> => {
  const [a, b] = await Promise.all([salvaQuadro.flush(), salvaPagina.flush()]);
  return a && b;
};
addEventListener('pagehide', () => void saveNow());
document.addEventListener('visibilitychange', () => { if (document.hidden) void saveNow(); });

// ---- abrir e alternar entre página e desenho ----

let opening = true; // abrir não é editar: não precisa salvar de novo

function openQuadro(q: Quadro, frameId: string | null = null, isNew = false): void {
  naPagina = frameId;
  const frame = frameId ? page.pagina.frames.find((f) => f.id === frameId) : undefined;
  mostrar('desenho');
  opening = true;
  editor.open(q, frame?.shape ?? null);
  opening = false;
  store.set(LAST, frameId ? `pagina:${page.pagina.id}` : q.id);
  if (isNew) salvaQuadro.schedule(q); else status('salvo');
}

function openPagina(p: Pagina, daHq: Hq): void {
  hq = daHq;
  naPagina = null;
  mostrar('pagina');
  opening = true;
  page.open(p);
  opening = false;
  store.set(LAST, `pagina:${p.id}`);
  status('salvo');
}

let ocupado = false; // evita abrir duas coisas com toques seguidos
async function exclusivo(run: () => Promise<void>): Promise<void> {
  if (ocupado) return;
  ocupado = true;
  try { await run(); } catch (err) { console.error(err); aviso('Não foi possível abrir.'); } finally { ocupado = false; }
}

/** Abre o quadro para desenhar, já no tamanho e no contorno que tem na página. */
const desenharQuadro = (frameId: string) => exclusivo(async () => {
  if (!(await saveNow())) return;
  const p = page.pagina, i = p.frames.findIndex((f) => f.id === frameId), f = p.frames[i];
  if (!f) return;
  const antigo = f.quadroId ? await loadQuadro(f.quadroId) : undefined;
  const quadro = antigo ? bake(antigo, f) : newQuadro(`${hq.name} · p. ${numero()} · quadro ${i + 1}`, f.w, f.h);
  if (quadro !== antigo) {
    // O desenho assume a janela atual; os dois lados são gravados juntos.
    const frame = { ...f, quadroId: quadro.id, s: 1, dx: 0, dy: 0, qw: f.w, qh: f.h };
    const pagina = { ...p, frames: p.frames.map((x) => (x === f ? frame : x)), updatedAt: Date.now() };
    await salvar({ quadro, pagina, paginaThumb: page.thumbnail() });
    opening = true;
    page.replace(pagina);
    opening = false;
    page.forget(quadro.id);
  }
  page.selectedId = frameId;
  openQuadro(quadro, frameId);
});

const voltarPagina = () => exclusivo(async () => {
  if (!naPagina || editor.busy || !(await saveNow())) return;
  const id = naPagina;
  naPagina = null;
  page.forget(editor.quadro.id);
  mostrar('pagina');
  store.set(LAST, `pagina:${page.pagina.id}`);
  page.select(id);
  page.viewChanged();
  await page.refreshImages();
  salvaPagina.schedule(page.pagina); // refaz a miniatura
});

const vizinho = (dir: 1 | -1) => {
  const { frames } = page.pagina;
  const f = frames[frames.findIndex((x) => x.id === naPagina) + dir];
  if (naPagina && f && !editor.busy) { page.forget(editor.quadro.id); void desenharQuadro(f.id); }
};
$('voltar').onclick = () => void voltarPagina();
$('quadro-antes').onclick = () => vizinho(-1);
$('quadro-depois').onclick = () => vizinho(1);
/** Relê a HQ e abre a página que estiver nesta posição (a partir de 0). */
const irPara = (pos: number) => exclusivo(async () => {
  if (!(await saveNow())) return;
  const salva = (await listar()).hqs.find((h) => h.hq.id === hq.id);
  const p = salva?.paginas[pos];
  if (salva && p) openPagina(p.pagina, salva.hq);
});
const novaPagina = () => exclusivo(async () => {
  if (!(await saveNow())) return;
  const p = paginaComo(page.pagina);
  openPagina(p, await adicionarPagina(hq.id, p, page.pagina.id));
  $<HTMLDialogElement>('d-hq').close();
});
$('pagina-antes').onclick = () => void irPara(numero() - 2);
$('pagina-depois').onclick = () => void irPara(numero());
$('pagina-nova').onclick = $('hq-nova').onclick = () => void novaPagina();
$('desenhar').onclick = () => { if (page.selectedId) void desenharQuadro(page.selectedId); };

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
const MAX_SIZE = 300;
const toSize = (v: number) => Math.max(1, Math.round(MAX_SIZE ** (v / 100)));
const fromSize = (s: number) => (Math.log(s) / Math.log(MAX_SIZE)) * 100;

input('tamanho').oninput = (e) => editor.setSettings({ size: toSize(+(e.target as HTMLInputElement).value) });
input('opacidade').oninput = (e) => editor.setSettings({ opacity: +(e.target as HTMLInputElement).value / 100 });
input('suave').oninput = (e) => editor.setSettings({ smooth: +(e.target as HTMLInputElement).value / 100 });
input('pressao').onchange = (e) => editor.setSettings({ pressure: (e.target as HTMLInputElement).checked });
input('cor').oninput = (e) => editor.setColor((e.target as HTMLInputElement).value);

function showTool(): void {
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

// ---- página ----

const FERRAMENTAS_PAGINA: [PageTool, string, string, string][] = [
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
$('p-colocar').onclick = async () => {
  try {
    await saveNow();
    const { avulsos } = await listar();
    if (!avulsos.length) { aviso('Você ainda não tem quadros avulsos.'); return; }
    $('lista-escolher').replaceChildren(...avulsos.map((m) => cartao(itemQuadro(m), false, () => {
      page.attach(m);
      $<HTMLDialogElement>('d-escolher').close();
    })));
    $<HTMLDialogElement>('d-escolher').showModal();
  } catch (err) { console.error(err); aviso('Não foi possível ler os quadros salvos.'); }
};

function showPage(): void {
  const { pagina: p, selected } = page;
  $('abrir-quadros').hidden = false;
  showHistory(hq.name, `${hq.name}, página ${numero()}`);
  $('pagina-pos').textContent = `Pág. ${numero()} de ${hq.paginas.length}`;
  $<HTMLButtonElement>('pagina-antes').disabled = numero() <= 1;
  $<HTMLButtonElement>('pagina-depois').disabled = numero() >= hq.paginas.length;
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

function showHistory(nome: string, titulo = nome): void {
  $('nome').textContent = nome;
  document.title = `${titulo} — Prancheta de quadrinhos`;
  $<HTMLButtonElement>('desfazer').disabled = !ativo().canUndo;
  $<HTMLButtonElement>('refazer').disabled = !ativo().canRedo;
}

// ---- camadas ----

function showContent(): void {
  const { quadro, activeLayer } = editor;
  showHistory(quadro.name);
  $('voltar').hidden = $('navegar').hidden = !naPagina;
  $('abrir-quadros').hidden = !!naPagina;
  if (naPagina) {
    const { frames } = page.pagina, i = frames.findIndex((f) => f.id === naPagina);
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

// ---- barra superior, zoom e painéis ----

$('desfazer').onclick = () => ativo().undo();
$('refazer').onclick = () => ativo().redo();
$('menos-zoom').onclick = () => ativo().zoomBy(1 / 1.25);
$('mais-zoom').onclick = () => ativo().zoomBy(1.25);
$('ajustar').onclick = () => ativo().fit();
$('tema').onclick = () => {
  const root = document.documentElement;
  const dark = root.dataset.tema ? root.dataset.tema === 'escuro' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.tema = dark ? 'claro' : 'escuro';
  store.set('quadrinhos.tema', root.dataset.tema);
};
const recolher = () => { document.body.classList.toggle('recolhido'); folha(null); };
$('recolher').onclick = recolher;

const FOLHAS = ['ajustes', 'camadas', 'p-layout', 'p-quadro'];
function folha(which: string | null): void {
  if (which && document.body.dataset.folha !== which) document.body.dataset.folha = which;
  else delete document.body.dataset.folha;
  if (which) document.body.classList.remove('recolhido');
  for (const w of FOLHAS) $(`ver-${w}`).setAttribute('aria-expanded', String(document.body.dataset.folha === w));
}
for (const w of FOLHAS) $(`ver-${w}`).onclick = () => folha(w);
// Tocar no papel fecha a folha.
$('palco').addEventListener('pointerdown', () => folha(null), { capture: true });

addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (document.querySelector('dialog[open]') || target.matches('input:not([type=range]):not([type=checkbox]), select')) return;
  const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && key === 'z') { e.preventDefault(); if (e.shiftKey) ativo().redo(); else ativo().undo(); }
  else if (ctrl && key === 'y') { e.preventDefault(); ativo().redo(); }
  else if (ctrl || e.altKey) return;
  else if (key === '0') ativo().fit();
  else if (key === 'h') recolher();
  else if (tela === 'pagina') pageKey(e, key, target);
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
  else if (key === 'pagedown' && numero() < hq.paginas.length) void irPara(numero());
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

// ---- medidor de atraso (tecla M ou ?medidor) ----

let meter = 0;
function toggleMeter(): void {
  $('medidor').hidden = !$('medidor').hidden;
  clearInterval(meter);
  if ($('medidor').hidden) return;
  const update = () => {
    const l = [...editor.latency].sort((a, b) => a - b);
    $('medidor').textContent = l.length
      ? `Atraso do traço: ${l[l.length >> 1].toFixed(1)} ms (típico)\nPiores 5%: ${l[Math.floor(l.length * 0.95)].toFixed(1)} ms ou mais`
      : 'Desenhe para medir o atraso';
  };
  update();
  meter = window.setInterval(update, 300);
}
if (params.has('medidor')) toggleMeter();

// ---- janelas ----

for (const b of document.querySelectorAll<HTMLElement>('[data-fechar]')) b.onclick = () => b.closest('dialog')!.close();
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

type Formato = readonly [string, number, number, number?];
const FORMATOS: Record<'hq' | 'quadro', readonly Formato[]> = {
  hq: FORMATOS_PAGINA,
  quadro: [
    ['Vertical', 1200, 1600], ['Horizontal', 1600, 1200], ['Quadrado', 1500, 1500], ['Panorâmico', 2400, 800],
  ],
};
const formato = $<HTMLSelectElement>('n-formato');
let nomes = { hq: 'Minha HQ', quadro: 'Quadro 1' };
const tipo = () => document.querySelector<HTMLInputElement>('input[name=tipo]:checked')!.value as 'hq' | 'quadro';
const aplicarFormato = () => {
  const f = FORMATOS[tipo()][+formato.value];
  if (formato.value !== '' && f) { input('n-largura').value = String(f[1]); input('n-altura').value = String(f[2]); }
};
const aplicarTipo = () => {
  const t = tipo();
  formato.replaceChildren(...FORMATOS[t].map(([n, w, h], i) => new Option(`${n} — ${w} × ${h}`, String(i))), new Option('Personalizado', ''));
  input('n-nome').value = nomes[t];
  $('n-criar').textContent = t === 'hq' ? 'Criar HQ' : 'Criar quadro';
  aplicarFormato();
};
for (const r of document.querySelectorAll<HTMLInputElement>('input[name=tipo]')) r.onchange = aplicarTipo;
formato.onchange = aplicarFormato;
input('n-largura').oninput = input('n-altura').oninput = () => { formato.value = ''; };

interface Item { name: string; detalhe: string; thumb: string }
/** Folha em branco, para páginas que ainda não têm miniatura. */
const folhaVazia = (p?: { width: number; height: number }) =>
  `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${p?.width ?? 2}' height='${p?.height ?? 3}'%3E%3Crect width='100%25' height='100%25' fill='white'/%3E%3C/svg%3E`;
const itemQuadro = (m: QuadroMeta): Item => ({ name: m.name, detalhe: `${m.width} × ${m.height}`, thumb: m.thumb || folhaVazia(m) });
function cartao(m: Item, atual: boolean, abrir: () => void, apagar?: () => Promise<void>): HTMLLIElement {
  const li = document.createElement('li');
  li.classList.toggle('atual', atual);
  const open = document.createElement('button');
  open.className = 'abrir';
  const img = new Image();
  img.src = m.thumb;
  img.alt = '';
  const name = document.createElement('b');
  name.textContent = m.name;
  const size = document.createElement('small');
  size.textContent = m.detalhe;
  open.append(img, name, size);
  open.onclick = abrir;
  li.append(open);
  if (apagar) {
    const del = document.createElement('button');
    del.className = 'apagar';
    del.textContent = 'Excluir';
    del.onclick = async () => {
      if (!del.classList.contains('certeza')) { del.classList.add('certeza'); del.textContent = 'Excluir de vez?'; return; }
      try { await apagar(); } catch (err) { console.error(err); aviso('Não foi possível excluir.'); }
    };
    li.append(del);
  }
  return li;
}

const biblioteca = $<HTMLDialogElement>('d-quadros');
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

async function preencherBiblioteca(): Promise<void> {
  const { hqs, avulsos } = await listar();
  $('lista-hqs').replaceChildren(...hqs.map(({ hq: h, paginas }) => {
    const atual = tela === 'pagina' && h.id === hq.id;
    const item = { name: h.name, detalhe: plural(paginas.length, 'página', 'páginas'), thumb: paginas[0]?.thumb || folhaVazia(paginas[0]?.pagina) };
    return cartao(item, atual, () => void exclusivo(async () => {
      if (!atual) {
        if (!(await saveNow())) return;
        if (!paginas[0]) throw new Error(`HQ ${h.id} sem páginas`);
        openPagina(paginas[0].pagina, h);
      }
      biblioteca.close();
    }), atual ? undefined : async () => {
      await deleteHq(h.id);
      if (paginas.some(comDesenho)) aviso('HQ excluída. Os desenhos dela foram para Quadros avulsos.');
      await preencherBiblioteca();
    });
  }));
  $('lista-quadros').replaceChildren(...avulsos.map((m) => {
    const atual = tela === 'desenho' && m.id === editor.quadro.id;
    return cartao(itemQuadro(m), atual, () => void exclusivo(async () => {
      if (!atual) {
        if (!(await saveNow())) return;
        const q = await loadQuadro(m.id);
        if (!q) throw new Error(`Quadro ${m.id} não encontrado`);
        openQuadro(q);
      }
      biblioteca.close();
    }), atual ? undefined : async () => {
      await deleteQuadro(m.id);
      await preencherBiblioteca();
    });
  }));
  $('h-hqs').hidden = $('lista-hqs').hidden = !hqs.length;
  $('h-avulsos').hidden = $('lista-quadros').hidden = !avulsos.length;
  nomes = { hq: hqs.length ? `HQ ${hqs.length + 1}` : 'Minha HQ', quadro: `Quadro ${avulsos.length + 1}` };
}
async function abrirBiblioteca(): Promise<void> {
  await saveNow();
  try { await preencherBiblioteca(); } catch (err) { console.error(err); aviso('Não foi possível ler o que está salvo.'); }
  aplicarTipo();
  biblioteca.showModal();
}

// ---- páginas da HQ ----

const comDesenho = (p: PaginaSalva) => p.pagina.frames.some((f) => f.quadroId);
const janelaHq = $<HTMLDialogElement>('d-hq');

async function preencherHq(): Promise<void> {
  const salva = (await listar()).hqs.find((h) => h.hq.id === hq.id);
  if (!salva) throw new Error(`HQ ${hq.id} não encontrada`);
  hq = salva.hq;
  showPage(); // a página aberta pode ter mudado de número
  const { paginas } = salva;
  $('lista-paginas').replaceChildren(...paginas.map((p, i) => {
    const atual = p.id === page.pagina.id;
    const item = { name: `Página ${i + 1}`, detalhe: plural(p.pagina.frames.length, 'quadro', 'quadros'), thumb: p.thumb || folhaVazia(p.pagina) };
    const li = cartao(item, atual, () => {
      janelaHq.close();
      if (!atual) void irPara(i);
    }, paginas.length === 1 ? undefined : async () => {
      if (!(await saveNow())) return; // senão o salvamento pendente recriaria a página
      hq = await deletePagina(hq.id, p.id);
      if (comDesenho(p)) aviso('Página excluída. Os desenhos dela foram para Quadros avulsos.');
      const vizinha = paginas[i + 1] ?? paginas[i - 1];
      if (atual) openPagina(vizinha.pagina, hq);
      await preencherHq();
    });
    if (paginas.length > 1) {
      const label = document.createElement('label');
      label.className = 'posicao';
      label.append('Posição');
      const sel = document.createElement('select');
      sel.append(...paginas.map((_, n) => new Option(String(n + 1), String(n), n === i, n === i)));
      sel.onchange = async () => {
        try {
          hq = await moverPagina(hq.id, p.id, +sel.value);
          await preencherHq();
        } catch (err) { console.error(err); aviso('Não foi possível mudar a ordem.'); }
      };
      label.append(sel);
      li.insertBefore(label, li.children[1] ?? null);
    }
    return li;
  }));
  input('hq-nome').value = hq.name;
}

async function abrirHq(): Promise<void> {
  if (!(await saveNow())) return;
  try { await preencherHq(); janelaHq.showModal(); } catch (err) { console.error(err); aviso('Não foi possível ler as páginas.'); }
}
$('pagina-pos').onclick = () => void abrirHq();
$('abrir-quadros').onclick = () => void (tela === 'pagina' ? abrirHq() : abrirBiblioteca());
$('hq-todas').onclick = () => { janelaHq.close(); void abrirBiblioteca(); };
$('hq-pdf').onclick = () => { janelaHq.close(); $('exportar').click(); };
input('hq-nome').onkeydown = (e) => { if (e.key === 'Enter') input('hq-nome').blur(); };
input('hq-nome').onchange = async () => {
  const nome = input('hq-nome').value.trim();
  if (!nome) { input('hq-nome').value = hq.name; return; }
  try { hq = await renomearHq(hq.id, nome); showPage(); } catch (err) { console.error(err); aviso('Não foi possível renomear.'); }
};

$('novo').onsubmit = (e) => {
  e.preventDefault();
  void exclusivo(async () => {
    if (!(await saveNow())) return;
    const nome = input('n-nome').value.trim() || 'Sem nome', w = +input('n-largura').value, h = +input('n-altura').value;
    if (tipo() === 'hq') {
      const p = newPagina('', w, h), nova = newHq(nome, [p.id]);
      await criarHq(nova, p);
      openPagina(p, nova);
    }
    else openQuadro(newQuadro(nome, w, h), null, true);
    biblioteca.close();
  });
};

// Acima disto o Safari do iPhone devolve uma imagem vazia.
const MAX_PIXELS = 16_777_216;
function opcoesDeEscala(alvo: string, tamanhos: readonly { width: number; height: number }[], detalhe: (scale: number) => string, exportar: (scale: number) => void): void {
  $(alvo).replaceChildren(...[1, 2].map((scale) => {
    const b = document.createElement('button');
    b.innerHTML = `<b>${scale}x</b><small></small>`;
    b.disabled = scale > 1 && tamanhos.some((t) => t.width * t.height * scale * scale > MAX_PIXELS);
    b.querySelector('small')!.textContent = b.disabled ? 'grande demais' : detalhe(scale);
    b.onclick = () => { $<HTMLDialogElement>('d-exportar').close(); exportar(scale); };
    return b;
  }));
}

$('exportar').onclick = async () => {
  const daPagina = tela === 'pagina';
  const q = daPagina ? page.pagina : editor.quadro;
  $('h-png').textContent = daPagina ? `Página ${numero()} (PNG)` : 'Este quadro (PNG)';
  opcoesDeEscala('escalas', [q], (s) => `${q.width * s} × ${q.height * s} px`, (s) => void exportPng(s));
  $('bloco-pdf').hidden = !daPagina;
  if (daPagina) {
    try {
      if (!(await saveNow())) return;
      const paginas = await paginasDaHq();
      opcoesDeEscala('escalas-pdf', paginas, (s) => `${plural(paginas.length, 'página', 'páginas')}${s > 1 ? ', arquivo maior' : ''}`, (s) => void exportPdf(s));
    } catch (err) { console.error(err); $('bloco-pdf').hidden = true; }
  }
  $<HTMLDialogElement>('d-exportar').showModal();
};

const paginasDaHq = async (): Promise<Pagina[]> =>
  (await listar()).hqs.find((h) => h.hq.id === hq.id)?.paginas.map((p) => p.pagina) ?? [];

function baixar(blob: Blob, nome: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome.replace(/[\\/:*?"<>|]/g, '-');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

let gerandoPdf = false;
async function exportPdf(scale: number): Promise<void> {
  if (gerandoPdf) { aviso('Já estou gerando um PDF. Espere terminar.'); return; }
  gerandoPdf = true;
  let atual = 0;
  try {
    const { name } = hq, paginas = await paginasDaHq();
    const pdf = await gerarPdf(name, paginas.map((p) => ({
      ...tamanhoImpresso(p),
      desenhar: () => renderPagina(p, scale, loadQuadro),
    })), (n) => { atual = n; aviso(`Gerando o PDF: página ${n} de ${paginas.length}…`, 60_000); });
    baixar(pdf, `${name}${scale > 1 ? `@${scale}x` : ''}.pdf`);
    aviso('PDF exportado.');
  } catch (err) {
    console.error(err);
    aviso(atual ? `Não foi possível gerar o PDF: erro na página ${atual}.` : 'Não foi possível gerar o PDF.');
  } finally { gerandoPdf = false; }
}

async function exportPng(scale: number): Promise<void> {
  aviso('Gerando a imagem…');
  await new Promise((r) => setTimeout(r, 30)); // deixa o aviso aparecer
  try {
    const daPagina = tela === 'pagina';
    const nome = daPagina ? `${hq.name} - página ${numero()}` : editor.quadro.name;
    const canvas = daPagina ? await renderPagina(page.pagina, scale, loadQuadro) : renderFlat(editor.quadro, scale);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error('Imagem vazia');
    baixar(blob, `${nome}${scale > 1 ? `@${scale}x` : ''}.png`);
    aviso('Imagem exportada.');
  } catch (err) { console.error(err); aviso('Não foi possível gerar a imagem.'); }
}

// ---- início ----

const mostrarZoom = () => { $('porcento').textContent = `${Math.round(ativo().view.scale * 100)}%`; };
editor.on((e, msg) => {
  if (e === 'conteudo') { showContent(); if (!opening) salvaQuadro.schedule(editor.quadro); }
  else if (e === 'ferramenta') showTool();
  else if (e === 'vista') mostrarZoom();
  else if (msg) aviso(msg);
});
let paginaVista: Pagina | null = null;
page.on((e, msg) => {
  if (e === 'conteudo') {
    if (tela === 'pagina') showPage();
    // Trocar de ferramenta ou de seleção não muda a página.
    if (!opening && page.pagina !== paginaVista) salvaPagina.schedule(page.pagina);
    paginaVista = page.pagina;
  } else if (e === 'vista') mostrarZoom();
  else if (e === 'abrir') { if (page.selectedId) void desenharQuadro(page.selectedId); }
  else if (msg) aviso(msg);
});

function medir(): void {
  const r = $('palco').getBoundingClientRect();
  if (!r.width || !r.height) return;
  const dpr = Math.min(3, devicePixelRatio || 1);
  editor.resize(r.width, r.height, dpr);
  page.resize(r.width, r.height, dpr);
}
new ResizeObserver(medir).observe($('palco'));

async function start(): Promise<void> {
  showTool();
  medir();
  try {
    await adotarPaginasSoltas();
    const last = store.get(LAST);
    if (last && !last.startsWith('pagina:')) {
      const q = await loadQuadro(last);
      if (q) { openQuadro(q); return; }
    }
    const { hqs, avulsos } = await listar();
    for (const h of hqs) {
      const p = h.paginas.find((x) => `pagina:${x.id}` === last);
      if (p) { openPagina(p.pagina, h.hq); return; }
    }
    const h = hqs.find((x) => x.paginas.length);
    if (h) { openPagina(h.paginas[0].pagina, h.hq); return; }
    const q = avulsos[0] && (await loadQuadro(avulsos[0].id));
    if (q) { openQuadro(q); return; }
    const p = newPagina('', 1640, 2536), nova = newHq('Minha HQ', [p.id]);
    await criarHq(nova, p);
    openPagina(p, nova);
  } catch (err) {
    console.error(err);
    // Sem acesso ao que está salvo: deixa desenhar e exportar mesmo assim.
    const p = newPagina('', 1640, 2536);
    openPagina(p, newHq('Minha HQ', [p.id]));
    status('leitura');
  }
}
void start();

if (import.meta.env.DEV) Object.assign(window, { editor, page, renderFlat, renderPagina, saveNow, desenharQuadro, voltarPagina, gerarPdf, tamanhoImpresso });
