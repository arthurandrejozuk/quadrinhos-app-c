/** Atalhos para achar elementos do index.html pelo id. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const input = (id: string) => $<HTMLInputElement>(id);

/** Preferências pequenas. Sem acesso ao armazenamento, o app segue sem elas. */
export const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* só preferências */ } },
};
