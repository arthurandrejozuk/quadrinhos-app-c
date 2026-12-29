import { $, store } from '../ui/dom';
import { ativo } from './estado';

// ---- barra superior e zoom ----

export function showHistory(nome: string, titulo = nome): void {
  $('nome').textContent = nome;
  document.title = `${titulo} — Prancheta de quadrinhos`;
  $<HTMLButtonElement>('desfazer').disabled = !ativo().canUndo;
  $<HTMLButtonElement>('refazer').disabled = !ativo().canRedo;
}

export const mostrarZoom = () => { $('porcento').textContent = `${Math.round(ativo().view.scale * 100)}%`; };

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

// ---- painéis que recolhem ----

export const recolher = () => { document.body.classList.toggle('recolhido'); folha(null); };
$('recolher').onclick = recolher;

const FOLHAS = ['ajustes', 'camadas', 'p-layout', 'p-quadro', 'inserir', 'desenhos'];
export function folha(which: string | null): void {
  if (which && document.body.dataset.folha !== which) document.body.dataset.folha = which;
  else delete document.body.dataset.folha;
  if (which) document.body.classList.remove('recolhido');
  for (const w of FOLHAS) $(`ver-${w}`).setAttribute('aria-expanded', String(document.body.dataset.folha === w));
}
for (const w of FOLHAS) $(`ver-${w}`).onclick = () => folha(w);
for (const b of document.querySelectorAll<HTMLElement>('[data-fechar-gaveta]')) b.onclick = () => folha(null);
// Tocar no papel fecha a folha.
$('palco').addEventListener('pointerdown', () => folha(null), { capture: true });

// ---- janelas ----

for (const b of document.querySelectorAll<HTMLElement>('[data-fechar]')) b.onclick = () => b.closest('dialog')!.close();
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
