import { $ } from '../ui/dom';
import { editor, params } from './estado';

// ---- medidor de atraso (tecla M ou ?medidor) ----

let meter = 0;
export function toggleMeter(): void {
  $('medidor').hidden = !$('medidor').hidden;
  clearInterval(meter);
  if ($('medidor').hidden) return;
  const update = () => {
    const l = [...editor.latency].sort((a, b) => a - b);
    $('medidor').textContent = l.length
      ? `Atraso do traço: ${l[l.length >> 1].toFixed(1)} ms (típico)\nPiores 5%: ${l[Math.floor(l.length * 0.95)].toFixed(1)} ms ou mais`
      : 'Desenhe para medir o atraso';
  };
  update();
  meter = window.setInterval(update, 300);
}
if (params.has('medidor')) toggleMeter();
