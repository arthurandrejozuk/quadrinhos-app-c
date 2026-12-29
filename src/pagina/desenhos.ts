import { estado, numero, page } from '../app/estado';
import { exclusivo } from '../app/navegacao';
import { folha } from '../app/paineis';
import { salvaPagina, saveNow } from '../app/salvamento';
import { cartao, itemQuadro } from '../biblioteca/cartoes';
import { newId } from '../dados/model';
import { listar, loadQuadro, salvar, type QuadroMeta } from '../dados/storage';
import { renderFlat } from '../engine/raster';
import { aviso } from '../ui/avisos';
import { $ } from '../ui/dom';

/** Gaveta lateral: mostra os desenhos e coloca o escolhido na página aberta. */

/** O quadro selecionado ou, sem seleção, o primeiro vazio. */
const destino = () => page.selected ?? page.pagina.frames.find((f) => !f.quadroId) ?? null;

/** `usado`: já está em alguma página, então entra uma cópia e o original fica onde está. */
const colocar = (m: QuadroMeta, usado: boolean) => exclusivo(async () => {
  if (!(await saveNow())) return;
  try {
    let quadro: Pick<QuadroMeta, 'id' | 'width' | 'height'> = m;
    if (usado) {
      const original = await loadQuadro(m.id);
      if (!original) throw new Error(`Desenho ${m.id} não encontrado`);
      const copia = { ...original, id: newId(), name: `${m.name.replace(/ \(cópia\)$/, '')} (cópia)`, updatedAt: Date.now() };
      await salvar({ quadro: copia, quadroThumb: m.thumb });
      quadro = copia;
    }
    if (!page.pagina.frames.length) page.setLayout('inteira');
    const f = destino();
    if (!f) return;
    page.select(f.id);
    page.attach(quadro);
    folha(null);
    aviso(`${usado ? 'Cópia colocada' : 'Desenho colocado'} no quadro ${page.pagina.frames.findIndex((x) => x.id === f.id) + 1}.${f.quadroId ? ' O que estava lá foi para Quadros avulsos.' : ''}`, 5000);
    await page.refreshImages();
    salvaPagina.schedule(page.pagina); // refaz a miniatura
  } catch (err) { console.error(err); aviso('Não foi possível colocar o desenho.'); }
});

/** Desenhos que mudaram de tamanho na página podem estar sem miniatura guardada. */
async function comMiniatura(m: QuadroMeta): Promise<QuadroMeta> {
  const q = m.thumb ? undefined : await loadQuadro(m.id);
  if (!q) return m;
  const c = renderFlat(q, Math.min(1, 240 / Math.max(q.width, q.height)));
  return { ...m, thumb: c.toDataURL('image/jpeg', 0.8) };
}

function dica(): string {
  const { frames } = page.pagina, f = destino();
  if (!frames.length) return `Toque num desenho para ele ocupar a página ${numero()} inteira.`;
  if (!f) return 'Todos os quadros já têm desenho. Toque antes no quadro da página que quer trocar.';
  const n = frames.indexOf(f) + 1;
  return f.quadroId ? `Toque num desenho para trocar o do quadro ${n}.` : `Toque num desenho para colocar no quadro ${n}.`;
}

async function preencher(): Promise<void> {
  $('d-dica').textContent = dica();
  try {
    const { avulsos, usados } = await listar();
    const semDestino = page.pagina.frames.length > 0 && !destino();
    const encher = async (id: string, metas: QuadroMeta[], usado: boolean) => {
      const itens = await Promise.all(metas.map(comMiniatura));
      $(id).replaceChildren(...itens.map((m) => {
        const li = cartao(itemQuadro(m), m.id === page.selected?.quadroId, () => void colocar(m, usado));
        li.querySelector('button')!.disabled = semDestino;
        return li;
      }));
      $(id).hidden = $(`h-${id}`).hidden = !metas.length;
    };
    await Promise.all([encher('l-avulsos', avulsos, false), encher('l-usados', usados, true)]);
    if (!avulsos.length && !usados.length) $('d-dica').textContent = `Você ainda não tem desenhos. Crie um quadro avulso em Seus quadrinhos ou desenhe direto na página de ${estado.hq.name}.`;
  } catch (err) { console.error(err); $('d-dica').textContent = 'Não foi possível ler os seus desenhos.'; }
}
$('ver-desenhos').addEventListener('click', () => void preencher());
// Atalho que fica no painel do quadro vazio.
$('p-colocar').onclick = () => $('ver-desenhos').click();
