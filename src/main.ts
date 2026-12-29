import './ui/style.css';
import { editor, estado, page } from './app/estado';
import { desenharQuadro, LAST, openPagina, openQuadro, voltarPagina } from './app/navegacao';
import { mostrarZoom } from './app/paineis';
import { salvaPagina, salvaQuadro, saveNow, status } from './app/salvamento';
import { adotarPaginasSoltas, criarHq, listar, loadQuadro } from './dados/storage';
import { bindInput } from './desenho/input';
import { showContent, showTool } from './desenho/painel';
import { renderFlat } from './engine/raster';
import { gerarPdf } from './exportar/pdf';
import { newHq, newPagina, tamanhoImpresso, type Pagina } from './pagina/modelo';
import { showPage } from './pagina/painel';
import { renderPagina } from './pagina/render';
import { aviso } from './ui/avisos';
import { $, store } from './ui/dom';
import { icon } from './ui/icons';
// Estes ligam os próprios botões ao serem carregados.
import './app/atalhos';
import './biblioteca/hq';
import './desenho/inserir';
import './exportar/exportar';
import './pagina/desenhos';

for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) el.innerHTML = icon(el.dataset.icon!);
bindInput(editor, $('ponta'));

// ---- o que cada editor avisa ----

editor.on((e, msg) => {
  if (e === 'conteudo') { showContent(); if (!estado.abrindo) salvaQuadro.schedule(editor.quadro); }
  else if (e === 'ferramenta') showTool();
  else if (e === 'vista') mostrarZoom();
  else if (msg) aviso(msg);
});
let paginaVista: Pagina | null = null;
page.on((e, msg) => {
  if (e === 'conteudo') {
    if (estado.tela === 'pagina') showPage();
    // Trocar de ferramenta ou de seleção não muda a página.
    if (!estado.abrindo && page.pagina !== paginaVista) salvaPagina.schedule(page.pagina);
    paginaVista = page.pagina;
  } else if (e === 'vista') mostrarZoom();
  else if (e === 'abrir') { if (page.selectedId) void desenharQuadro(page.selectedId); }
  else if (msg) aviso(msg);
});

// ---- tamanho da tela ----

function medir(): void {
  const r = $('palco').getBoundingClientRect();
  if (!r.width || !r.height) return;
  const dpr = Math.min(3, devicePixelRatio || 1);
  editor.resize(r.width, r.height, dpr);
  page.resize(r.width, r.height, dpr);
}
new ResizeObserver(medir).observe($('palco'));

// ---- início ----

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
