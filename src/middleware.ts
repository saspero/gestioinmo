// Protecció de rutes (docs/agents/AGENT_AUTH.md §3, docs/architecture.md §7).
//
// Corre en Edge Runtime: només importa `./lib/auth/jwt` (jose + zod, sense dependències
// de Node natives). No importa `./lib/auth/session` ni `./lib/auth/tenant-context`
// perquè arrosseguen `pg`, que no és compatible amb Edge Runtime i obriria connexions
// directes a PostgreSQL des del middleware — prohibit per docs/architecture.md §1/§7.
// Per això `AUTH_COOKIE_NAME` es duplica aquí com a constant literal en lloc
// d'importar-la de `session.ts`; ha de coincidir amb el valor exportat allà.
//
// Comprovació de revocació de sessió: es confia en l'`exp` del JWT (`verifyToken` ja el
// valida) i NO es consulta `tenant_user_sessions` a cada petició, tal com documenta
// `isSessionActive` a `session.ts` — aquesta consulta es reserva per a operacions
// sensibles fetes des de Server Actions/route handlers, no des del middleware d'Edge.

import { NextResponse, type NextRequest } from 'next/server';
import { verifyPortalToken, verifyToken } from './lib/auth/jwt';

/** Ha de coincidir amb `AUTH_COOKIE_NAME` de `src/lib/auth/session.ts`. */
const AUTH_COOKIE_NAME = 'gestinmo_session';

/** Ha de coincidir amb `PORTAL_COOKIE_NAME` de `src/lib/auth/portal.ts`. */
const PORTAL_COOKIE_NAME = 'gestinmo_portal';

const LOGIN_PATH = '/login';
const RUTES_PUBLIQUES = [LOGIN_PATH, '/recuperar', '/restablir'];
const PORTAL_LOGIN_PATH = '/portal/login';
const PORTAL_RUTES_PUBLIQUES = [PORTAL_LOGIN_PATH, '/portal/recuperar', '/portal/activar'];
const COMPTE_PATH = '/compte';

/**
 * Headers interns via els quals el middleware propaga la identitat ja verificada als
 * route handlers (`docs/architecture.md` §7.4: reben el payload del JWT ja verificat,
 * no el re-verifiquen). Sobreescrits sempre aquí — mai llegits d'una petició entrant —
 * perquè un client no els pugui falsificar.
 */
const TENANT_ID_HEADER = 'x-tenant-id';
const USER_ID_HEADER = 'x-user-id';

const noAutenticat = () =>
  NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'No autenticat.' } }, { status: 401 });

/**
 * Un canvi (POST, PUT, PATCH, DELETE) que ve d'una altra web es rebutja (CSRF). Les cookies
 * `SameSite=Lax` ja no hi viatgen; això hi afegeix una segona barrera. Una petició sense
 * `Origin` no ve d'un navegador modern i, per tant, no porta la cookie d'una víctima.
 */
function vePerUnaAltraWeb(request: NextRequest): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return false;
  const origen = request.headers.get('origin');
  if (!origen) return request.headers.get('sec-fetch-site') === 'cross-site';
  try {
    return new URL(origen).host !== (request.headers.get('host') ?? request.nextUrl.host);
  } catch {
    return true; // `Origin: null` (iframe aïllat, fitxer local...)
  }
}

/**
 * Només s'executen els scripts que porten el nonce d'aquesta resposta: un script injectat en
 * una dada no s'executaria. Next.js llegeix el nonce de la capçalera de la petició i el posa
 * als seus. En desenvolupament, React necessita `eval`.
 */
function politicaContingut(nonce: string): string {
  const dev = process.env.NODE_ENV === 'development';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${dev ? ' ws:' : ''}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

const continuar = (headers: Headers) => NextResponse.next({ request: { headers } });

/** Portal del llogater: té cookie i login propis, i no val la sessió dels usuaris interns. */
async function middlewarePortal(request: NextRequest, headers: Headers): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (PORTAL_RUTES_PUBLIQUES.includes(pathname)) return continuar(headers);

  const token = request.cookies.get(PORTAL_COOKIE_NAME)?.value;
  if (token && (await verifyPortalToken(token))) return continuar(headers);
  return pathname.startsWith('/api/')
    ? noAutenticat()
    : NextResponse.redirect(new URL(PORTAL_LOGIN_PATH, request.url));
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  if (vePerUnaAltraWeb(request)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Petició no permesa.' } }, { status: 403 });
  }

  const politica = politicaContingut(btoa(crypto.randomUUID()));
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', politica);
  headers.delete(TENANT_ID_HEADER);
  headers.delete(USER_ID_HEADER);

  const resposta = await autoritzar(request, headers);
  resposta.headers.set('Content-Security-Policy', politica);
  return resposta;
}

async function autoritzar(request: NextRequest, headers: Headers): Promise<NextResponse> {
  if (/^(\/api)?\/portal(\/|$)/.test(request.nextUrl.pathname)) return middlewarePortal(request, headers);
  if (RUTES_PUBLIQUES.includes(request.nextUrl.pathname)) return continuar(headers);

  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  const payload = token ? await verifyToken(token) : null;

  if (payload?.canvi_contrasenya && request.nextUrl.pathname !== COMPTE_PATH) {
    // Contrasenya temporal: fins que no en triï una de pròpia, només pot ser a "El meu
    // compte". Les Server Actions d'aquesta pàgina (canvi i logout) s'hi publiquen.
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Cal canviar la contrasenya abans de continuar.' } },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL(COMPTE_PATH, request.url));
  }

  if (payload) {
    headers.set(TENANT_ID_HEADER, payload.tenant_id);
    headers.set(USER_ID_HEADER, payload.sub);
    return continuar(headers);
  }

  const { pathname } = request.nextUrl;

  // Format d'error estàndard d'docs/architecture.md §5.1/§5.2 (401 = no autenticat).
  if (pathname.startsWith('/api/')) {
    return noAutenticat();
  }

  const loginUrl = new URL(LOGIN_PATH, request.url);
  loginUrl.searchParams.set('from', pathname);
  return NextResponse.redirect(loginUrl);
}

// Protegeix totes les rutes de (dashboard) (arrel inclosa) i app/api/**.
// Les rutes de (auth) també hi passen, per rebre la CSP, però són públiques
// (`RUTES_PUBLIQUES`). Exclou els assets estàtics de Next.js, favicon i robots/sitemap.
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)',
  ],
};
