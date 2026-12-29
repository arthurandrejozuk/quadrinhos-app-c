import { editor, estado, page } from '../app/estado';
import { exclusivo, openPagina } from '../app/navegacao';
import { salvaPagina, saveNow, thumbnail } from '../app/salvamento';
import { folhaVazia } from '../biblioteca/cartoes';
import { newId } from '../dados/model';
import { listar, salvar, type HqSalva, type PaginaSalva } from '../dados/storage';
import type { Frame } from '../pagina/modelo';
import { aviso } from '../ui/avisos';
import { $ } from '../ui/dom';

/** Gaveta lateral: mostra as HQs e coloca o desenho aberto no quadro tocado. */

/** `frameId` null: página ainda sem quadros, o desenho ocupa a página inteira. */
const inserir = (hqId: string, paginaId: string, frameId: string | null) => exclusivo(async () => {
  if (editor.busy || !(await saveNow())) return;
  try {
    // Relê: a lista pode ter ficado aberta enquanto algo mudava.
    const salva = (await listar()).hqs.find((h) => h.hq.id === hqId);
    const i = salva?.paginas.findIndex((p) => p.id === paginaId) ?? -1;
    const pagina = salva?.paginas[i]?.pagina;
    if (!salva || !pagina) throw new Error(`Página ${paginaId} não encontrada`);
    const n = frameId ? pagina.frames.findIndex((f) => f.id === frameId) : 0;
    if (n < 0) throw new Error(`Quadro ${frameId} não encontrado`);

    // Um desenho que já está numa página continua lá: o outro quadro recebe uma cópia.
    const copia = estado.naPagina !== null;
    let quadro = editor.quadro;
    if (copia) {
      quadro = { ...quadro, id: newId(), name: `${salva.hq.name} · p. ${i + 1} · quadro ${n + 1}`, updatedAt: Date.now() };
      await salvar({ quadro, quadroThumb: thumbnail() });
    }
    const trocou = !!pagina.frames[n]?.quadroId;

    openPagina(pagina, salva.hq);
    if (!frameId) page.setLayout('inteira');
    page.select(page.pagina.frames[n].id);
    page.attach(quadro);
    aviso(`${copia ? 'Cópia colocada' : 'Desenho colocado'} no quadro ${n + 1} da página ${i + 1}.${trocou ? ' O que estava lá foi para Quadros avulsos.' : ''}`, 5000);
    await page.refreshImages();
    salvaPagina.schedule(page.pagina); // refaz a miniatura
  } catch (err) { console.error(err); aviso('Não foi possível colocar o desenho.'); }
});

function botaoQuadro(f: Pick<Frame, 'x' | 'y' | 'w' | 'h' | 'shape' | 'quadroId'>, texto: string, nome: string, p: PaginaSalva, colocar: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;
  const { width, height } = p.pagina;
  Object.assign(b.style, { left: pct(f.x, width), top: pct(f.y, height), width: pct(f.w, width), height: pct(f.h, height) });
  if (f.shape) {
    const pts: string[] = [];
    for (let i = 0; i < f.shape.length; i += 2) pts.push(`${f.shape[i] * 100}% ${f.shape[i + 1] * 100}%`);
    b.style.clipPath = `polygon(${pts.join()})`;
  }
  const rotulo = document.createElement('span');
  rotulo.textContent = texto;
  b.append(rotulo);
  b.classList.toggle('cheio', !!f.quadroId);
  const atual = f.quadroId === editor.quadro.id;
  b.disabled = atual;
  b.title = `${nome}${atual ? ' (este desenho)' : f.quadroId ? ' (trocar o desenho)' : ''}`;
  b.setAttribute('aria-label', b.title);
  b.onclick = colocar;
  return b;
}

function miniatura(h: HqSalva, p: PaginaSalva, i: number): HTMLLIElement {
  const li = document.createElement('li');
  const folha = document.createElement('div');
  folha.className = 'mini';
  folha.style.aspectRatio = `${p.pagina.width} / ${p.pagina.height}`;
  const img = new Image();
  img.src = p.thumb || folhaVazia(p.pagina);
  img.alt = '';
  folha.append(img);
  const { frames, width, height } = p.pagina;
  if (frames.length) {
    frames.forEach((f, n) => folha.append(
      botaoQuadro(f, String(n + 1), `Página ${i + 1}, quadro ${n + 1}`, p, () => void inserir(h.hq.id, p.id, f.id)),
    ));
  } else {
    const inteira = { x: 0, y: 0, w: width, h: height, shape: null, quadroId: null };
    folha.append(botaoQuadro(inteira, 'Página inteira', `Página ${i + 1}, página inteira`, p, () => void inserir(h.hq.id, p.id, null)));
  }
  const nome = document.createElement('small');
  nome.textContent = `Página ${i + 1}`;
  li.append(folha, nome);
  li.classList.toggle('atual', estado.naPagina !== null && p.id === page.pagina.id);
  return li;
}

async function preencher(): Promise<void> {
  $('i-dica').textContent = estado.naPagina
    ? 'Toque num quadro para colocar uma cópia deste desenho.'
    : 'Toque no quadro onde este desenho vai ficar.';
  try {
    const { hqs } = await listar();
    const aberta = estado.naPagina ? estado.hq.id : hqs[0]?.hq.id;
    $('lista-inserir').replaceChildren(...hqs.map((h) => {
      const d = document.createElement('details');
      d.open = h.hq.id === aberta;
      const s = document.createElement('summary');
      s.textContent = h.hq.name;
      const ul = document.createElement('ul');
      ul.append(...h.paginas.map((p, i) => miniatura(h, p, i)));
      d.append(s, ul);
      return d;
    }));
    if (!hqs.length) $('i-dica').textContent = 'Você ainda não tem nenhuma HQ. Crie uma em Seus quadrinhos.';
    $('lista-inserir').querySelector('.atual')?.scrollIntoView({ block: 'nearest' });
  } catch (err) { console.error(err); $('i-dica').textContent = 'Não foi possível ler as suas HQs.'; }
}
// Quem abre e fecha a gaveta é folha(), em app/paineis.
$('ver-inserir').addEventListener('click', () => void preencher());
