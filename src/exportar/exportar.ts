import { editor, estado, numero, page } from '../app/estado';
import { saveNow } from '../app/salvamento';
import { plural } from '../biblioteca/cartoes';
import { listar, loadQuadro } from '../dados/storage';
import { renderFlat } from '../engine/raster';
import { tamanhoImpresso, type Pagina } from '../pagina/modelo';
import { renderPagina } from '../pagina/render';
import { aviso } from '../ui/avisos';
import { $ } from '../ui/dom';
import { gerarPdf } from './pdf';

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
  const daPagina = estado.tela === 'pagina';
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
  (await listar()).hqs.find((h) => h.hq.id === estado.hq.id)?.paginas.map((p) => p.pagina) ?? [];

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
    const { name } = estado.hq, paginas = await paginasDaHq();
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
    const daPagina = estado.tela === 'pagina';
    const nome = daPagina ? `${estado.hq.name} - página ${numero()}` : editor.quadro.name;
    const canvas = daPagina ? await renderPagina(page.pagina, scale, loadQuadro) : renderFlat(editor.quadro, scale);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error('Imagem vazia');
    baixar(blob, `${nome}${scale > 1 ? `@${scale}x` : ''}.png`);
    aviso('Imagem exportada.');
  } catch (err) { console.error(err); aviso('Não foi possível gerar a imagem.'); }
}
