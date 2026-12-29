import { editor, estado } from '../app/estado';
import { exclusivo, openPagina, openQuadro } from '../app/navegacao';
import { saveNow } from '../app/salvamento';
import { newQuadro } from '../dados/model';
import { criarHq, deleteHq, deleteQuadro, listar, loadQuadro } from '../dados/storage';
import { FORMATOS_PAGINA, newHq, newPagina } from '../pagina/modelo';
import { aviso } from '../ui/avisos';
import { $, input } from '../ui/dom';
import { cartao, comDesenho, folhaVazia, itemQuadro, plural } from './cartoes';

const biblioteca = $<HTMLDialogElement>('d-quadros');

// ---- HQs e quadros avulsos ----

async function preencherBiblioteca(): Promise<void> {
  const { hqs, avulsos } = await listar();
  $('lista-hqs').replaceChildren(...hqs.map(({ hq: h, paginas }) => {
    const atual = estado.tela === 'pagina' && h.id === estado.hq.id;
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
    const atual = estado.tela === 'desenho' && m.id === editor.quadro.id;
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

export async function abrirBiblioteca(): Promise<void> {
  await saveNow();
  try { await preencherBiblioteca(); } catch (err) { console.error(err); aviso('Não foi possível ler o que está salvo.'); }
  aplicarTipo();
  biblioteca.showModal();
}

// ---- criar ----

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
