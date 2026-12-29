export interface PaginaPdf {
  /** Tamanho impresso, em pontos (1/72 de polegada). */
  largura: number;
  altura: number;
  desenhar: () => Promise<HTMLCanvasElement>;
}

const FAIXA = 256;

/**
 * Comprime a imagem sem perda, em faixas, para não segurar a página inteira
 * descomprimida na memória do celular. Usa o filtro "Up" do PNG, que o PDF entende.
 */
async function comprimir(canvas: HTMLCanvasElement): Promise<Blob> {
  const ctx = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  const stream = new CompressionStream('deflate');
  const pronto = new Response(stream.readable).blob();
  const writer = stream.writable.getWriter();
  const escrever = async () => {
    let acima = new Uint8Array(w * 3);
    let linha = new Uint8Array(w * 3);
    for (let y0 = 0; y0 < h; y0 += FAIXA) {
      const n = Math.min(FAIXA, h - y0);
      const { data } = ctx.getImageData(0, y0, w, n);
      const out = new Uint8Array(n * (w * 3 + 1));
      let i = 0, o = 0;
      for (let y = 0; y < n; y++) {
        out[o++] = 2;
        for (let x = 0; x < w * 3; x += 3, i += 4) {
          linha[x] = data[i]; linha[x + 1] = data[i + 1]; linha[x + 2] = data[i + 2];
          out[o++] = linha[x] - acima[x];
          out[o++] = linha[x + 1] - acima[x + 1];
          out[o++] = linha[x + 2] - acima[x + 2];
        }
        [acima, linha] = [linha, acima];
      }
      await writer.write(out);
    }
    await writer.close();
  };
  return (await Promise.all([pronto, escrever()]))[0];
}

/** Texto em UTF-16, para acentos no título. */
const texto = (s: string): string =>
  `<FEFF${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;

/** Uma imagem por página, ocupando a folha toda. */
export async function gerarPdf(titulo: string, paginas: readonly PaginaPdf[], progresso: (n: number) => void): Promise<Blob> {
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const add = (p: string | Uint8Array<ArrayBuffer> | Blob) => {
    const part = typeof p === 'string' ? new TextEncoder().encode(p) : p;
    parts.push(part);
    pos += part instanceof Blob ? part.size : part.byteLength;
  };
  const obj = (n: number, ...body: (string | Blob)[]) => {
    offsets[n] = pos;
    add(`${n} 0 obj\n`);
    body.forEach(add);
    add('\nendobj\n');
  };

  add('%PDF-1.4\n%');
  add(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // avisa que o arquivo é binário
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title ${texto(titulo)} >>`);
  for (const [i, p] of paginas.entries()) {
    progresso(i + 1);
    const canvas = await p.desenhar();
    const { width, height } = canvas;
    const imagem = await comprimir(canvas);
    canvas.width = canvas.height = 0;
    const n = 4 + i * 3, l = p.largura.toFixed(2), a = p.altura.toFixed(2);
    const conteudo = `q ${l} 0 0 ${a} 0 0 cm /Im Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${l} ${a}] /Contents ${n + 1} 0 R /Resources << /XObject << /Im ${n + 2} 0 R >> >> >>`);
    obj(n + 1, `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 `
      + `/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${width} >> /Length ${imagem.size} >>\nstream\n`,
    imagem, '\nendstream');
  }
  const xref = pos, total = offsets.length;
  add(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) add(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  add(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
