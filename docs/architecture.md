# Gestinmo — Arquitectura tècnica

Font de veritat de les decisions d'arquitectura. Generat a partir de
[`CLAUDE.md`](../CLAUDE.md) i [`docs/requirements.md`](requirements.md) per l'agent
Arquitecte, i posat al dia amb el que s'ha construït (desembre de 2026). Els agents **UX
Designer**, **Database Engineer**, **Auth Specialist**, **API Engineer**, **UI
Components**, **Feature Developer**, **State & Data**, **QA** i **DevOps** han de seguir
aquest document; qualsevol desviació ha de tornar aquí abans d'implementar-se.

---

## 1. Decisions de stack

| Peça | Elecció | Per què | Implicacions |
|---|---|---|---|
| Framework | Next.js 15 (App Router) | Server Components per resoldre sessió i permisos al servidor abans de pintar res; route handlers per a l'API que consumeix el client. | Cap agent introdueix Pages Router ni un backend separat: tot viu dins `src/app`. |
| UI | React 19 + Tailwind + components propis a l'estil shadcn/ui | Primitives accessibles sense un sistema de disseny extern a mantenir. Diàlegs, pestanyes, menús, tooltips i avisos (toast) estan fets amb HTML i ARIA natius, sense Radix ni Sonner. | No s'afegeix cap altra llibreria de components (Material UI, Ant, Radix, etc.) ni `react-hook-form`. |
| Llenguatge | TypeScript `strict: true` | Domini amb diners, dates i estats: els errors de tipus s'han de detectar en build. | Cap `any` explícit; `unknown` + narrowing als límits. |
| BDD | PostgreSQL 16+ (Supabase com a proveïdor gestionat) | Schema-per-tenant necessita control total sobre `search_path` i DDL per schema. | Supabase només és infraestructura (hosting, backups, `pg_cron`). L'API pública de Supabase (Data API) està desactivada. |
| Accés BDD | `pg` directe, prepared statements | Multitenancy amb `search_path` per transacció no encaixa amb un ORM que assumeixi un schema fix. | Totes les queries a `src/lib/db/[domini].ts`; cap agent afegeix Prisma/Drizzle/Kysely. |
| Auth | JWT propi (`jose`, HS256) + `bcryptjs` + sessions a BD | El token porta `tenant_id`, `rol` i `jti`; cada petició comprova a `tenant_user_sessions` que la sessió segueix viva (§7). | Només `src/lib/auth/` toca `jose` i `bcryptjs`. |
| Validació | Zod | Una sola font de tipus i validació als límits (API, Server Actions). | Tipus inferits amb `z.infer`, schemas a `src/lib/validations/`. |
| Dades client | TanStack React Query v5 | Caché, invalidació i actualitzacions optimistes (cobrar un rebut, canviar l'estat d'una incidència). | Els components client només criden l'API a través dels hooks de `src/hooks/`. |
| Xifratge de dades | AES-256-GCM a l'aplicació (`node:crypto`) | La connexió amb Supabase encara no és postquàntica: la clau i les dades en clar no hi han de viatjar (§10). | Cap query fa servir `pgp_sym_*`; tot passa per `src/lib/crypto/xifratge.ts`. |
| PDF | `pdf-lib` | Genera els PDF dels informes al servidor, sense navegador ni serveis externs. | Només a `src/app/api/_lib/pdf-informe.ts`. |
| Correu | Resend (opcional) | Enviar enllaços de recuperació de contrasenya. | Sense `RESEND_API_KEY` i `EMAIL_FROM`, el correu s'escriu al registre del servidor (Vercel Logs). |
| Tests | Vitest + Testing Library | Integració nativa amb Vite i ràpid a CI. Els tests d'integració fan servir un PostgreSQL real. | Cap altre framework de test sense revisar aquest document. |
| Deploy | Vercel | Integració nativa amb Next.js i amb GitHub. Cada merge a `main` desplega a producció. | El middleware corre en Edge Runtime: no pot obrir connexions a PostgreSQL. |
| CI/CD | GitHub Actions | On viu el repositori. | Vegeu `docs/agents/AGENT_DEVOPS.md` i `.github/workflows/ci.yml`. |

**Multitenancy: per què schema-per-tenant i no una columna `tenant_id` amb RLS.** Els
requisits (§4) exigeixen aïllament total i auditable entre agències. Un schema separat
per tenant fa estructuralment impossible una fuita per un `WHERE tenant_id = ...`
oblidat. El cost (DDL per schema, provisioning més complex) es considera acceptable
donada la sensibilitat de les dades.

---

## 2. Estructura de carpetes `src/`

```
src/
├── middleware.ts                      # verifica el JWT (Edge) i força el canvi de contrasenya temporal
├── app/
│   ├── layout.tsx, providers.tsx      # lang="ca", QueryClientProvider, Toaster
│   ├── (auth)/
│   │   ├── login/page.tsx
│   │   ├── recuperar/page.tsx         # demanar un enllaç per correu
│   │   └── restablir/page.tsx         # triar contrasenya nova amb l'enllaç
│   ├── (dashboard)/
│   │   ├── layout.tsx                 # resol sessió, tenant i menú segons el rol
│   │   ├── _lib/                      # session.ts (getDashboardSession, getModuleAccess), forbidden.tsx, dashboard-shell.tsx
│   │   ├── page.tsx                   # redirigeix a /dashboard
│   │   ├── dashboard/page.tsx         # indicadors
│   │   ├── propietats/{page, nou, [id]}
│   │   ├── propietaris/{page, nou, [id]}
│   │   ├── inquilins/{page, nou, [id]}
│   │   ├── contractes/{page, nou, [id]}
│   │   ├── pagaments/{page, [id], remeses, liquidacions, liquidacions/[id]}
│   │   ├── despeses/{page, nou, [id]}
│   │   ├── incidencies/{page, nou, [id]}
│   │   ├── informes/{page, [informe]} # 8 informes, en pantalla, PDF i CSV
│   │   ├── configuracio/page.tsx      # només admin: agència i usuaris
│   │   └── compte/page.tsx            # el meu compte: canvi de contrasenya
│   ├── (portal)/                      # Portal del llogater (§3)
│   │   ├── _lib/session.ts            # getPortalSession
│   │   └── portal/{(public)/{login, recuperar, activar}, (privat)/{page, rebuts, incidencies, documents, compte}}
│   └── api/
│       ├── _lib/                      # auth.ts (authenticate), handler.ts, export.ts, pdf-informe.ts, pdf-rebut.ts
│       ├── propietats/…               # [id], [id]/titulars, [id]/unitats, [id]/unitats/[unitatId]
│       ├── propietaris/…, inquilins/… # [id], propietaris/[id]/propietats, inquilins/[id]/portal
│       ├── contractes/…               # [id], resoldre, conceptes, garanties, avisos
│       ├── pagaments/…                # [id], [id]/cobrar, generar, remeses
│       ├── liquidacions/…             # [id], [id]/pagar
│       ├── despeses/…, incidencies/…  # incidencies/[id]/comentaris, resoldre
│       ├── documents/…                # [id], [id]/parts/[idx], [id]/completar
│       ├── portal/…                   # incidencies, comentaris, documents, rebuts/[id]/pdf (sessió del portal)
│       └── informes/…                 # dashboard, llistats/[informe], [recurs]/export
├── components/
│   ├── ui/                            # primitives (botó, input, diàleg, pestanyes, toast...)
│   ├── shared/                        # DataTable, StatusBadge, EmptyState, ErrorState, LoadingSkeleton, ConfirmDialog, FormField, AppShell...
│   └── lib/utils.ts                   # cn()
├── features/
│   └── [modul]/                       # auth, configuracio, propietats, propietaris, inquilins, persones,
│       │                              # contractes, pagaments, liquidacions, despeses, incidencies, documents, informes, portal
│       ├── components/                # vistes del mòdul (llistat, detall, formularis)
│       ├── hooks/index.ts             # buit (vestigi): els hooks reals són a src/hooks/
│       ├── actions.ts                 # Server Actions (només auth, configuració i portal)
│       └── types.ts
├── hooks/
│   ├── api-client.ts                  # apiFetch: envelope { data, meta } / { error }
│   ├── query-client.ts                # configuració global de React Query
│   └── use-[recurs].ts                # hooks de lectura i mutació per recurs
├── lib/
│   ├── auth/                          # jwt, password, session (sessioVigent), tenant-context, rbac, recuperacio, portal
│   ├── crypto/xifratge.ts             # AES-256-GCM i hash de cerca
│   ├── db/                            # pool, una funció per operació i domini, pagination, pg-error, tenants
│   ├── validations/                   # schemas Zod per domini
│   ├── email.ts                       # enviament de correu (Resend o registre)
│   ├── portal-correus.ts              # invitació, recuperació i avisos del portal
│   ├── logger.ts
│   └── errors.ts                      # apiSuccess / apiError
└── types/
```

**Regla de propietat de directoris** (per evitar solapaments entre agents):

| Directori | Agent propietari |
|---|---|
| `src/middleware.ts`, `src/lib/auth/**`, `src/lib/crypto/**` | Auth Specialist |
| `src/app/api/**`, `src/lib/db/**`, `src/lib/validations/**` | API Engineer |
| `src/components/ui/**`, `src/components/shared/**` | UI Components |
| `src/features/[modul]/components|actions.ts|types.ts`, `src/app/(dashboard)/**`, `src/app/(auth)/**`, `src/app/(portal)/**` | Feature Developer |
| `src/hooks/**` | State & Data |
| `src/lib/logger.ts`, `src/lib/errors.ts`, `src/lib/email.ts`, `src/lib/portal-correus.ts`, `src/types/**` | Arquitecte (aquest document en defineix el contracte) |

### Portal del llogater (mòdul 3.9)

Aïllat de l'aplicació interna a cada capa:

- **Sessió pròpia**: cookie `gestinmo_portal`, JWT amb `rol: 'llogater'` i taules
  `public.portal_*`. `verifyToken` rebutja els tokens del portal i `verifyPortalToken` els
  dels usuaris interns. Dura 12 hores, sense renovació.
- **Accés a les dades**: `withPortalContext` (sense usuari intern: l'auditoria hi queda sense
  `usuari_id`) i `src/lib/db/portal.ts`, on cada consulta filtra per la persona de la sessió
  i només selecciona el que l'inquilí pot veure. Cap endpoint del portal fa servir les
  consultes dels mòduls interns per llegir fitxes.
- **API**: `/api/portal/**` passa sempre per `ambPortal` (`src/app/api/portal/_lib/portal.ts`),
  que comprova la sessió a la BD i, per a qualsevol canvi, que hi hagi un contracte actiu.
  Les pàgines llegeixen directament des de Server Components.
- **Un email a més d'una agència**: s'entra a la primera on la contrasenya coincideix. Qui
  posi la mateixa contrasenya a dues agències només podrà entrar a la més antiga.

---

## 3. Convencions de Next.js App Router

- **Route groups**: `(auth)` (login i recuperació de contrasenya, sense navegació),
  `(dashboard)` (aplicació interna, requereix sessió amb rol `admin`/`gestor`/`comptable`),
  `(portal)` (inquilins, amb credencials separades de `tenant_users`).
- **`layout.tsx`**: el de `(dashboard)` resol la sessió una sola vegada
  (`getDashboardSession`) i pinta el menú segons el rol.
- **Pàgines**: cada `page.tsx` és un Server Component que comprova el permís del mòdul
  (`getModuleAccess(modul, accio)`, que mostra `<Forbidden />` si no en té) i pinta la
  vista client del mòdul (`src/features/[modul]/components/*-view.tsx`).
- **Estats de càrrega i error**: no hi ha `loading.tsx` ni `error.tsx` per segment. Les
  vistes client mostren `LoadingSkeleton` mentre el hook carrega i `ErrorState` (amb
  "Torna-ho a provar") si falla.
- **Route handler vs Server Action**:
  - Els mòduls de domini (propietats, persones, contractes, pagaments, liquidacions,
    despeses, incidències, documents, informes) llegeixen i escriuen a través dels
    **route handlers** de `app/api/**`, cridats pels hooks de React Query. Això dona
    invalidació de caché i actualitzacions optimistes.
  - Les **Server Actions** (`features/*/actions.ts`) es reserven per a formularis que no
    passen per React Query: login, logout, canvi i recuperació de contrasenya (també les
    del portal), i configuració de l'agència i dels usuaris.
  - Mai es duplica lògica: tots dos camins criden la mateixa funció de `src/lib/db/`.
- **Metadata**: `metadata` per pàgina amb el títol del mòdul (`"Propietats · Gestinmo"`);
  `lang="ca"` a `app/layout.tsx`.

---

## 4. Server Components vs Client Components

**Per defecte, Server Component.** Un component només és Client Component
(`'use client'`) quan necessita com a mínim una d'aquestes coses: estat local, efectes,
event handlers, hooks de React Query o APIs del navegador.

**Patró de pàgina**: la pàgina (servidor) resol sessió, rol i permisos i passa a la vista
client només dades serialitzables (`id`, `canWrite`, etc.). La vista client carrega les
dades amb els hooks de `src/hooks/`. Mai es passen objectes de connexió a BD ni el JWT.

**Formularis**: els de domini fan servir el hook de mutació corresponent i mostren els
errors per camp que retorna l'API (`error.fields`). Els d'auth i configuració fan servir
`<form action={serverAction}>` amb `useActionState`.

---

## 5. Gestió d'errors

### 5.1 Format estàndard de resposta d'API (`app/api/**`)

```ts
// èxit
type ApiSuccess<T> = { data: T; meta?: { page: number; pageSize: number; total: number } };

// error
type ApiError = {
  error: {
    code: 'VALIDATION_ERROR' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND'
        | 'CONFLICT' | 'INTERNAL_ERROR';
    message: string;
    fields?: Record<string, string>; // detall per camp, ex: sortida de Zod
  };
};
```

Helpers centralitzats a `src/lib/errors.ts` (`apiError(code, message, fields?)`,
`apiSuccess(data, meta?)`) i a `src/app/api/_lib/handler.ts`, perquè cap route handler
construeixi l'envelope a mà.

### 5.2 Codis HTTP

| Codi | Ús |
|---|---|
| 400 | Validació Zod fallida |
| 401 | No autenticat (token absent, invàlid o expirat, sessió revocada o usuari desactivat) |
| 403 | Autenticat però sense permís segons la matriu de rols (`docs/requirements.md` §2.2), o amb una contrasenya temporal pendent de canviar |
| 404 | Recurs no trobat (o d'un altre tenant: mai es distingeix entre "no existeix" i "no és teu") |
| 409 | Conflicte amb una regla de negoci. `src/lib/db/pg-error.ts` tradueix l'error de PostgreSQL a un missatge llegible; `BusinessRuleError` fa el mateix per a les regles que comprova l'aplicació |
| 429 | Massa peticions seguides d'un mateix compte (§10) |
| 500 | Error inesperat: es registra amb `logger.error` i es retorna un missatge genèric |

### 5.3 Server Actions

Retornen un objecte d'estat compatible amb `useActionState` (missatge i errors per camp),
mai una excepció no controlada cap al client.

### 5.4 UI

`docs/ux-flows.md` defineix els missatges concrets per a cada `code` i regla de negoci.

---

## 6. Logging

### 6.1 Nivells

| Nivell | Ús |
|---|---|
| `debug` | Detall de desenvolupament, desactivat en producció |
| `info` | Esdeveniments normals rellevants (login correcte, tenant provisionat) |
| `warn` | Situacions recuperables però anòmales (login fallit, correu no enviat) |
| `error` | Excepcions no esperades (500), amb `stack` |

### 6.2 Format

JSON estructurat via `src/lib/logger.ts` (`logger.info(msg, context)`), amb `timestamp`,
`level`, `message` i el context. Mai el JWT sencer ni el `password_hash`.

### 6.3 Què no es registra mai

Contrasenyes, tokens JWT complets, claus (`JWT_SECRET`, `DATA_ENCRYPTION_KEY`), IBAN o NIF
d'inquilins i propietaris. Els emails s'hi escriuen retallats (`emailOcult`). Si no hi ha
proveïdor de correu, en producció només es registra que un correu no s'ha enviat: el text
porta l'enllaç de recuperació i només es mostra en desenvolupament.

### 6.4 Logging tècnic vs. auditoria de negoci

- **Logging tècnic** (`src/lib/logger.ts`): diagnòstic, viu fora de PostgreSQL (stdout
  capturat per Vercel).
- **Auditoria de negoci** (taula `auditoria` de cada tenant, alimentada per triggers):
  registre permanent de qui ha modificat què. Cap dels dos substitueix l'altre.
- **Activitat de seguretat** (`public.esdeveniments_seguretat`, `src/lib/db/seguretat.ts`):
  entrades, intents fallits, bloquejos i canvis de contrasenya o d'usuaris. L'administrador
  la veu a Configuració › Seguretat. Es guarda 180 dies.

---

## 7. Multitenancy i sessió a nivell d'aplicació

Contracte que **Auth Specialist**, **API Engineer** i **Database Engineer** han de complir:

1. **Middleware (Edge)**: verifica la signatura i la caducitat del JWT, redirigeix a
   `/login` (o 401 a `/api/**`) i, si el token porta `canvi_contrasenya`, només deixa anar
   a `/compte`. No consulta la base de dades.
2. **A cada petició al servidor**, `authenticate` (route handlers) i
   `getDashboardSession` (pàgines) tornen a verificar el JWT i criden `sessioVigent`:
   la sessió (`jti`) ha d'existir, no estar revocada ni caducada, i l'usuari ha de
   continuar actiu. El **rol es llegeix de la base de dades**, no del token, perquè
   desactivar un usuari o canviar-li el rol tingui efecte de seguida.
3. El `tenant_id` surt **únicament** del JWT verificat, mai d'un paràmetre de la petició.
4. Abans de cap query de domini, `withTenantContext` (`src/lib/auth/tenant-context.ts`)
   obre una transacció i fixa, amb `set_config(..., true)` i paràmetres vinculats:
   ```sql
   SELECT set_config('search_path', 'tenant_<uuid>, public, extensions', true);
   SELECT set_config('app.tenant_id', '<uuid>', true);
   SELECT set_config('app.current_user_id', '<tenant_user_id>', true);
   ```
   El `tenant_id` es valida com a UUID abans de construir el nom de l'schema. Cap altra
   part del codi fixa `search_path`.
5. Cada route handler i Server Action crida `can(rol, modul, accio)`
   (`src/lib/auth/rbac.ts`) abans d'operar.
6. Un `404` es retorna igual si el recurs no existeix o és d'un altre tenant.

---

## 8. Flux de dades

```mermaid
flowchart LR
  P[page.tsx — Server Component] -->|getModuleAccess| S[(sessió + rol a BD)]
  P --> V[Vista client]
  V -->|hook de src/hooks| A[app/api/mòdul/route.ts]
  F[Formulari d'auth o configuració] -->|Server Action| X[features/mòdul/actions.ts]
  A -->|authenticate + Zod + can| D[lib/db/mòdul.ts]
  X -->|Zod + can| D
  D -->|withTenantContext + prepared statement| G[(PostgreSQL — schema del tenant)]
  D -->|xifrar / desxifrar| C[lib/crypto/xifratge.ts]
```

Els dos camins d'escriptura conflueixen a la mateixa funció de `src/lib/db/[domini].ts`.

---

## 9. Decisions pendents i decisions preses

**Pendents**

- **Pagament en línia des del portal**: fora de la primera versió.
- **Internacionalització** més enllà del català: no requerida (`docs/requirements.md` §4).

**Preses (abans figuraven com a pendents)**

- **Rebuts vençuts i mora**: `pg_cron` a Supabase executa cada nit
  `marcar_pagaments_vencuts_tots_tenants()` (`docs/db-schema.md` §6).
- **Correu**: Resend, opcional. S'hi envien els enllaços de recuperació de
  contrasenya i els correus del portal (invitació i avisos d'incidències); activar-lo necessita un domini verificat.
- **Rebuts mensuals**: es generen amb el botó "Generar rebuts del mes", no
  automàticament.

---

## 10. Seguretat

- **Xifratge de dades sensibles**: NIF, email, IBAN, NIF del representant i documents
  adjunts es xifren a l'aplicació amb AES-256-GCM (`DATA_ENCRYPTION_KEY`), lligats a la
  seva fila i columna. La clau no s'envia mai a la base de dades. Detall a
  `docs/db-schema.md` §7.1.
- **Transport**: navegador ↔ Vercel fa servir intercanvi de claus postquàntic
  (`X25519MLKEM768`). Vercel ↔ Supabase encara és clàssic (`X25519`); per això el
  xifratge es fa abans d'enviar les dades. La connexió amb la base de dades exigeix TLS i
  comprova el certificat (`configConnexio`, `src/lib/db/pool.ts`), digui el que digui la URL.
- **Capçaleres** (`next.config.ts`): HSTS, `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy` i `Permissions-Policy`; sense `X-Powered-By`. `/api` respon sempre amb
  `Cache-Control: private, no-store`.
- **Content-Security-Policy** (`src/middleware.ts`): només s'executen els scripts amb el
  nonce de cada petició. Per això cap pàgina es genera per endavant (`connection()` al
  layout arrel). Un script, tipus de lletra o servei extern nou s'hi ha d'afegir.
- **CSRF**: cookies `HttpOnly`, `Secure` i `SameSite=Lax`, i el middleware rebutja amb 403
  tota petició que canvia dades si ve d'un altre origen. No hi ha cap capçalera CORS: cap
  altra web pot llegir l'API.
- **Límit de peticions** (`src/lib/auth/limit.ts`): login, 40 intents per IP i 20 per email
  cada 15 minuts; recuperació de contrasenya, 10 per IP i hora. El recompte és a la BD,
  compartit entre servidors. L'API, 600 peticions per minut i compte, comptades a la
  memòria de cada servidor.
- **Redireccions**: el paràmetre `from` del login només admet rutes internes
  (`src/features/auth/safe-redirect.ts`).
- **Base de dades**: Data API de Supabase desactivada, `anon`/`authenticated` sense cap
  permís, RLS activa a totes les taules (sense polítiques per a aquests rols). L'app
  es connecta amb el rol de servei.
- **Contrasenyes**: bcrypt; bloqueig de 15 minuts després de 5 intents fallits, igual tant si
  l'email existeix com si no; enllaços de
  recuperació de 30 minuts, d'un sol ús, desats només com a hash SHA-256.
