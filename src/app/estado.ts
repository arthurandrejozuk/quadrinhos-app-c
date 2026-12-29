import { newHq, type Hq } from '../pagina/modelo';
import { loadQuadro } from '../dados/storage';
import { Editor } from '../desenho/editor';
import { PageEditor } from '../pagina/editor';
import { $ } from '../ui/dom';

/** Opções no endereço, como ?medidor. */
export const params = new URLSearchParams(location.search);

export const editor = new Editor($<HTMLCanvasElement>('tela'), params.has('baixa-latencia'));
export const page = new PageEditor($<HTMLCanvasElement>('tela-pagina'), loadQuadro);

/** O que está aberto agora. É o único estado compartilhado entre as partes da tela. */
export const estado = {
  tela: 'desenho' as 'pagina' | 'desenho',
  /** Quadro da página que está sendo desenhado; null num quadro avulso. */
  naPagina: null as string | null,
  /** HQ aberta. Só vale quando há uma página aberta. */
  hq: newHq('Minha HQ', []) as Hq,
  /** Abrir não é editar: enquanto verdadeiro, mudanças não disparam salvamento. */
  abrindo: true,
};

/** Número da página dentro da HQ, a partir de 1. */
export const numero = (id = page.pagina.id) => estado.hq.paginas.indexOf(id) + 1;

/** O editor da tela visível: os dois têm desfazer, zoom e enquadrar. */
export const ativo = () => (estado.tela === 'pagina' ? page : editor);
