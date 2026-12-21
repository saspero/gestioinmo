# Gestinmo — Orquestrador

Portal de gestió immobiliària multitenant. Aquest fitxer és el punt d'entrada per a qualsevol sessió de Claude Code. Llegeix-lo sencer abans de fer res.

---

## Projecte

**Nom:** Gestinmo  
**Descripció:** Webapp de gestió immobiliària per a agències i propietaris. Cobreix propietats, propietaris, inquilins, contractes de lloguer, pagaments, incidències i informes i portal del llogater.  
**Repo:** https://github.com/saspero/gestioinmo  
**Deploy:** Vercel (gestioinmo.vercel.app)  
**Llicència:** GPL-3.0

---

## Stack tècnic

| Capa | Tecnologia |
|---|---|
| Framework | Next.js 15 (App Router) |
| UI | React 19 + Tailwind CSS + shadcn/ui |
| Llenguatge | TypeScript (strict mode) |
| BDD | PostgreSQL 16+ via Supabase |
| Accés BDD | Driver `pg` directe (NO Supabase client) |
| Auth | JWT custom amb `jose` + `bcryptjs` |
| Validació | Zod (totes les entrades i sortides d'API) |
| Dades client | TanStack React Query v5 |
| Tests | Vitest + Testing Library |
| Deploy | Vercel |
| CI/CD | GitHub Actions |

**Multitenancy:** esquema-per-tenant a PostgreSQL. Cada agència té el seu propi schema (`tenant_{id}`). RLS actiu a totes les taules però tot l'accés passa pel driver `pg` directe amb credencials de servei. L'API pública de Supabase (Data API) està desactivada i `anon`/`authenticated` no tenen cap permís: no la tornis a activar. Les taules de l'app antiga són a l'schema `arxiu_antic`.

---

## Estructura de fitxers

```
gestioinmo/
├── CLAUDE.md                        # Aquest fitxer (orquestrador)
├── docs/
│   ├── agents/
│   │   ├── AGENT_PRODUCT_OWNER.md
│   │   ├── AGENT_UX.md
│   │   ├── AGENT_ARQUITECTE.md
│   │   ├── AGENT_DATABASE.md
│   │   ├── AGENT_API.md
│   │   ├── AGENT_AUTH.md
│   │   ├── AGENT_UI_COMPONENTS.md
│   │   ├── AGENT_FEATURE.md
│   │   ├── AGENT_STATE.md
│   │   ├── AGENT_QA.md
│   │   ├── AGENT_DEVOPS.md
│   │   └── AGENT_REVIEWER.md
│   ├── requirements.md              # Output: Agent Product Owner
│   ├── architecture.md              # Output: Agent Arquitecte
│   ├── ux-flows.md                  # Output: Agent UX
│   └── db-schema.md                 # Output: Agent Database Engineer
├── db/
│   └── migrations/                  # Output: Agent Database Engineer
├── src/
│   ├── app/                         # Next.js App Router
│   │   ├── (auth)/
│   │   ├── (dashboard)/
│   │   └── api/
│   ├── components/                  # Output: Agent UI Components
│   ├── features/                    # Output: Agent Feature Developer
│   ├── hooks/                       # React Query: use-[modul].ts, query-client, api-client
│   ├── lib/
│   │   ├── db/                      # Connexions i queries base
│   │   ├── auth/                    # JWT, sessions, RBAC, recuperació
│   │   ├── crypto/                  # Xifratge AES-256-GCM a l'aplicació
│   │   └── validations/             # Schemas Zod compartits
│   └── types/                       # TypeScript interfaces globals
└── tests/                           # Output: Agent QA
```

---

## Mòduls funcionals

Ordre de desenvolupament (seqüencial per dependències):

1. **Auth & Multitenancy** — login, sessions JWT, creació de tenants
2. **Propietats** — immobles, unitats, característiques, estat
3. **Propietaris** — persones físiques/jurídiques, documents
4. **Inquilins** — registre, historial, documents
5. **Contractes** — alta, vigència, renovació, resolució
6. **Pagaments** — rebuts, remeses, morositat
7. **Incidències** — creació, assignació, seguiment, tancament
8. **Informes** — dashboard analític, exports
9. **Portal del llogater** — accés extern dels inquilins

---

## Seqüència d'agents

Cada agent llegeix els outputs de l'anterior abans de generar res. Mai modificar fitxers fora del scope definit.

```
[Orquestrador] → rep la tasca i la descompon
      │
      ├─ Fase 1: Anàlisi i disseny
      │    ├─ Product Owner  → docs/requirements.md
      │    ├─ UX Designer    → docs/ux-flows.md
      │    └─ Arquitecte     → docs/architecture.md + docs/db-schema.md
      │
      ├─ Fase 2: Backend
      │    ├─ Database Eng.  → db/migrations/*.sql
      │    ├─ API Engineer   → src/app/api/**
      │    └─ Auth Specialist→ src/lib/auth/**
      │
      ├─ Fase 3: Frontend
      │    ├─ UI Components  → src/components/**
      │    ├─ Feature Dev.   → src/features/** + src/app/(dashboard)/**
      │    └─ State & Data   → React Query hooks + caché
      │
      └─ Fase 4: Qualitat i deploy
           ├─ QA / Testing   → tests/**
           ├─ DevOps         → .github/workflows/** + vercel config
           └─ Code Reviewer  → revisió cross-cutting
```

---

## Convencions de codi

### TypeScript
- `strict: true` sempre
- Cap `any` explícit — usar `unknown` i narrowing
- Interfaces per a entitats de domini, `type` per a unions i utils

### Zod
- Tots els inputs d'API validats amb Zod abans de tocar la BDD
- Schemas a `src/lib/validations/[domini].ts`
- Exportar el tipus inferit: `export type Propietat = z.infer<typeof propietatSchema>`

### Next.js App Router
- Server Components per defecte
- `'use client'` només quan calgui interactivitat
- Server Actions per a mutacions (no route handlers per a formularis)
- Route handlers (`/api/`) per a endpoints consumits externament o per React Query

### BDD
- Mai usar el client de Supabase — sempre `pg` directe
- Totes les queries a `src/lib/db/[domini].ts`
- Prepared statements obligatoris — zero interpolació de strings a SQL
- Sempre incloure `tenant_id` a les queries (multitenancy)

### Nomenclatura
- Fitxers: `kebab-case`
- Components: `PascalCase`
- Funcions/variables: `camelCase`
- Constants globals: `UPPER_SNAKE_CASE`
- Taules BDD: `snake_case` plural (ex: `propietats`, `contractes`)

### Git
- Commits en anglès, format: `type(scope): description`
- Types: `feat`, `fix`, `chore`, `docs`, `refactor`, `test`
- Una PR per mòdul funcional

---

## Variables d'entorn

```bash
# .env.local (mai cometre)
DATABASE_URL_DEV=postgresql://...
JWT_SECRET=...
DATA_ENCRYPTION_KEY=...   # 32 bytes aleatoris en base64
NEXT_PUBLIC_APP_URL=http://localhost:3000
RESEND_API_KEY=...   # opcional: sense, no s'envien correus (en local surten a la consola)
EMAIL_FROM=...       # ex: Gestinmo <no-reply@domini.cat>, d'un domini verificat a Resend

# .env.example (cometre sense valors)
DATABASE_URL_DEV=
DATABASE_URL_STAGING=
DATABASE_URL_PROD=
JWT_SECRET=
DATA_ENCRYPTION_KEY=
NEXT_PUBLIC_APP_URL=
VERCEL_ENV=
RESEND_API_KEY=
EMAIL_FROM=
```

`src/lib/db/pool.ts` tria la URL segons `VERCEL_ENV`: producció usa `DATABASE_URL_PROD` i
preview usa `DATABASE_URL_STAGING`. Les dades sensibles es xifren a l'aplicació amb
`DATA_ENCRYPTION_KEY` (AES-256-GCM, docs/db-schema.md §7.1): la clau no s'envia mai a la base
de dades. Canviar-la fa illegibles les dades xifrades existents.

---

## Com usar aquest sistema com a agent

Si estàs llegint aquest fitxer com a agent de Claude Code:

1. **Identifica el teu rol** — mira `docs/agents/AGENT_[ROL].md` per les teves instruccions específiques.
2. **Llegeix els prerequisites** — cada fitxer d'agent indica quins outputs d'altres agents necessites llegir primer.
3. **Genera NOMÉS el que et pertoca** — no toquis fitxers fora del teu scope.
4. **Documenta els teus outputs** — actualitza el fitxer de documentació corresponent a `docs/`.
   Els fitxers d'agent són les instruccions de partida; si no coincideixen amb el codi o amb
   `docs/`, manen el codi i `docs/` (cada fitxer d'agent ho indica a "Estat actual del codi").
5. **Reporta bloquejos** — si et falta informació d'un agent anterior, para i indica-ho explícitament.

---

## Estat del projecte

| Fase | Estat |
|---|---|
| Definició d'agents | ✅ Completat |
| Requirements | ✅ Completat |
| Arquitectura | ✅ Completat |
| BDD / Migracions | ✅ Completat (`001`-`028` aplicades a Supabase; `012`, `014`, `016`, `025`, `026` i `028` són globals) |
| Auth | ✅ Login, logout, sessions, RBAC, alta de tenants, canvi de contrasenya (`/compte`, obligatori amb una contrasenya temporal) i restabliment per l'administrador. Recuperació per correu (`/recuperar`, enllaç de 30 minuts d'un sol ús). Renovació lliscant de la sessió mentre hi ha activitat. Límit d'intents per IP i per email, i activitat de seguretat a Configuració › Seguretat (docs/architecture.md §10) |
| Mòduls funcionals | ✅ Mòduls 1-8 fets, amb la pestanya Informes (8 informes en pantalla, PDF i CSV). Propietaris i inquilins físics o jurídics. Documents adjunts (fins a 10 MB, xifrats a l'aplicació amb AES-256-GCM) a propietats, persones, contractes i incidències. Liquidacions als propietaris (Pagaments › Liquidacions) i Despeses |
| Tests | 🟡 `src/lib` i tots els endpoints de `src/app/api` coberts (unitaris + integració amb PostgreSQL real). Falten els components |
| Deploy | ✅ Producció a Vercel, cada merge a `main` desplega |
| Portal del llogater | ✅ `/portal`, amb sessió pròpia separada de la dels usuaris interns. Invitació des de la fitxa de l'inquilí, contracte, rebuts amb PDF, documents que l'agència comparteix i incidències amb fotos i comentaris. Falten el pagament en línia, l'avís de rebuts vençuts i l'edició de dades de contacte |

### Alta d'una agència

```bash
npm run tenant:create -- --slug demo --nom "Agència Demo" --email admin@exemple.cat --admin-nom Anna
```

Si el slug ja existeix, només hi afegeix l'administrador. Sense `TENANT_ADMIN_PASSWORD`,
genera una contrasenya i la mostra un únic cop. Cal una connexió directa o de session
pooler a `.env.local`, no el transaction pooler de Supabase.

### Tests d'integració

Corren amb `TEST_DATABASE_URL` apuntant a un PostgreSQL amb permisos per crear bases de
dades (a CI, el servei del workflow). Sense aquesta variable se salten i la cobertura
queda per sota del llindar.

Cada endpoint nou s'ha d'afegir a la taula de `tests/helpers/endpoints.ts` (els de `/api/portal`,
a la de `tests/integration/portal.test.ts`) (un test falla si
en falta algun): així hereta les proves de sessió, permisos per rol, aïllament entre agències
i validació de `tests/integration/api.test.ts`.
