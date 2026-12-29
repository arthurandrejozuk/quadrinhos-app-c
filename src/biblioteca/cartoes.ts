import type { PaginaSalva, QuadroMeta } from '../dados/storage';
import { aviso } from '../ui/avisos';

interface Item { name: string; detalhe: string; thumb: string }
/** Folha em branco, para páginas que ainda não têm miniatura. */
export const folhaVazia = (p?: { width: number; height: number }) =>
  `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${p?.width ?? 2}' height='${p?.height ?? 3}'%3E%3Crect width='100%25' height='100%25' fill='white'/%3E%3C/svg%3E`;
export const itemQuadro = (m: QuadroMeta): Item => ({ name: m.name, detalhe: `${m.width} × ${m.height}`, thumb: m.thumb || folhaVazia(m) });

/** Miniatura clicável, usada nas listas de HQs, páginas e quadros. */
export function cartao(m: Item, atual: boolean, abrir: () => void, apagar?: () => Promise<void>): HTMLLIElement {
  const li = document.createElement('li');
  li.classList.toggle('atual', atual);
  const open = document.createElement('button');
  open.className = 'abrir';
  const img = new Image();
  img.src = m.thumb;
  img.alt = '';
  const name = document.createElement('b');
  name.textContent = m.name;
  const size = document.createElement('small');
  size.textContent = m.detalhe;
  open.append(img, name, size);
  open.onclick = abrir;
  li.append(open);
  if (apagar) {
    const del = document.createElement('button');
    del.className = 'apagar';
    del.textContent = 'Excluir';
    del.onclick = async () => {
      if (!del.classList.contains('certeza')) { del.classList.add('certeza'); del.textContent = 'Excluir de vez?'; return; }
      try { await apagar(); } catch (err) { console.error(err); aviso('Não foi possível excluir.'); }
    };
    li.append(del);
  }
  return li;
}

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export const comDesenho = (p: PaginaSalva) => p.pagina.frames.some((f) => f.quadroId);
