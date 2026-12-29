import type { Quadro } from './model';
import { newHq, type Hq, type Pagina } from '../pagina/modelo';

export interface QuadroMeta { id: string; name: string; width: number; height: number; updatedAt: number; thumb: string }
export interface PaginaSalva { id: string; pagina: Pagina; thumb: string }

let opening: Promise<IDBDatabase> | null = null;

const wrap = <T>(req: IDBRequest<T>): Promise<T> => new Promise((ok, fail) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});

function db(): Promise<IDBDatabase> {
  if (!opening) {
    const req = indexedDB.open('quadrinhos', 3);
    req.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) {
        req.result.createObjectStore('quadros', { keyPath: 'id' });
        req.result.createObjectStore('indice', { keyPath: 'id' });
      }
      if (e.oldVersion < 2) req.result.createObjectStore('paginas', { keyPath: 'id' });
      if (e.oldVersion < 3) req.result.createObjectStore('hqs', { keyPath: 'id' });
    };
    opening = wrap(req).then((d) => {
      // Outra aba com uma versão mais nova do app precisa atualizar o banco.
      d.onversionchange = () => { d.close(); opening = null; };
      return d;
    });
    opening.catch(() => { opening = null; });
  }
  return opening;
}

async function write(run: (tx: IDBTransaction) => void): Promise<void> {
  const tx = (await db()).transaction(['quadros', 'indice', 'paginas', 'hqs'], 'readwrite');
  run(tx);
  await new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

export interface Lote { quadro?: Quadro; quadroThumb?: string; pagina?: Pagina; paginaThumb?: string }

/** Grava tudo junto ou nada: a página nunca aponta para um desenho que não foi salvo. */
export const salvar = ({ quadro, quadroThumb = '', pagina, paginaThumb = '' }: Lote): Promise<void> => write((tx) => {
  if (quadro) {
    tx.objectStore('quadros').put(quadro);
    const { id, name, width, height, updatedAt } = quadro;
    tx.objectStore('indice').put({ id, name, width, height, updatedAt, thumb: quadroThumb } satisfies QuadroMeta);
  }
  if (pagina) tx.objectStore('paginas').put({ id: pagina.id, pagina, thumb: paginaThumb } satisfies PaginaSalva);
});

export const deleteQuadro = (id: string): Promise<void> => write((tx) => {
  tx.objectStore('quadros').delete(id);
  tx.objectStore('indice').delete(id);
});

// ---- HQs ----
// Cada mudança relê a HQ dentro da própria transação: duas abas abertas não
// apagam as páginas uma da outra.

async function editarHq(id: string, mudar: (hq: Hq, tx: IDBTransaction) => Hq): Promise<Hq> {
  let nova: Hq | null = null;
  await write((tx) => {
    const hqs = tx.objectStore('hqs');
    const req = hqs.get(id) as IDBRequest<Hq | undefined>;
    req.onsuccess = () => {
      if (!req.result) return;
      nova = { ...mudar(req.result, tx), updatedAt: Date.now() };
      hqs.put(nova);
    };
  });
  if (!nova) throw new Error(`HQ ${id} não encontrada`);
  return nova;
}

export const criarHq = (hq: Hq, pagina: Pagina): Promise<void> => write((tx) => {
  tx.objectStore('hqs').put(hq);
  tx.objectStore('paginas').put({ id: pagina.id, pagina, thumb: '' } satisfies PaginaSalva);
});

export const renomearHq = (id: string, name: string): Promise<Hq> => editarHq(id, (hq) => ({ ...hq, name }));

/** Acrescenta a página logo depois de `depoisDe` (ou no fim). */
export const adicionarPagina = (hqId: string, pagina: Pagina, depoisDe: string | null): Promise<Hq> => editarHq(hqId, (hq, tx) => {
  tx.objectStore('paginas').put({ id: pagina.id, pagina, thumb: '' } satisfies PaginaSalva);
  const i = depoisDe ? hq.paginas.indexOf(depoisDe) : -1, at = i < 0 ? hq.paginas.length : i + 1;
  return { ...hq, paginas: [...hq.paginas.slice(0, at), pagina.id, ...hq.paginas.slice(at)] };
});

export const moverPagina = (hqId: string, id: string, para: number): Promise<Hq> => editarHq(hqId, (hq) => {
  if (!hq.paginas.includes(id)) return hq;
  const paginas = hq.paginas.filter((p) => p !== id);
  paginas.splice(para, 0, id);
  return { ...hq, paginas };
});

/** Só a página: os desenhos dela passam a ser quadros avulsos. */
export const deletePagina = (hqId: string, id: string): Promise<Hq> => editarHq(hqId, (hq, tx) => {
  tx.objectStore('paginas').delete(id);
  return { ...hq, paginas: hq.paginas.filter((p) => p !== id) };
});

/** A HQ e as páginas dela; os desenhos passam a ser quadros avulsos. */
export const deleteHq = (id: string): Promise<void> => write((tx) => {
  const hqs = tx.objectStore('hqs');
  const req = hqs.get(id) as IDBRequest<Hq | undefined>;
  req.onsuccess = () => {
    for (const p of req.result?.paginas ?? []) tx.objectStore('paginas').delete(p);
    hqs.delete(id);
  };
});

/**
 * Junta numa HQ as páginas que não estão em nenhuma. É o que traz as páginas
 * criadas antes de existirem HQs. Os ids começam pela data: ordenar por id é
 * ordenar por criação.
 */
export const adotarPaginasSoltas = (): Promise<void> => write((tx) => {
  const hqs = tx.objectStore('hqs');
  const reqHqs = hqs.getAll() as IDBRequest<Hq[]>;
  const reqIds = tx.objectStore('paginas').getAllKeys() as IDBRequest<string[]>;
  reqIds.onsuccess = () => {
    const used = new Set(reqHqs.result.flatMap((h) => h.paginas));
    const soltas = reqIds.result.filter((id) => !used.has(id)).sort();
    if (soltas.length) hqs.put(newHq(reqHqs.result.length ? 'Páginas recuperadas' : 'Minha HQ', soltas));
  };
});

export async function loadQuadro(id: string): Promise<Quadro | undefined> {
  return wrap((await db()).transaction('quadros').objectStore('quadros').get(id) as IDBRequest<Quadro | undefined>);
}

export interface HqSalva { hq: Hq; paginas: PaginaSalva[] }

/** HQs com suas páginas em ordem; os quadros avulsos e os que já estão em alguma página. */
export async function listar(): Promise<{ hqs: HqSalva[]; avulsos: QuadroMeta[]; usados: QuadroMeta[] }> {
  const tx = (await db()).transaction(['indice', 'paginas', 'hqs']);
  const [hqs, paginas, quadros] = await Promise.all([
    wrap(tx.objectStore('hqs').getAll() as IDBRequest<Hq[]>),
    wrap(tx.objectStore('paginas').getAll() as IDBRequest<PaginaSalva[]>),
    wrap(tx.objectStore('indice').getAll() as IDBRequest<QuadroMeta[]>),
  ]);
  const byId = new Map(paginas.map((p) => [p.id, p]));
  const used = new Set(paginas.flatMap((p) => p.pagina.frames.map((f) => f.quadroId)));
  const recente = (h: HqSalva) => Math.max(h.hq.updatedAt, ...h.paginas.map((p) => p.pagina.updatedAt));
  quadros.sort((a, b) => b.updatedAt - a.updatedAt);
  return {
    hqs: hqs
      .map((hq) => ({ hq, paginas: hq.paginas.flatMap((id) => byId.get(id) ?? []) }))
      .sort((a, b) => recente(b) - recente(a)),
    avulsos: quadros.filter((q) => !used.has(q.id)),
    usados: quadros.filter((q) => used.has(q.id)),
  };
}
