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

/** Portal del llogater: té cookie i login propis, i no val la sessió dels usuaris interns. */
async function middlewarePortal(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PORTAL_RUTES_PUBLIQUES.includes(pathname)) return NextResponse.next();

  const token = request.cookies.get(PORTAL_COOKIE_NAME)?.value;
  if (token && (await verifyPortalToken(token))) return NextResponse.next();
  return pathname.startsWith('/api/')
    ? noAutenticat()
    : NextResponse.redirect(new URL(PORTAL_LOGIN_PATH, request.url));
}

export async function middleware(request: NextRequest) {
  if (/^(\/api)?\/portal(\/|$)/.test(request.nextUrl.pathname)) return middlewarePortal(request);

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
    const headers = new Headers(request.headers);
    headers.set(TENANT_ID_HEADER, payload.tenant_id);
    headers.set(USER_ID_HEADER, payload.sub);
    return NextResponse.next({ request: { headers } });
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
// Exclou explícitament /login, /recuperar i /restablir (rutes de (auth)), assets estàtics de Next.js,
// favicon i el manifest/robots públics.
export const config = {
  matcher: [
    '/((?!login|recuperar|restablir|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)',
  ],
};
