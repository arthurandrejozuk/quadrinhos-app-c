import { $ } from './dom';

let avisoTimer = 0;
export function aviso(msg: string, ms = 3500): void {
  $('aviso').textContent = msg;
  $('aviso').hidden = false;
  clearTimeout(avisoTimer);
  avisoTimer = window.setTimeout(() => { $('aviso').hidden = true; }, ms);
}
