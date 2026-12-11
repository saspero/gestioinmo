/// <reference types="vite/types/importMeta.d.ts" />

// Crida els route handlers de `src/app/api/**` com ho faria Next.js: troba el fitxer de la
// ruta, en treu els paràmetres i li passa una `NextRequest` amb la cookie de sessió.

import { NextRequest } from 'next/server';
import { AUTH_COOKIE_NAME } from '@/lib/auth/session';

type Handler = (request: NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
type ModulRuta = Partial<Record<Metode, Handler>>;

export const METODES = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type Metode = (typeof METODES)[number];

const ARREL = '../../src/app/api';
const fitxers = import.meta.glob<ModulRuta>('../../src/app/api/**/route.ts');

/** `../../src/app/api/contractes/[id]/route.ts` → `/contractes/[id]`. */
const rutes = Object.entries(fitxers).map(([fitxer, carregar]) => ({
  ruta: fitxer.replace(ARREL, '').replace('/route.ts', ''),
  carregar,
}));

/** Totes les parelles mètode i ruta que exporta l'API, per exemple `GET /contractes/[id]`. */
export async function endpointsExistents(): Promise<string[]> {
  const trobats: string[] = [];
  for (const { ruta, carregar } of rutes) {
    const modul = await carregar();
    for (const metode of METODES) if (modul[metode]) trobats.push(`${metode} ${ruta}`);
  }
  return trobats.sort();
}

function resoldre(pathname: string) {
  const parts = pathname.split('/');
  const candidates = rutes.flatMap(({ ruta, carregar }) => {
    const segments = ruta.split('/');
    if (segments.length !== parts.length) return [];
    const params: Record<string, string> = {};
    for (const [i, segment] of segments.entries()) {
      const dinamic = /^\[(.+)\]$/.exec(segment);
      if (dinamic) params[dinamic[1]] = decodeURIComponent(parts[i]);
      else if (segment !== parts[i]) return [];
    }
    return [{ carregar, params }];
  });
  // Com Next.js: una ruta fixa (`/contractes/avisos`) passa davant d'una de dinàmica.
  candidates.sort((a, b) => Object.keys(a.params).length - Object.keys(b.params).length);
  if (!candidates[0]) throw new Error(`Cap ruta per a ${pathname}`);
  return candidates[0];
}

export interface Resposta {
  status: number;
  headers: Headers;
  text: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- cos JSON lliure, només en tests
  json: any;
}

function prepararCos(cos: unknown): BodyInit | undefined {
  if (cos === undefined) return undefined;
  if (Buffer.isBuffer(cos)) return new Uint8Array(cos);
  return typeof cos === 'string' ? cos : JSON.stringify(cos);
}

/** `cos`: un objecte s'envia com a JSON; un string o un Buffer, tal com és. */
export async function cridar(
  metode: Metode,
  url: string,
  token?: string | null,
  cos?: unknown,
  cookie = AUTH_COOKIE_NAME
): Promise<Resposta> {
  const request = new NextRequest(`http://localhost/api${url}`, {
    method: metode,
    headers: token ? { cookie: `${cookie}=${token}` } : {},
    body: prepararCos(cos),
  });
  const { carregar, params } = resoldre(request.nextUrl.pathname.replace('/api', ''));
  const handler = (await carregar())[metode];
  if (!handler) throw new Error(`${metode} ${url} no existeix`);

  const resposta = await handler(request, { params: Promise.resolve(params) });
  const text = await resposta.text();
  const esJson = resposta.headers.get('content-type')?.includes('application/json');
  return { status: resposta.status, headers: resposta.headers, text, json: esJson ? JSON.parse(text) : null };
}
