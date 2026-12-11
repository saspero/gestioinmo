// PDF d'un rebut que l'inquilí es baixa del portal: A4 vertical, amb el desglossament i
// l'estat. Si encara no està pagat, hi consta que no val com a justificant de pagament.

import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import type { RebutDetallPortal } from '../../../lib/db/portal';
import { formatValor } from '../../../lib/validations/informes';
import { ETIQUETA_REBUT_PORTAL } from '../../../lib/validations/portal';
import { textPdf } from './pdf-informe';

const AMPLADA = 595;
const ALCADA = 842;
const MARGE = 56;
const ESPAI = AMPLADA - 2 * MARGE;

const data = (iso: string) => iso.split('-').reverse().join('/');
const euros = (valor: string) => formatValor(Number(valor), 'import');

function enLinies(text: string, font: PDFFont, mida: number, amplada: number): string[] {
  const hiCap = (tros: string) => font.widthOfTextAtSize(tros, mida) <= amplada;
  const linies: string[] = [];
  let actual = '';
  for (let paraula of textPdf(text.replace(/\s+/g, ' ')).split(' ')) {
    const provada = actual ? `${actual} ${paraula}` : paraula;
    if (hiCap(provada)) {
      actual = provada;
      continue;
    }
    if (actual) linies.push(actual);
    // Una paraula més llarga que la línia es parteix.
    while (!hiCap(paraula)) {
      let tall = paraula.length - 1;
      while (tall > 1 && !hiCap(paraula.slice(0, tall))) tall--;
      linies.push(paraula.slice(0, tall));
      paraula = paraula.slice(tall);
    }
    actual = paraula;
  }
  linies.push(actual);
  return linies;
}

interface OpcionsText {
  mida?: number;
  lletra?: PDFFont;
  suau?: boolean;
  x?: number;
  amplada?: number;
}

export async function rebutAPdf(
  rebut: RebutDetallPortal,
  agencia: { nom: string; nif: string; adreca: string },
  inquili: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(textPdf(`Rebut ${rebut.concepte}`));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const negreta = await doc.embedFont(StandardFonts.HelveticaBold);
  const gris = rgb(0.45, 0.45, 0.45);
  let pagina = doc.addPage([AMPLADA, ALCADA]);
  let y = ALCADA - MARGE;

  const salta = (alcada: number) => {
    y -= alcada;
    if (y < MARGE) {
      pagina = doc.addPage([AMPLADA, ALCADA]);
      y = ALCADA - MARGE;
    }
  };
  const escriu = (text: string, opcions: OpcionsText = {}) => {
    const { mida = 10, lletra = font, suau = false, x = MARGE, amplada = ESPAI } = opcions;
    for (const linia of enLinies(text, lletra, mida, amplada)) {
      pagina.drawText(linia, { x, y, size: mida, font: lletra, color: suau ? gris : rgb(0, 0, 0) });
      salta(mida * 1.5);
    }
  };
  const filet = () => {
    pagina.drawLine({
      start: { x: MARGE, y: y + 4 },
      end: { x: AMPLADA - MARGE, y: y + 4 },
      thickness: 0.5,
      color: rgb(0.8, 0.8, 0.8),
    });
    salta(14);
  };
  const ambImport = (text: string, valor: string, lletra: PDFFont) => {
    const importText = textPdf(euros(valor));
    const x = AMPLADA - MARGE - lletra.widthOfTextAtSize(importText, 10);
    pagina.drawText(importText, { x, y, size: 10, font: lletra });
    escriu(text, { lletra, amplada: ESPAI - 100 });
    salta(3);
  };

  escriu(agencia.nom, { mida: 13, lletra: negreta });
  if (agencia.nif) escriu(`NIF ${agencia.nif}`, { mida: 9, suau: true });
  if (agencia.adreca) escriu(agencia.adreca, { mida: 9, suau: true });
  salta(20);

  escriu('Rebut', { mida: 18, lletra: negreta });
  salta(6);
  const dades = [
    ['Concepte', rebut.concepte],
    ['Inquilí', inquili],
    ['Immoble', rebut.adreca],
    ['Venciment', data(rebut.dataVenciment)],
    ['Estat', ETIQUETA_REBUT_PORTAL[rebut.estat]],
  ];
  if (rebut.estat === 'pagat' && rebut.dataCobrament) dades.push(['Data de pagament', data(rebut.dataCobrament)]);
  for (const [etiqueta, valor] of dades) {
    pagina.drawText(textPdf(etiqueta), { x: MARGE, y, size: 10, font, color: gris });
    escriu(valor, { x: MARGE + 110, amplada: ESPAI - 110 });
    salta(2);
  }
  salta(12);

  filet();
  const linies = rebut.linies.length > 0 ? rebut.linies : [{ descripcio: rebut.concepte, import: rebut.import }];
  for (const linia of linies) ambImport(linia.descripcio, linia.import, font);
  filet();
  ambImport('Total', rebut.import, negreta);

  if (rebut.estat !== 'pagat') {
    salta(16);
    escriu('Aquest rebut encara no consta com a pagat: no serveix com a justificant de pagament.', {
      mida: 9,
      suau: true,
    });
  }
  return doc.save();
}
