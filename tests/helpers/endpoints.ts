// Taula de tots els endpoints de l'API amb una petició vàlida de cadascun. Un test comprova
// que no en falti cap: en afegir una ruta nova, cal afegir-la aquí, i així hereta les proves
// de sessió, permisos, aïllament entre agències i validació.

import { randomUUID } from 'node:crypto';
import type { Metode } from './api';

/** Identificadors de les dades d'una agència. */
export type Ids = Record<string, string>;

export interface Endpoint {
  metode: Metode;
  /** Ruta del fitxer, com a `src/app/api`. */
  ruta: string;
  /** Petició concreta, amb `{clau}` per a cada identificador. */
  url: string;
  /**
   * Si el comptable hi té accés, segons docs/requirements.md §2.2. L'administrador i el
   * gestor les poden fer totes. Escrit a mà a posta: si es llegís de `rbac.ts`, un error en
   * aquella taula no es detectaria.
   */
  comptable: boolean;
  /** Cos vàlid: així la petició arriba fins a la base de dades. */
  cos?: (ids: Ids) => unknown;
}

const SI = true;
const NO = false;

const e = (metode: Metode, ruta: string, url: string, comptable: boolean, cos?: Endpoint['cos']): Endpoint => ({
  metode,
  ruta,
  url,
  comptable,
  cos,
});

export const propietatNova = (referencia: string) => ({ referencia, tipus: 'edifici', adreca: 'Nova 1' });
export const contracteNou = (ids: Ids) => ({
  unitatId: ids.unitat,
  dataInici: '2026-01-01',
  renda: 700,
  inquilinsIds: [ids.inquili],
});
export const despesaNova = (ids: Ids) => ({
  propietatId: ids.propietat,
  concepte: 'Pintura',
  import: 50,
  dataDespesa: '2026-02-01',
});
export const pagamentNou = (ids: Ids) => ({
  contracteId: ids.contracte,
  concepte: 'Lloguer',
  import: 10,
  dataVenciment: '2026-02-01',
});
export const documentNou = (ids: Ids) => ({
  entitat: 'propietat',
  entitatId: ids.propietat,
  nom: 'a.pdf',
  mime: 'application/pdf',
  mida: 4,
});

const CONCEPTE = '/contractes/[id]/conceptes/[concepteId]';
const CONCEPTE_URL = '/contractes/{contracte}/conceptes/{concepte}';

export const ENDPOINTS: Endpoint[] = [
  e('GET', '/propietats', '/propietats', SI),
  e('POST', '/propietats', '/propietats', NO, () => propietatNova(randomUUID())),
  e('GET', '/propietats/[id]', '/propietats/{propietat}', SI),
  e('PATCH', '/propietats/[id]', '/propietats/{propietat}', NO, () => ({ notes: 'x' })),
  e('DELETE', '/propietats/[id]', '/propietats/{propietat}', NO),
  e('GET', '/propietats/[id]/titulars', '/propietats/{propietat}/titulars', SI),
  e('GET', '/propietats/[id]/unitats', '/propietats/{propietat}/unitats', SI),
  e('POST', '/propietats/[id]/unitats', '/propietats/{propietat}/unitats', NO, () => ({ referencia: randomUUID() })),
  e('GET', '/propietats/[id]/unitats/[unitatId]', '/propietats/{propietat}/unitats/{unitat}', SI),
  e('PATCH', '/propietats/[id]/unitats/[unitatId]', '/propietats/{propietat}/unitats/{unitat}', NO, () => ({
    planta: '9',
  })),
  e('DELETE', '/propietats/[id]/unitats/[unitatId]', '/propietats/{propietat}/unitats/{unitat}', NO),

  e('GET', '/propietaris', '/propietaris', SI),
  e('POST', '/propietaris', '/propietaris', NO, () => ({ nom: 'Nou' })),
  e('GET', '/propietaris/[id]', '/propietaris/{propietari}', SI),
  e('PATCH', '/propietaris/[id]', '/propietaris/{propietari}', NO, () => ({ nom: 'Canviat' })),
  e('DELETE', '/propietaris/[id]', '/propietaris/{propietari}', NO),
  e('GET', '/propietaris/[id]/propietats', '/propietaris/{propietari}/propietats', SI),

  e('GET', '/inquilins', '/inquilins', SI),
  e('POST', '/inquilins', '/inquilins', NO, () => ({ nom: 'Nou' })),
  e('GET', '/inquilins/[id]', '/inquilins/{inquili}', SI),
  e('PATCH', '/inquilins/[id]', '/inquilins/{inquili}', NO, () => ({ nom: 'Canviat' })),
  e('DELETE', '/inquilins/[id]', '/inquilins/{inquili}', NO),
  e('GET', '/inquilins/[id]/portal', '/inquilins/{inquili}/portal', SI),
  e('POST', '/inquilins/[id]/portal', '/inquilins/{inquili}/portal', NO),
  e('DELETE', '/inquilins/[id]/portal', '/inquilins/{inquili}/portal', NO),

  e('GET', '/contractes', '/contractes', SI),
  e('POST', '/contractes', '/contractes', NO, contracteNou),
  e('GET', '/contractes/avisos', '/contractes/avisos', SI),
  e('GET', '/contractes/[id]', '/contractes/{contracte}', SI),
  e('PATCH', '/contractes/[id]', '/contractes/{contracte}', NO, () => ({ moblat: true })),
  e('DELETE', '/contractes/[id]', '/contractes/{contracte}', NO),
  e('POST', '/contractes/[id]/resoldre', '/contractes/{contracte}/resoldre', NO, () => ({
    motiuResolucio: 'x',
    dataResolucio: '2026-06-30',
  })),
  e('GET', '/contractes/[id]/conceptes', '/contractes/{contracte}/conceptes', SI),
  e('POST', '/contractes/[id]/conceptes', '/contractes/{contracte}/conceptes', NO, () => ({
    tipus: 'ibi',
    import: 5,
    vigentDesDe: '2026-03-01',
  })),
  e('POST', `${CONCEPTE}/modificar`, `${CONCEPTE_URL}/modificar`, NO, () => ({ import: 99, dataEfecte: '2026-04-01' })),
  e('POST', `${CONCEPTE}/baixa`, `${CONCEPTE_URL}/baixa`, NO, () => ({ dataEfecte: '2026-05-01' })),
  e('GET', '/contractes/[id]/garanties', '/contractes/{contracte}/garanties', SI),
  e('POST', '/contractes/[id]/garanties', '/contractes/{contracte}/garanties', NO, () => ({ tipus: 'altres' })),
  e('DELETE', '/contractes/[id]/garanties/[garantiaId]', '/contractes/{contracte}/garanties/{garantia}', NO),

  e('GET', '/pagaments', '/pagaments', SI),
  e('POST', '/pagaments', '/pagaments', SI, pagamentNou),
  e('POST', '/pagaments/generar', '/pagaments/generar', SI, () => ({ periode: '2026-08' })),
  e('POST', '/pagaments/remeses', '/pagaments/remeses', SI, (ids) => ({
    referencia: randomUUID(),
    pagamentsIds: [ids.pagament],
  })),
  e('GET', '/pagaments/[id]', '/pagaments/{pagament}', SI),
  e('PATCH', '/pagaments/[id]', '/pagaments/{pagament}', SI, () => ({ concepte: 'Canviat' })),
  e('DELETE', '/pagaments/[id]', '/pagaments/{pagament}', SI),
  e('POST', '/pagaments/[id]/cobrar', '/pagaments/{pagament}/cobrar', SI, () => ({
    dataCobrament: '2026-02-02',
    metode: 'efectiu',
  })),

  e('GET', '/liquidacions', '/liquidacions', SI),
  e('POST', '/liquidacions', '/liquidacions', SI, (ids) => ({
    periodeInici: '2025-01-01',
    periodeFi: '2025-01-31',
    propietariId: ids.propietari,
  })),
  e('GET', '/liquidacions/[id]', '/liquidacions/{liquidacio}', SI),
  e('DELETE', '/liquidacions/[id]', '/liquidacions/{liquidacio}', SI),
  e('POST', '/liquidacions/[id]/pagar', '/liquidacions/{liquidacio}/pagar', SI, () => ({ dataPagament: '2026-03-05' })),

  e('GET', '/despeses', '/despeses', SI),
  e('POST', '/despeses', '/despeses', SI, despesaNova),
  e('GET', '/despeses/[id]', '/despeses/{despesa}', SI),
  e('PATCH', '/despeses/[id]', '/despeses/{despesa}', SI, () => ({ notes: 'x' })),
  e('DELETE', '/despeses/[id]', '/despeses/{despesa}', SI),

  e('GET', '/incidencies', '/incidencies', SI),
  e('POST', '/incidencies', '/incidencies', NO, (ids) => ({ unitatId: ids.unitat, titol: 'Nova' })),
  e('GET', '/incidencies/[id]', '/incidencies/{incidencia}', SI),
  e('PATCH', '/incidencies/[id]', '/incidencies/{incidencia}', NO, () => ({ titol: 'Canviat' })),
  e('DELETE', '/incidencies/[id]', '/incidencies/{incidencia}', NO),
  e('POST', '/incidencies/[id]/resoldre', '/incidencies/{incidencia}/resoldre', NO, () => ({ costFinal: 1 })),
  e('GET', '/incidencies/[id]/comentaris', '/incidencies/{incidencia}/comentaris', SI),
  e('POST', '/incidencies/[id]/comentaris', '/incidencies/{incidencia}/comentaris', NO, () => ({ text: 'x' })),

  e('GET', '/documents', '/documents?entitat=propietat&entitatId={propietat}', SI),
  e('POST', '/documents', '/documents', NO, documentNou),
  e('PATCH', '/documents/[id]', '/documents/{document}', NO, () => ({ visibleLlogater: true })),
  e('DELETE', '/documents/[id]', '/documents/{document}', NO),
  e('POST', '/documents/[id]/completar', '/documents/{document}/completar', NO),
  e('PUT', '/documents/[id]/parts/[idx]', '/documents/{document}/parts/0', NO, () => Buffer.from('hola')),
  e('GET', '/documents/[id]/parts/[idx]', '/documents/{document}/parts/0', SI),

  e('GET', '/informes/dashboard', '/informes/dashboard', SI),
  e('GET', '/informes/llistats/[informe]', '/informes/llistats/ingressos?format=csv', SI),
  e('GET', '/informes/[recurs]/export', '/informes/propietaris/export?format=csv', SI),
];

export const nomEndpoint = (endpoint: Endpoint) => `${endpoint.metode} ${endpoint.ruta}`;

export const omplirUrl = (url: string, ids: Ids) =>
  url.replace(/\{(\w+)\}/g, (_, clau: string) => encodeURIComponent(ids[clau]));

/** Endpoints sobre una fitxa concreta (amb un identificador a la ruta). */
export const ENDPOINTS_AMB_ID = ENDPOINTS.filter((x) => x.url.includes('/{'));

const CLAUS = [...new Set(ENDPOINTS.flatMap((x) => [...x.url.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))), 'inquili'];

/** Un valor per a cada identificador que fan servir les peticions. */
export const idsAmb = (valor: () => string): Ids => Object.fromEntries(CLAUS.map((clau) => [clau, valor()]));
