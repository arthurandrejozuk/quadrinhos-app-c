import { estado, page } from '../app/estado';
import { irPara, openPagina } from '../app/navegacao';
import { saveNow } from '../app/salvamento';
import { deletePagina, listar, moverPagina, renomearHq } from '../dados/storage';
import { showPage } from '../pagina/painel';
import { aviso } from '../ui/avisos';
import { $, input } from '../ui/dom';
import { abrirBiblioteca } from './biblioteca';
import { cartao, comDesenho, folhaVazia, plural } from './cartoes';

// ---- páginas da HQ ----

const janelaHq = $<HTMLDialogElement>('d-hq');

async function preencherHq(): Promise<void> {
  const salva = (await listar()).hqs.find((h) => h.hq.id === estado.hq.id);
  if (!salva) throw new Error(`HQ ${estado.hq.id} não encontrada`);
  estado.hq = salva.hq;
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
      estado.hq = await deletePagina(estado.hq.id, p.id);
      if (comDesenho(p)) aviso('Página excluída. Os desenhos dela foram para Quadros avulsos.');
      const vizinha = paginas[i + 1] ?? paginas[i - 1];
      if (atual) openPagina(vizinha.pagina, estado.hq);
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
          estado.hq = await moverPagina(estado.hq.id, p.id, +sel.value);
          await preencherHq();
        } catch (err) { console.error(err); aviso('Não foi possível mudar a ordem.'); }
      };
      label.append(sel);
      li.insertBefore(label, li.children[1] ?? null);
    }
    return li;
  }));
  input('hq-nome').value = estado.hq.name;
}

async function abrirHq(): Promise<void> {
  if (!(await saveNow())) return;
  try { await preencherHq(); janelaHq.showModal(); } catch (err) { console.error(err); aviso('Não foi possível ler as páginas.'); }
}
$('pagina-pos').onclick = () => void abrirHq();
$('abrir-quadros').onclick = () => void (estado.tela === 'pagina' ? abrirHq() : abrirBiblioteca());
$('hq-todas').onclick = () => { janelaHq.close(); void abrirBiblioteca(); };
$('hq-pdf').onclick = () => { janelaHq.close(); $('exportar').click(); };
input('hq-nome').onkeydown = (e) => { if (e.key === 'Enter') input('hq-nome').blur(); };
input('hq-nome').onchange = async () => {
  const nome = input('hq-nome').value.trim();
  if (!nome) { input('hq-nome').value = estado.hq.name; return; }
  try { estado.hq = await renomearHq(estado.hq.id, nome); showPage(); } catch (err) { console.error(err); aviso('Não foi possível renomear.'); }
};
