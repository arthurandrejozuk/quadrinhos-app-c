import { newQuadro, type Quadro } from '../dados/model';
import { adicionarPagina, listar, loadQuadro, salvar } from '../dados/storage';
import { paginaComo, type Hq, type Pagina } from '../pagina/modelo';
import { bake } from '../pagina/render';
import { aviso } from '../ui/avisos';
import { $, store } from '../ui/dom';
import { editor, estado, numero, page } from './estado';
import { folha } from './paineis';
import { salvaPagina, salvaQuadro, saveNow, status } from './salvamento';

/** Onde fica anotado o que estava aberto por último. */
export const LAST = 'quadrinhos.ultimo';

function mostrar(qual: typeof estado.tela): void {
  estado.tela = qual;
  page.active = qual === 'pagina';
  document.body.dataset.tela = qual;
  $('ponta').hidden = true;
  folha(null);
}

export function openQuadro(q: Quadro, frameId: string | null = null, isNew = false): void {
  estado.naPagina = frameId;
  const frame = frameId ? page.pagina.frames.find((f) => f.id === frameId) : undefined;
  mostrar('desenho');
  estado.abrindo = true;
  editor.open(q, frame?.shape ?? null);
  estado.abrindo = false;
  store.set(LAST, frameId ? `pagina:${page.pagina.id}` : q.id);
  if (isNew) salvaQuadro.schedule(q); else status('salvo');
}

export function openPagina(p: Pagina, daHq: Hq): void {
  estado.hq = daHq;
  estado.naPagina = null;
  mostrar('pagina');
  estado.abrindo = true;
  page.open(p);
  estado.abrindo = false;
  store.set(LAST, `pagina:${p.id}`);
  status('salvo');
}

let ocupado = false; // evita abrir duas coisas com toques seguidos
export async function exclusivo(run: () => Promise<void>): Promise<void> {
  if (ocupado) return;
  ocupado = true;
  try { await run(); } catch (err) { console.error(err); aviso('Não foi possível abrir.'); } finally { ocupado = false; }
}

/** Abre o quadro para desenhar, já no tamanho e no contorno que tem na página. */
export const desenharQuadro = (frameId: string) => exclusivo(async () => {
  if (!(await saveNow())) return;
  const p = page.pagina, i = p.frames.findIndex((f) => f.id === frameId), f = p.frames[i];
  if (!f) return;
  const antigo = f.quadroId ? await loadQuadro(f.quadroId) : undefined;
  const quadro = antigo ? bake(antigo, f) : newQuadro(`${estado.hq.name} · p. ${numero()} · quadro ${i + 1}`, f.w, f.h);
  if (quadro !== antigo) {
    // O desenho assume a janela atual; os dois lados são gravados juntos.
    const frame = { ...f, quadroId: quadro.id, s: 1, dx: 0, dy: 0, qw: f.w, qh: f.h };
    const pagina = { ...p, frames: p.frames.map((x) => (x === f ? frame : x)), updatedAt: Date.now() };
    await salvar({ quadro, pagina, paginaThumb: page.thumbnail() });
    estado.abrindo = true;
    page.replace(pagina);
    estado.abrindo = false;
    page.forget(quadro.id);
  }
  page.selectedId = frameId;
  openQuadro(quadro, frameId, quadro !== antigo); // grava de novo, já com a miniatura
});

export const voltarPagina = () => exclusivo(async () => {
  if (!estado.naPagina || editor.busy || !(await saveNow())) return;
  const id = estado.naPagina;
  estado.naPagina = null;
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
  const f = frames[frames.findIndex((x) => x.id === estado.naPagina) + dir];
  if (estado.naPagina && f && !editor.busy) { page.forget(editor.quadro.id); void desenharQuadro(f.id); }
};
$('voltar').onclick = () => void voltarPagina();
$('quadro-antes').onclick = () => vizinho(-1);
$('quadro-depois').onclick = () => vizinho(1);
/** Relê a HQ e abre a página que estiver nesta posição (a partir de 0). */
export const irPara = (pos: number) => exclusivo(async () => {
  if (!(await saveNow())) return;
  const salva = (await listar()).hqs.find((h) => h.hq.id === estado.hq.id);
  const p = salva?.paginas[pos];
  if (salva && p) openPagina(p.pagina, salva.hq);
});
const novaPagina = () => exclusivo(async () => {
  if (!(await saveNow())) return;
  const p = paginaComo(page.pagina);
  openPagina(p, await adicionarPagina(estado.hq.id, p, page.pagina.id));
  $<HTMLDialogElement>('d-hq').close();
});

$('pagina-antes').onclick = () => void irPara(numero() - 2);
$('pagina-depois').onclick = () => void irPara(numero());
$('pagina-nova').onclick = $('hq-nova').onclick = () => void novaPagina();
$('desenhar').onclick = () => { if (page.selectedId) void desenharQuadro(page.selectedId); };
