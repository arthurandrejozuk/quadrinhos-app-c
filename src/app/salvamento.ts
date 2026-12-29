import { Autosave } from '../dados/autosave';
import type { Quadro } from '../dados/model';
import { salvar } from '../dados/storage';
import type { Pagina } from '../pagina/modelo';
import { $ } from '../ui/dom';
import { editor, page } from './estado';

export function status(s: 'salvando' | 'salvo' | 'erro' | 'leitura'): void {
  $('salvo').textContent = {
    salvando: 'Salvando…', salvo: 'Salvo',
    erro: 'Não foi possível salvar. Exporte o PNG para não perder.',
    leitura: 'Não foi possível ler o que estava salvo.',
  }[s];
  $('salvo').classList.toggle('erro', s === 'erro' || s === 'leitura');
}

/** Miniatura do desenho aberto. */
export function thumbnail(): string {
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

export const salvaQuadro = new Autosave<Quadro>((quadro) => salvar({ quadro, quadroThumb: thumbnail() }), status);
export const salvaPagina = new Autosave<Pagina>((pagina) => salvar({ pagina, paginaThumb: page.thumbnail() }), status);
/** Grava agora tudo o que estiver pendente. Devolve false se algo falhou. */
export const saveNow = async (): Promise<boolean> => {
  const [a, b] = await Promise.all([salvaQuadro.flush(), salvaPagina.flush()]);
  return a && b;
};
addEventListener('pagehide', () => void saveNow());
document.addEventListener('visibilitychange', () => { if (document.hidden) void saveNow(); });
