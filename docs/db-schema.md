# Gestinmo — Esquema de base de dades

Font de veritat de l'esquema PostgreSQL. Generat a partir de [`CLAUDE.md`](../CLAUDE.md) i
[`docs/requirements.md`](requirements.md) per l'agent Database Engineer, i contrastat el
desembre de 2026 amb l'esquema real que creen les migracions `001`-`027`. Els agents **API
Engineer** i **Auth Specialist** han de llegir aquest document abans d'escriure cap query.

---

## 1. Estratègia multitenancy: schema-per-tenant

```
public.tenants          -- agències registrades (metadades globals)
public.tenant_users     -- usuaris interns i el seu tenant/rol
public.tenant_user_sessions -- sessions JWT (revocació/expiració)
public.tenant_user_password_resets -- enllaços de recuperació de contrasenya (025)
public.portal_accessos, portal_sessions, portal_enllacos -- accés dels inquilins al portal (026)

tenant_{uuid}.propietats
tenant_{uuid}.unitats
tenant_{uuid}.persones
tenant_{uuid}.contractes
tenant_{uuid}.pagaments
...
```

Cada agència (tenant) té el seu propi schema PostgreSQL, `tenant_{uuid}`, amb una còpia
completa de les taules de domini. Les úniques taules que conviuen entre totes les
agències són les de `public` (tenants, usuaris interns, accessos al portal i sessions).

### 1.1 Migracions

Hi ha dos tipus de migració:

- **Globals** (schema `public`, una sola vegada per base de dades): qualifiquen les taules
  com a `public.*`.
- **De tenant**: defineixen taules **sense qualificar l'schema** i depenen del
  `search_path`. Mai s'executen contra `public`: s'executen a cada `tenant_{uuid}`.

| Migració | Abast | Què fa |
|---|---|---|
| `001_tenants` | Global | `public.tenants` i `public.update_updated_at()` |
| `002_auth` | Global | `public.tenant_users`, `public.tenant_user_sessions`, ENUM `rol_usuari` |
| `003_propietats` | Tenant | `propietats`, `unitats` |
| `004_persones` | Tenant | `persones`, `propietat_propietaris` i el trigger de suma 100 % |
| `005_contractes` | Tenant | `contractes`, `contracte_inquilins`, sincronització de l'estat de la unitat, baixes protegides |
| `006_pagaments` | Tenant | `remeses`, `pagaments`, `liquidacions`, mora automàtica |
| `007_incidencies` | Tenant | `incidencies`, `incidencia_comentaris`, `incidencia_adjunts` |
| `008_auditoria` | Tenant | `auditoria` i `registra_auditoria()` |
| `009_indexes` | Mixt | Índexs de `public` i del tenant |
| `010_rls` | Global | RLS a les taules de `public` i intent d'activar `pgaudit` |
| `011_tenant_despeses` | Tenant | `despeses` |
| `012_extensions_schema` | Global | Mou `pgcrypto` i `pg_trgm` a l'schema `extensions` |
| `013_contractes_fianca_lliure` | Tenant | Treu els límits de la fiança |
| `014_canvi_contrasenya_obligatori` | Global | `tenant_users.canvi_contrasenya_obligatori` |
| `015_pagaments_marge_venciment` | Tenant | 5 dies de marge abans de marcar un rebut com a vençut |
| `016_programar_pagaments_vencuts` | Global | Tasca nocturna de `pg_cron` per a tots els tenants |
| `017_persones_juridiques` | Tenant | Persones jurídiques i representant legal |
| `018_propietats_camps_per_tipus` | Tenant | Tipus `parking` i camps propis de cada tipus |
| `019_documents` | Tenant | `documents`, `document_parts` |
| `020_unitat_unica` | Tenant | Unitat única per a les propietats que no són edificis |
| `021_contractes_pactes` | Tenant | Pactes, `contracte_conceptes`, `contracte_garanties` |
| `022_rebuts_linies` | Tenant | `pagaments.periode`, `pagament_linies` |
| `023_liquidacions` | Tenant | IVA i pagament de liquidacions, `liquidacio_linies`, comissió per propietat |
| `024_rls_totes_taules` | Tenant | RLS a totes les taules del tenant |
| `025_recuperacio_contrasenya` | Global | `public.tenant_user_password_resets` |
| `026_portal_llogater` | Global | `public.portal_accessos`, `portal_sessions`, `portal_enllacos` |
| `027_portal_visibilitat` | Tenant | Què veu l'inquilí: `incidencies.origen_portal` i `visible_llogater` a comentaris i documents |
| `028_seguretat_limits_activitat` | Global | `public.limit_peticions`, `public.esdeveniments_seguretat` i la seva neteja nocturna |

**Afegir una migració nova**: si és de tenant, s'afegeix a `MIGRACIONS_TENANT`
(`src/lib/db/tenants.ts`) perquè la rebin els tenants nous; si és global, a
`tests/helpers/test-db.ts`. A Supabase s'aplica a mà des de l'editor SQL abans de fer
el merge del codi que la fa servir: les globals un cop, i les de tenant a cada schema amb
`SET search_path TO "tenant_…", public, extensions;` al davant, sense `BEGIN`/`COMMIT`
propis (l'editor ja ho executa tot en una transacció).

### 1.2 Provisioning d'un tenant nou

Implementat a `src/lib/db/tenants.ts` (`provisionarTenant`) i invocat amb
`npm run tenant:create`. Comprova que `pgcrypto` i `pg_trgm` són a l'schema
`extensions` (migració 012), crea la fila de `public.tenants`, crea l'schema
`tenant_{uuid}`, hi apunta el `search_path` (`tenant_{uuid}, public, extensions`),
executa en ordre totes les migracions de tenant i crea el primer administrador. Si
alguna falla, esborra l'schema i la fila del tenant.

### 1.3 Nota de seguretat

`incidencies.assignat_a`, `incidencia_comentaris.autor_usuari_id` i
`auditoria.usuari_id` referencien `public.tenant_users(id)` amb una FK normal (no hi ha
manera d'expressar "mateix tenant" amb una FK entre un schema de tenant i la taula
global d'usuaris). **La capa d'aplicació és responsable de verificar que
`tenant_users.tenant_id` coincideix amb el tenant actiu abans d'assignar un usuari a
una incidència o d'escriure `app.current_user_id`.**

---

## 2. Diagrama ER

```mermaid
erDiagram
  TENANTS ||--o{ TENANT_USERS : "conté"
  TENANT_USERS ||--o{ TENANT_USER_SESSIONS : "obre"

  PROPIETATS ||--o{ UNITATS : "conté"
  PROPIETATS ||--o{ PROPIETAT_PROPIETARIS : "titularitat"
  PERSONES ||--o{ PROPIETAT_PROPIETARIS : "és propietari de"
  UNITATS ||--o{ CONTRACTES : "es lloga amb"
  CONTRACTES ||--o{ CONTRACTE_INQUILINS : "vincula"
  PERSONES ||--o{ CONTRACTE_INQUILINS : "és inquilí de"
  CONTRACTES ||--o{ PAGAMENTS : "genera"
  REMESES ||--o{ PAGAMENTS : "agrupa"
  PERSONES ||--o{ LIQUIDACIONS : "rep"
  UNITATS ||--o{ INCIDENCIES : "reporta"
  CONTRACTES ||--o{ INCIDENCIES : "referencia"
  INCIDENCIES ||--o{ INCIDENCIA_COMENTARIS : "té"
  INCIDENCIES ||--o{ INCIDENCIA_ADJUNTS : "té"
  TENANT_USERS ||--o{ INCIDENCIES : "assignat a"
  TENANT_USERS ||--o{ AUDITORIA : "autor de"
  PROPIETATS ||--o{ DESPESES : "genera"
  UNITATS ||--o{ DESPESES : "imputable a"
  INCIDENCIES ||--o{ DESPESES : "origina"
  TENANT_USERS ||--o{ TENANT_USER_PASSWORD_RESETS : "demana"
  CONTRACTES ||--o{ CONTRACTE_CONCEPTES : "cobra"
  CONTRACTES ||--o{ CONTRACTE_GARANTIES : "garanteix"
  PAGAMENTS ||--o{ PAGAMENT_LINIES : "detalla"
  CONTRACTE_CONCEPTES ||--o{ PAGAMENT_LINIES : "origina"
  LIQUIDACIONS ||--o{ LIQUIDACIO_LINIES : "detalla"
  PAGAMENTS ||--o{ LIQUIDACIO_LINIES : "es liquida a"
  DESPESES ||--o{ LIQUIDACIO_LINIES : "es descompta a"
  DOCUMENTS ||--o{ DOCUMENT_PARTS : "es parteix en"
```

`PROPIETATS`, `UNITATS`, `PERSONES`, `PROPIETAT_PROPIETARIS`, `CONTRACTES`,
`CONTRACTE_INQUILINS`, `CONTRACTE_CONCEPTES`, `CONTRACTE_GARANTIES`, `REMESES`,
`PAGAMENTS`, `PAGAMENT_LINIES`, `LIQUIDACIONS`, `LIQUIDACIO_LINIES`, `INCIDENCIES`,
`INCIDENCIA_COMENTARIS`, `INCIDENCIA_ADJUNTS`, `DOCUMENTS`, `DOCUMENT_PARTS`,
`AUDITORIA` i `DESPESES` viuen dins de cada schema `tenant_{uuid}`. `TENANTS`,
`TENANT_USERS`, `TENANT_USER_SESSIONS` i `TENANT_USER_PASSWORD_RESETS` viuen a `public`.
El diagrama no mostra les FK a `TENANT_USERS` de `documents.pujat_per` i
`incidencia_comentaris.autor_usuari_id`, ni la de `DOCUMENTS` a cada entitat (és
polimòrfica, sense FK).

---

## 3. Taules

### 3.1 `public.tenants` — 001_tenants.sql

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| nom | TEXT NOT NULL | |
| slug | TEXT UNIQUE NOT NULL | Identificador curt de l'agència |
| pla | TEXT NOT NULL DEFAULT 'basic' | |
| configuracio | JSONB NOT NULL DEFAULT '{}' | Preferències/paràmetres lliures del tenant |
| jwt_expiracio_minuts | INTEGER NOT NULL DEFAULT 60 | Requisit no funcional: JWT amb expiració configurable per tenant |
| actiu | BOOLEAN NOT NULL DEFAULT true | |
| created_at / updated_at | TIMESTAMPTZ | |

### 3.2 `public.tenant_users` — 002_auth.sql

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| tenant_id | UUID FK → tenants | |
| email | TEXT NOT NULL | Únic per tenant (`UNIQUE(tenant_id, email)`) |
| password_hash | TEXT NOT NULL | `bcryptjs`, mai text pla |
| nom | TEXT NOT NULL | |
| cognoms | TEXT | |
| rol | ENUM `rol_usuari` | `admin`, `gestor`, `comptable`; per defecte `gestor` |
| actiu | BOOLEAN NOT NULL DEFAULT true | Usuari desactivat no pot iniciar sessió |
| intents_fallits | INTEGER NOT NULL DEFAULT 0 | Bloqueig per intents fallits |
| bloquejat_fins | TIMESTAMPTZ | |
| canvi_contrasenya_obligatori | BOOLEAN | NOT NULL DEFAULT false. `true` mentre l'usuari tingui una contrasenya temporal (`014`, global) |
| ultim_login | TIMESTAMPTZ | |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | |

El **Portal llogater** (rol extern) **no** és un `tenant_users`: és un usuari amb
credencials pròpies a `public.portal_accessos` — vegeu §3.3c.

### 3.3 `public.tenant_user_sessions` — 002_auth.sql

Modela l'entitat `Sessio` dels requisits (3.1). Estats derivats (no emmagatzemats com a
columna, sinó calculats):

| Estat | Condició |
|---|---|
| activa | `revoked_at IS NULL AND expires_at > now()` |
| expirada | `expires_at <= now()` |
| revocada | `revoked_at IS NOT NULL` |

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| tenant_user_id | UUID FK → tenant_users | |
| token_jti | TEXT UNIQUE NOT NULL | Identificador del JWT (`jti` claim) |
| ip_address | INET | |
| user_agent | TEXT | |
| created_at / expires_at / revoked_at | TIMESTAMPTZ | |

Des de la revisió de seguretat, cada petició a l'API o a una pàgina comprova aquí que la
sessió segueix activa i que l'usuari continua actiu (`sessioVigent`), i en treu el rol.

### 3.3b `public.tenant_user_password_resets` — 025_recuperacio_contrasenya.sql

Enllaços de recuperació de contrasenya per correu. Caduquen als 30 minuts, són d'un sol
ús i com a molt se'n creen 3 per usuari i hora. Demanar-ne un de nou anul·la els anteriors.

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| tenant_user_id | UUID FK → tenant_users | ON DELETE CASCADE |
| token_hash | TEXT UNIQUE NOT NULL | SHA-256 del token; el token només viatja al correu |
| ip_address | INET | Qui l'ha demanat |
| created_at / expires_at / used_at | TIMESTAMPTZ | `used_at` també es posa en anul·lar-lo |

### 3.3c `public.portal_accessos` / `portal_sessions` / `portal_enllacos` — 026_portal_llogater.sql

Accés dels inquilins al portal. `persona_id` és de `tenant_{uuid}.persones`, i per això no té FK.

| Camp de `portal_accessos` | Tipus | Notes |
|---|---|---|
| id | UUID PK | `sub` del JWT del portal |
| tenant_id | UUID FK → tenants | ON DELETE CASCADE |
| persona_id | UUID NOT NULL | UNIQUE amb `tenant_id` |
| email_hash | TEXT NOT NULL | HMAC de l'email en minúscules (`hashCerca`): no s'hi desa en clar. UNIQUE amb `tenant_id` |
| password_hash | TEXT | NULL fins que accepta la invitació |
| actiu | BOOLEAN | `false` = revocat |
| intents_fallits / bloquejat_fins | | 5 intents, 15 minuts |
| ultim_login / convidat_el / created_at / updated_at | TIMESTAMPTZ | |

`portal_sessions` (`acces_id`, `token_jti`, `ip_address`, `user_agent`, `expires_at`,
`revoked_at`) és l'equivalent de §3.3. `portal_enllacos` (`acces_id`, `tipus`:
`invitacio` o `recuperacio`, `token_hash`, `expires_at`, `used_at`) ho és de §3.3b: una
invitació val 7 dies i una recuperació 30 minuts. Crear un enllaç anul·la els anteriors.

### 3.3d `public.limit_peticions` / `esdeveniments_seguretat` — 028_seguretat_limits_activitat.sql

`limit_peticions` (`clau` PK, `intents`, `finestra_fins`) compta els intents de login i de
recuperació. `clau` és l'acció i un HMAC de la IP o de l'email, mai el valor en clar.

`esdeveniments_seguretat`: `tenant_id`, `tipus` (vegeu `TIPUS_ESDEVENIMENT`), el compte
afectat (`usuari_id`, o `persona_id` si és un inquilí del portal, sense FK), `autor_id` si ho
ha fet un administrador, `ip_address` i `created_at`.

### 3.4 `propietats` — 003_propietats.sql (schema de tenant)

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| referencia | TEXT UNIQUE NOT NULL | |
| tipus | ENUM `tipus_propietat` | `edifici`, `casa`, `pis`, `local`, `parking` (`018`), `solar`, `altres`. Els camps que té cada tipus els tria `CAMPS_PER_TIPUS` (`src/lib/validations/propietats.ts`) |
| adreca | TEXT NOT NULL | |
| poblacio / cp | TEXT | |
| superficie | NUMERIC(10,2) | |
| habitacions / banys | INTEGER | |
| ascensor | BOOLEAN NOT NULL DEFAULT false | |
| cert_energetic | TEXT | Pis, casa, edifici i local |
| referencia_cadastral | TEXT | Opcional, tots els tipus (`018`) |
| numero_placa | TEXT | Parking |
| planta | TEXT | Parking |
| num_pisos | INTEGER | Edifici; > 0 |
| superficie_edificable | NUMERIC(10,2) | Solar; >= 0 |
| tipus_sol | ENUM `tipus_sol` | Solar: `rural`, `rustic`, `urbanitzable` |
| notes | TEXT | |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | Soft delete |

**Sense** `propietari_id`: la titularitat es modela amb la taula N:N
`propietat_propietaris` (secció 3.5) perquè els requisits (3.3) permeten copropietat amb
percentatges. Aquesta és una desviació deliberada respecte a la llista de camps mínima
d'`AGENT_DATABASE.md`, justificada per la regla de negoci "una propietat pot tenir més
d'un propietari amb percentatge de titularitat que ha de sumar 100%".

### 3.5 `unitats` — 003_propietats.sql (schema de tenant)

Tots els tipus de propietat menys `edifici` es lloguen sencers i tenen una sola unitat,
que l'aplicació crea en donar d'alta la propietat (o en canviar-la d'edifici a un altre
tipus) amb la referència, la planta i la superfície de la propietat
(`assegurarUnitatUnica`, `src/lib/db/propietats.ts`). `020_unitat_unica.sql` la crea per a
les propietats que ja existien. A la fitxa, aquesta unitat es mostra com a "Lloguer".

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| propietat_id | UUID FK → propietats | `ON DELETE RESTRICT` |
| referencia | TEXT NOT NULL | Únic per propietat |
| planta / porta | TEXT | |
| superficie | NUMERIC(10,2) | |
| renda_base | NUMERIC(10,2) | |
| estat | ENUM `estat_unitat` | `vacant`, `ocupat`, `reservat`, `manteniment`, `baixa` |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | |

L'estat es sincronitza automàticament: `vacant → ocupat` en activar-se un contracte,
`ocupat → vacant` en finalitzar/resoldre's (trigger `sync_estat_unitat`, definit a
005_contractes.sql). **No s'edita manualment mentre hi hagi un contracte actiu.**

### 3.6 `persones` — 004_persones.sql (schema de tenant)

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| tipus | ENUM `tipus_persona` | `propietari`, `inquili`, `empresa` |
| nom | TEXT NOT NULL | |
| cognoms / telefon / adreca / notes | TEXT | Sense xifrar |
| nif_enc | BYTEA | NIF/CIF xifrat a l'aplicació (AES-256-GCM) — vegeu §7.1 |
| nif_hash | TEXT | HMAC-SHA256 determinista del NIF, usat per cerca/unicitat (mai desxifrat) |
| email_enc | BYTEA | Email de contacte xifrat |
| iban_enc | BYTEA | IBAN xifrat |
| estat_inquili | ENUM `estat_inquili` | `actiu`, `moros`, `inactiu`; `NOT NULL` només si `tipus = 'inquili'` |
| persona_juridica | BOOLEAN | NOT NULL DEFAULT false (`017`). Si és jurídica, `nom` és la raó social, `nif` el CIF i `cognoms` és NULL |
| representant_nom | TEXT | Només persones jurídiques |
| representant_nif_enc | BYTEA | NIF del representant, xifrat; sense hash perquè no ha de ser únic |
| representant_carrec | TEXT | Només persones jurídiques |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | |

`nif`, `iban` i `email` **no es guarden en clar** (§7 "Seguretat de base de dades").
NIF únic per tenant entre persones no donades de baixa, aplicat sobre el hash
(`persones_nif_hash_actiu_unique`, índex parcial sobre `nif_hash`) perquè el xifratge
no és determinista i no es pot indexar/comparar per igualtat directament sobre
`nif_enc`.

> Nota: `public.tenant_users.email` (login intern) **no** es xifra — ha de romandre
> consultable per igualtat per a l'autenticació. El camp sensible protegit aquí és
> l'email de contacte de `persones` (propietaris/inquilins/empreses), no les
> credencials d'accés.

### 3.7 `propietat_propietaris` — 004_persones.sql (schema de tenant)

Copropietat: relació N:N entre `propietats` i `persones` (tipus `propietari`).

| Camp | Tipus | Notes |
|---|---|---|
| propietat_id | UUID FK → propietats | PK composta |
| persona_id | UUID FK → persones | PK composta |
| percentatge | NUMERIC(5,2) | `> 0` i `<= 100` |
| created_at / updated_at | TIMESTAMPTZ | |

Un *constraint trigger* diferit (`trg_check_percentatge_titularitat`) valida en cada
`COMMIT` que la suma de `percentatge` per `propietat_id` sigui exactament 100.

### 3.8 `contractes` — 005_contractes.sql (schema de tenant)

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| unitat_id | UUID FK → unitats | `ON DELETE RESTRICT` |
| tipus_us | ENUM `tipus_us_contracte` | `habitatge`, `local`, `parking`, `industrial`, `altres` |
| data_inici | DATE NOT NULL | |
| data_fi | DATE | `> data_inici` si informada |
| renda | NUMERIC(10,2) | `> 0` |
| fianca | NUMERIC(10,2) | `>= 0`; import pactat lliurement, per defecte una mensualitat (regla #4, ho resol l'aplicació) |
| index_actualitzacio | TEXT NOT NULL DEFAULT 'IPC' | |
| percentatge_pactat | NUMERIC(5,2) | Usat quan l'índex és un percentatge fix pactat |
| estat | ENUM `estat_contracte` | `esborrany`, `actiu`, `finalitzat`, `resolt` |
| document_url | TEXT | |
| motiu_resolucio / data_resolucio | TEXT / DATE | |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | |

Els propietaris d'un contracte **no** es guarden de forma redundant: es deriven
transitivament `unitat → propietat → propietat_propietaris`.

### 3.8b Pactes, conceptes i garanties — 021_contractes_pactes.sql (schema de tenant)

**Pactes a `contractes`** (es corregeixen sense historial):

| Camp | Tipus | Notes |
|---|---|---|
| tipus_actualitzacio | ENUM `tipus_actualitzacio` | `ipc`, `irav`, `percentatge_fix`, `cap`. Substitueix `index_actualitzacio` (text), que es conserva |
| durada_mesos | INTEGER | Durada inicial. A l'alta, si no hi ha `data_fi`, la fi es calcula (últim dia del període) |
| prorroga_automatica / prorroga_mesos / durada_maxima_mesos | BOOLEAN / INTEGER / INTEGER | Pròrrogues tàcites i fins a quina durada total |
| preavis_dies | INTEGER | Preavís per no renovar |
| moblat | BOOLEAN | L'inventari s'adjunta com a document |

**`contracte_conceptes`**: el que paga l'inquilí, amb historial. Cada fila és un import
vigent entre `vigent_des_de` i `vigent_fins` (inclosos). Un canvi tanca la fila anterior
el dia abans de la data d'efecte i n'obre una de nova amb `substitueix_id`; només es pot
canviar la fila més recent. `tipus` (`renda`, `escombraries`, `comunitat`, `ibi`,
`subministraments`, `altres`), `periodicitat` (`mensual` o `anual`; una anual es cobra el
`mes_cobrament` o repartida en dotze mesos si és nul). Tot contracte té una fila `renda`
des de l'alta. `contractes.renda` és la renda inicial; la vigent la calcula `RENDA_VIGENT`
(`src/lib/db/contractes.ts`).

**`contracte_garanties`**: garanties addicionals a la fiança (`aval_bancari`,
`diposit_addicional`, `asseguranca_impagament`, `altres`), amb import, entitat i venciment
opcionals.

### 3.9 `contracte_inquilins` — 005_contractes.sql (schema de tenant)

N:N entre `contractes` i `persones` (tipus `inquili`) — un contracte pot tenir més d'un
inquilí (ex: parella, companys de pis).

### 3.10 `remeses` — 006_pagaments.sql (schema de tenant)

| Camp | Tipus |
|---|---|
| id | UUID PK |
| referencia | TEXT UNIQUE NOT NULL |
| data_generacio | DATE NOT NULL DEFAULT current_date |
| data_enviament | DATE |
| created_at / updated_at | TIMESTAMPTZ |

### 3.11 `pagaments` — 006_pagaments.sql (schema de tenant)

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| contracte_id | UUID FK → contractes | `ON DELETE RESTRICT` |
| remesa_id | UUID FK → remeses | Opcional |
| concepte | TEXT NOT NULL DEFAULT 'Lloguer' | |
| import | NUMERIC(10,2) | `> 0` |
| data_venciment | DATE NOT NULL | |
| data_cobrament | DATE | Només si `estat IN ('cobrat','regularitzat')` |
| metode | ENUM `metode_pagament` | `domiciliacio`, `transferencia`, `efectiu`, `targeta`, `altres` |
| estat | ENUM `estat_pagament` | `pendent`, `remesa`, `cobrat`, `vencut`, `mora`, `regularitzat` |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | Mai `DELETE` físic d'un rebut cobrat; s'anul·la (soft delete) amb rastre d'auditoria |
| periode | DATE | `022_rebuts_linies.sql`. Primer dia del mes d'un rebut generat; nul si es va crear a mà. Únic per `(contracte_id, periode)` entre els no anul·lats |

**`pagament_linies`** (`022_rebuts_linies.sql`): el detall d'un rebut generat. Una línia per
la renda i per cada despesa de `contracte_conceptes` vigent el dia 1 del mes (o el dia
d'inici, el primer mes). Una despesa anual amb `mes_cobrament` es cobra sencera aquell mes;
sense, una dotzena part cada mes. `pagaments.import` és la suma de les línies. Camps:
`pagament_id` (`ON DELETE CASCADE`), `concepte_id` (`ON DELETE SET NULL`), `tipus`,
`descripcio`, `import` (`> 0`), `ordre`. Ho genera `generarRebuts` (`src/lib/db/pagaments.ts`).

### 3.12 `liquidacions` — 006_pagaments.sql (schema de tenant)

| Camp | Tipus |
|---|---|
| id | UUID PK |
| propietari_id | UUID FK → persones |
| periode_inici / periode_fi | DATE (`periode_fi >= periode_inici`) |
| total_cobrat / total_despeses / comissio_agencia / net_a_liquidar | NUMERIC(12,2) |
| iva_comissio | NUMERIC(12,2) — `023_liquidacions.sql`. IVA (21 %) de la comissió |
| data_pagament | DATE — `023_liquidacions.sql`. Quan s'ha pagat al propietari; un cop pagada no es pot esborrar |
| generat_el / created_at | TIMESTAMPTZ |

`net_a_liquidar = total_cobrat − total_despeses − comissio_agencia − iva_comissio`.

**`liquidacio_linies`** (`023_liquidacions.sql`): cada rebut cobrat (`pagament_id`) o despesa
amb `repercutible_propietari` (`despesa_id`) d'una liquidació, amb `import_total`, el
`percentatge` de titularitat del propietari i la seva part (`import`). Als rebuts,
`base_comissio` és la part de renda (les línies `renda` del rebut, o tot el rebut si es va
crear a mà), i `comissio` i `iva` en surten amb `propietats.comissio_percentatge`. Índexs
únics `(pagament_id, propietari_id)` i `(despesa_id, propietari_id)`: res es liquida dos cops
al mateix propietari. Esborrar una liquidació (només si no està pagada) esborra les línies
en cascada i el contingut torna a quedar per liquidar. Ho genera `generarLiquidacions`
(`src/lib/db/liquidacions.ts`): rebuts per data de cobrament i despeses per data de despesa.

`propietats.comissio_percentatge` (`023`): comissió de l'agència sobre la renda, sense IVA.

### 3.13 `incidencies` — 007_incidencies.sql (schema de tenant)

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| unitat_id | UUID FK → unitats | `ON DELETE RESTRICT` |
| contracte_id | UUID FK → contractes | Opcional |
| reportador_id | UUID FK → persones | Opcional |
| origen_portal | BOOLEAN | `true` si l'ha obert l'inquilí des del portal (`027`): només aquestes hi surten |
| titol | TEXT NOT NULL | |
| descripcio | TEXT | |
| prioritat | ENUM `prioritat_incidencia` | `baixa`, `normal`, `alta`, `urgent` |
| estat | ENUM `estat_incidencia` | `oberta`, `assignada`, `en_curs`, `resolta` |
| assignat_a | UUID FK → `public.tenant_users` | |
| cost_estimat / cost_final | NUMERIC(10,2) | |
| resolta_el | TIMESTAMPTZ | Es fixa automàticament en passar a `resolta` |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | |

Un cop `resolta`, no es pot reobrir (`trg_prevent_reobrir_incidencia`); cal crear-ne una
de nova referenciant l'anterior.

### 3.14 `incidencia_comentaris` / `incidencia_adjunts` — 007_incidencies.sql

Autor opcional com a `persones` (ex: llogater) o `public.tenant_users` (ex: gestor); com
a mínim un dels dos ha d'estar informat (`incidencia_comentaris_check_autor`).
`visible_llogater` (`027`) separa les respostes a l'inquilí de les notes internes, que són
el valor per defecte.

### 3.14b `documents` / `document_parts` — 019_documents.sql (schema de tenant)

Documents adjunts a propietats, persones (propietaris i inquilins), contractes i
incidències. L'entitat és polimòrfica (`entitat` + `entitat_id`, sense FK): l'aplicació
comprova que existeix abans de crear el document (`src/lib/db/documents.ts`).

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| entitat | ENUM `entitat_document` | `propietat`, `persona`, `contracte`, `incidencia` |
| entitat_id | UUID NOT NULL | |
| nom | TEXT | Nom original del fitxer (1-255 caràcters) |
| mime | TEXT | Només els tipus de `TIPUS_DOCUMENT_PERMESOS` (`src/lib/validations/documents.ts`) |
| mida | INTEGER | Bytes, màxim 10 MB |
| parts | INTEGER | Nombre de trossos |
| complet | BOOLEAN | Cert quan han arribat tots els trossos; els incomplets no es llisten i s'esborren al cap d'un dia |
| pujat_per | UUID FK → `public.tenant_users` | `ON DELETE SET NULL` |
| pujat_per_persona | UUID FK → persones | Inquilí que l'ha pujat des del portal (`027`) |
| visible_llogater | BOOLEAN | Compartit amb l'inquilí al portal; `false` per defecte (`027`) |

`document_parts` (`document_id`, `idx`, `dades_enc`) guarda el contingut en trossos de
3 MB xifrats a l'aplicació amb `DATA_ENCRYPTION_KEY` (§7.1). Es parteix perquè
una funció de Vercel no accepta ni retorna més de 4,5 MB per petició: el client puja i
baixa cada tros per separat (`/api/documents/{id}/parts/{idx}`). `ON DELETE CASCADE` des
de `documents`. Només `documents` té trigger d'auditoria; els trossos no.

La taula `incidencia_adjunts` (007) no la fa servir l'aplicació: els adjunts
d'incidències també van a `documents`.

### 3.15b `despeses` — 011_tenant_despeses.sql (schema de tenant)

| Camp | Tipus | Notes |
|---|---|---|
| id | UUID PK | |
| propietat_id | UUID FK → propietats | `ON DELETE RESTRICT` |
| unitat_id | UUID FK → unitats | Opcional, per a despeses imputables a una unitat concreta |
| incidencia_id | UUID FK → incidencies | Opcional, quan la despesa prové de resoldre una incidència |
| categoria | ENUM `categoria_despesa` | `manteniment`, `subministraments`, `assegurances`, `impostos`, `comunitat`, `gestoria`, `altres` |
| concepte | TEXT NOT NULL | |
| import | NUMERIC(10,2) | `> 0` |
| data_despesa | DATE NOT NULL | |
| proveidor | TEXT | |
| factura_url | TEXT | |
| repercutible_propietari | BOOLEAN NOT NULL DEFAULT true | Si compta com a despesa a descomptar a `liquidacions.total_despeses` (§3.12) |
| notes | TEXT | |
| created_at / updated_at / deleted_at | TIMESTAMPTZ | Soft delete |

Reutilitza `update_updated_at()` (003_propietats.sql) i `registra_auditoria()`
(008_auditoria.sql), ja definides per tenant: cap funció nova.

### 3.15 `auditoria` — 008_auditoria.sql (schema de tenant)

| Camp | Tipus |
|---|---|
| id | UUID PK |
| taula | TEXT NOT NULL |
| registre_id | UUID |
| accio | ENUM `accio_auditoria` (`insert`, `update`, `delete`) |
| usuari_id | UUID FK → `public.tenant_users` |
| dades_anteriors / dades_noves | JSONB |
| created_at | TIMESTAMPTZ |

Alimentada automàticament per triggers `AFTER INSERT OR UPDATE OR DELETE`
(`trg_auditoria_<taula>`) a `propietats`, `unitats`, `persones`, `contractes`,
`contracte_conceptes`, `contracte_garanties`, `pagaments`, `pagament_linies`,
`liquidacions`, `liquidacio_linies`, `despeses`, `incidencies` i `documents`. Les
dades xifrades hi queden xifrades.

---

## 4. ENUMs

| ENUM | Schema | Valors |
|---|---|---|
| `rol_usuari` | public | admin, gestor, comptable |
| `tipus_propietat` | tenant | edifici, casa, pis, local, parking, solar, altres |
| `tipus_sol` | tenant | rural, rustic, urbanitzable |
| `estat_unitat` | tenant | vacant, ocupat, reservat, manteniment, baixa |
| `tipus_persona` | tenant | propietari, inquili, empresa |
| `estat_inquili` | tenant | actiu, moros, inactiu |
| `tipus_us_contracte` | tenant | habitatge, local, parking, industrial, altres |
| `estat_contracte` | tenant | esborrany, actiu, finalitzat, resolt |
| `estat_pagament` | tenant | pendent, remesa, cobrat, vencut, mora, regularitzat |
| `metode_pagament` | tenant | domiciliacio, transferencia, efectiu, targeta, altres |
| `prioritat_incidencia` | tenant | baixa, normal, alta, urgent |
| `estat_incidencia` | tenant | oberta, assignada, en_curs, resolta |
| `accio_auditoria` | tenant | insert, update, delete |
| `categoria_despesa` | tenant | manteniment, subministraments, assegurances, impostos, comunitat, gestoria, altres |
| `entitat_document` | tenant | propietat, persona, contracte, incidencia |
| `tipus_actualitzacio` | tenant | ipc, irav, percentatge_fix, cap |
| `tipus_concepte` | tenant | renda, escombraries, comunitat, ibi, subministraments, altres |
| `periodicitat_concepte` | tenant | mensual, anual |
| `tipus_garantia` | tenant | aval_bancari, diposit_addicional, asseguranca_impagament, altres |

Els ENUMs de schema "tenant" es creen un cop per cada `tenant_{uuid}` (search_path
actiu en el moment de la migració), no hi ha una única còpia global.

---

## 5. Constraints i la regla de negoci que implementen

| Constraint / mecanisme | Fitxer | Regla de negoci (requirements.md §5) |
|---|---|---|
| `contractes_unitat_actiu_idx` (índex únic parcial `WHERE estat='actiu'`) | 005 | #2 — una unitat només pot tenir un contracte actiu; un inquilí pot tenir-ne diversos (un per unitat) |
| `trg_check_percentatge_titularitat` | 004 | Regla 3.3 — el % de titularitat d'una propietat ha de sumar 100 |
| `trg_sync_estat_inquili_mora` + `marcar_pagaments_vencuts()` | 006, 015 | #5 — vençut amb 5 dies de marge; vençut > 30 dies des del venciment activa la mora de l'inquilí |
| `trg_prevent_reobrir_incidencia` | 007 | #6 — una incidència només es tanca quan el gestor la marca resolta; no es reobre |
| `trg_prevent_baixa_propietat` | 005 | 3.2 — no es pot donar de baixa una propietat amb unitats amb contractes actius |
| `trg_prevent_baixa_persona` | 005 | 3.3/3.4 — no es pot donar de baixa un propietari amb propietats actives, ni un inquilí amb contracte actiu |
| `trg_sync_estat_unitat` | 005 | 3.2 — l'estat "ocupat" es deriva de l'existència d'un contracte actiu |
| `registra_auditoria()` + triggers a 008 | 008 | RNF — auditoria: usuari, timestamp i valor anterior a cada modificació |
| `tenant_isolation` (RLS) | 010 | RNF — multitenancy: aïllament total de dades entre agències |
| RLS a totes les taules del tenant, sense polítiques | 024 | Defensa en profunditat: tot denegat per a `anon`/`authenticated`; l'app es connecta amb el rol propietari |
| Totes les taules de domini amb `deleted_at` | 003–007 | Convenció: mai `DELETE` físic en entitats de domini |

---

## 6. Funcions de manteniment que cal programar

`marcar_pagaments_vencuts()` (per tenant, definida a `006_pagaments.sql` i redefinida a
`015_pagaments_marge_venciment.sql` amb 5 dies de marge) s'executa cada nit a les 03:00
UTC. La migració global `016_programar_pagaments_vencuts.sql` crea
`public.marcar_pagaments_vencuts_tots_tenants()`, que recorre `public.tenants` i crida la
funció de cada schema, i la programa amb `pg_cron` (tasca `gestinmo-pagaments-vencuts`).
Els tenants nous hi entren sols. On no hi ha `pg_cron` (CI, local) la programació se salta.

`public.netejar_dades_seguretat()` (`028`) s'executa cada nit a les 03:30 UTC (tasca
`gestinmo-neteja-seguretat`): esborra els recomptes caducats i l'activitat de més de 180 dies.

Per comprovar-ne les execucions a Supabase:

```sql
SELECT status, return_message, start_time FROM cron.job_run_details ORDER BY start_time DESC LIMIT 5;
```

---

## 7. Seguretat de base de dades

### 7.1 Xifratge de camps sensibles (a l'aplicació, AES-256-GCM)

`persones.nif`, `persones.email`, `persones.iban`, `persones.representant_nif` i el
contingut dels documents (`document_parts.dades_enc`) es guarden xifrats en columnes
`BYTEA`. Es xifren i desxifren **a l'aplicació** (`src/lib/crypto/xifratge.ts`), no a la
base de dades: la connexió Vercel ↔ Supabase encara no accepta un intercanvi de claus
postquàntic (comprovat el desembre de 2026: el pooler rebutja `X25519MLKEM768`), i si
la clau o les dades en clar hi viatgessin, algú que enregistrés el trànsit les podria
llegir quan hi hagi ordinadors quàntics prou grans. Fins al desembre de 2026 es feia amb
`pgp_sym_encrypt` (pgcrypto, AES-128) i la clau viatjava a cada consulta; es va canviar
quan encara no hi havia cap dada xifrada a producció, i amb una clau nova.

- **Clau:** `DATA_ENCRYPTION_KEY`, 32 bytes aleatoris en base64. No s'emmagatzema mai a
  la base de dades ni s'hi envia. Se'n deriven amb HKDF-SHA256 dues claus separades: una
  per xifrar i una per a l'índex de cerca.
- **Algorisme:** AES-256-GCM, el que recomana la NSA (CNSA 2.0) també davant d'ordinadors
  quàntics. Format: `[versió 0x01][nonce 12 bytes][xifrat][etiqueta 16 bytes]`.
- **Context autenticat:** cada valor porta com a dades autenticades la seva taula,
  columna i fila (`persones.iban_enc:{id}`, `document_parts.dades_enc:{document}:{idx}`).
  Un valor copiat a una altra fila, columna o posició no es pot desxifrar. Per això
  l'`id` de les persones es genera a l'aplicació abans d'inserir-les.
- **Cerca i unicitat:** el xifratge no és determinista, així que `nif` porta a més
  `nif_hash`, un HMAC-SHA256 calculat a l'aplicació amb la clau de cerca. S'usa només
  per a l'índex únic `persones_nif_hash_actiu_unique`; mai es desxifra.
- **Canviar la clau** fa illegibles les dades existents: caldria un script que les
  desxifri amb la vella i les torni a xifrar amb la nova (el byte de versió ho permet).

`public.tenant_users.email` (login intern) queda **exclòs** deliberadament: ha de
romandre consultable per igualtat per a l'autenticació.

### 7.2 Pool de connexions (driver `pg`)

Configuració que ha d'aplicar `src/lib/db/pool.ts` (Agent API Engineer):

| Paràmetre | Development | Staging | Production |
|---|---|---|---|
| `max` (connexions per instància) | 5 | 10 | 20 |
| `idleTimeoutMillis` | 10000 | 10000 | 30000 |
| `connectionTimeoutMillis` | 5000 | 5000 | 5000 |
| `statement_timeout` | 10000 | 10000 | 8000 |

Un únic `Pool` per procés; `pool.on('error', ...)` es registra amb `src/lib/logger.ts`
sense tombar el procés. `statement_timeout` evita que una query lenta d'un tenant
consumeixi recursos compartits pels altres. A producció (Vercel, serverless), la
connexió passa pel *connection pooler* en mode *transaction* de Supabase (PgBouncer),
no directament al port de PostgreSQL, per evitar exhaurir connexions amb invocacions
concurrents.

### 7.3 Variables d'entorn per entorn

`DATABASE_URL` es divideix en tres variables explícites perquè no hi hagi ambigüitat
sobre a quin entorn apunta cada desplegament:

```bash
# .env.example (cometre sense valors)
DATABASE_URL_DEV=
DATABASE_URL_STAGING=
DATABASE_URL_PROD=
```

Es configuren com a secrets d'entorn a Vercel (Development / Preview / Production) —
mai les tres accessibles simultàniament des del mateix desplegament.
`src/lib/db/pool.ts` en resol una única segons `process.env.VERCEL_ENV`. Cap s'exposa
mai com a `NEXT_PUBLIC_*`.

### 7.4 Backups i point-in-time recovery (Supabase)

Backups automàtics diaris a staging i producció (retenció mínima 7 i 30 dies
respectivament). **Point-in-time recovery (PITR)** activat a producció, per revertir
un `UPDATE`/`DELETE` erroni descobert hores després sense perdre canvis legítims
posteriors. La restauració **mai** es fa sobre el projecte de producció en viu: es
restaura a un projecte/branca nova, es valida l'estat (integritat de
`contractes`/`pagaments`/`propietat_propietaris`) i només llavors es reconcilia amb les
dades actuals, amb el propietari del producte.

### 7.5 Rotació de credencials de servei

Per rotar `DATABASE_URL_PROD` sense downtime: (1) crear un rol nou de PostgreSQL amb
els mateixos privilegis, mai canviar la contrasenya del rol existent en calent;
(2) provisionar el nou `DATABASE_URL_PROD` a Vercel sense eliminar encara l'antic;
(3) desplegar i observar un període sense errors `28P01`/`53300`; (4) confirmar que cap
procés —incloent `marcar_pagaments_vencuts()` programat (§6)— usa encara el rol antic
abans de revocar-ne els privilegis. Responsabilitat compartida entre Database Engineer
(privilegis del rol nou) i DevOps (variables d'entorn).

### 7.6 Auditoria de queries (`pgaudit`)

`010_rls.sql` intenta activar l'extensió `pgaudit` (`CREATE EXTENSION IF NOT EXISTS
pgaudit`, protegit amb un bloc que capta `insufficient_privilege` sense trencar la
migració si l'entorn gestionat ho restringeix). Un cop instal·lada, cal configurar
`pgaudit.log = 'ddl, role, write'` via `ALTER SYSTEM` (requereix superusuari i recàrrega
de configuració — **no és executable dins d'una transacció de migració**; es fa des del
panell de Supabase, Database → Extensions/Settings, o amb suport de Supabase).

`pgaudit` registra DDL, canvis de rols/permisos i DML sobre taules sensibles
(`persones`, `contractes`, `pagaments`, `public.tenant_users`,
`public.tenant_user_sessions`) a nivell de base de dades, incloent accessos fora de
l'aplicació (ex: consola SQL amb credencials de servei). És **complementari, no
substitutiu**, de la taula `auditoria` per tenant (§3.15): aquella registra canvis de
negoci amb valor anterior/posterior a nivell de fila generats només des de l'aplicació;
`pgaudit` cobreix l'accés a la base de dades en si.

### 7.7 `search_path` fix a totes les funcions (mitigació de *search_path hijacking*)

Totes les funcions PL/pgSQL definides per aquestes migracions (`update_updated_at`,
`set_estat_inquili_defecte`, `check_percentatge_titularitat`, `sync_estat_unitat`,
`prevent_baixa_propietat_amb_contractes`, `prevent_baixa_persona`,
`sync_estat_inquili_mora`, `marcar_pagaments_vencuts`, `prevent_reobrir_incidencia`,
`registra_auditoria`) porten una clàusula `SET search_path` fixa a la seva definició:

- `public.update_updated_at` (`001_tenants.sql`): `SET search_path = public, pg_temp`
  (schema fix i conegut).
- Totes les funcions de schema de TENANT (`003_propietats.sql` a `008_auditoria.sql`):
  `SET search_path FROM CURRENT`. Com que aquestes migracions s'executen amb el
  `search_path` de la sessió ja apuntant a `tenant_{uuid}, public` (§1.2), `FROM CURRENT`
  captura automàticament l'schema correcte de cada tenant en el moment de crear/reemplaçar
  la funció — sense hardcodejar cap nom d'schema al fitxer de migració, que continua sent
  vàlid per a qualsevol tenant.

**Per què cal:** sense aquesta clàusula, l'`search_path` efectiu d'una funció el fixa qui
la invoca (o l'estat de la sessió en el moment de l'execució), no qui la va definir. Un
atacant amb prou permisos per crear objectes en un schema que aparegui abans a l'`search_path`
de l'invocador podria crear una funció/taula amb el mateix nom que una referenciada sense
qualificar dins d'aquestes funcions PL/pgSQL i fer-la executar amb els permisos del
definidor (*search_path hijacking*). Fixar `search_path` a la definició elimina aquesta
ambigüitat. Correspon a l'advisory de seguretat de Supabase
`function_search_path_mutable`.

### 7.8 Llista negra de camps (logs i respostes d'API)

Els camps següents no apareixen mai, en cap forma, en logs d'aplicació, missatges
d'error ni respostes d'API que no els hagin sol·licitat explícitament amb permisos
adequats:

| Camp | Ubicació | Motiu |
|---|---|---|
| `password_hash` | `public.tenant_users`, `public.portal_accessos` | Mai surt de `src/lib/auth/` |
| `iban_enc` (desxifrat) | `persones` | Dada bancària; només per a qui té permís explícit sobre Propietaris/Pagaments |
| `nif_enc`/`nif_hash` (desxifrat) | `persones` | Dada personal identificativa (RGPD) |
| `JWT_SECRET` | variable d'entorn | Compromet tota l'autenticació del tenant |
| `DATA_ENCRYPTION_KEY` | variable d'entorn | Compromet el xifratge de totes les agències |
| `DATABASE_URL_DEV`/`_STAGING`/`_PROD` | variable d'entorn | Credencials de connexió a BD |

Ho apliquen l'API Engineer (mai serialitzar aquests camps a la resposta), l'Auth
Specialist (el logger mai rep el `password_hash` ni el JWT sencer) i ho verifica el
Code Reviewer (`docs/agents/AGENT_REVIEWER.md` §3).

---

## 8. Abast de les migracions

La propera migració lliure és la `028`. Els nou mòduls de `docs/requirements.md` estan
coberts íntegrament per les taules d'aquest document; el mòdul 8 "Informes & Dashboard" és de consulta/agregació i no
requereix taules pròpies — les seves queries es construeixen sobre les taules existents.

---

## 9. Guia ràpida de `search_path` per a queries d'aplicació

Ho fa `withTenantContext` (`src/lib/auth/tenant-context.ts`); les funcions de
`src/lib/db/*.ts` reben el `client` ja preparat i mai fixen el `search_path`:

```ts
// SET no accepta paràmetres vinculats: es fa amb set_config(..., true), equivalent a SET LOCAL.
await client.query('BEGIN');
await client.query("SELECT set_config('search_path', $1, true)", [`tenant_${tenantId}, public, extensions`]);
await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
await client.query("SELECT set_config('app.current_user_id', $1, true)", [currentUserId]);
// ... queries de domini sense qualificar schema, ex: SELECT * FROM contractes WHERE ...
```

**Mai** interpolar `tenantId` directament dins d'una cadena SQL per construir
`SET search_path`; cal parametritzar-ho o validar-ho estrictament com a UUID abans
d'usar-lo amb `format()`/concatenació segura, per evitar injecció d'identificadors.

---

## Criteris de completesa (autoverificació)

- [x] Totes les entitats de `docs/requirements.md` dels mòduls 1–8 tenen taula corresponent (mòdul 9 deferit, vegeu §8)
- [x] Tots els ENUMs estan definits i coincideixen amb els estats dels requisits
- [x] El constraint d'unicitat de contracte actiu per unitat existeix (`contractes_unitat_actiu_idx`)
- [x] Totes les migracions són idempotents (`IF NOT EXISTS`, `DO $$ ... EXCEPTION WHEN duplicate_object`, `CREATE OR REPLACE TRIGGER/FUNCTION`)
- [x] `docs/db-schema.md` reflecteix l'esquema final generat
- [x] `nif`, `iban`, `email` i `representant_nif` de `persones` i els documents estan xifrats a l'aplicació amb AES-256-GCM, amb `nif_hash` com a hash determinista per a cerca/unicitat
- [x] El pool de connexions `pg`, les variables `DATABASE_URL_*` per entorn, la política de backups/PITR i el procediment de rotació de credencials estan documentats (§7)
- [x] `pgaudit` s'intenta activar a `010_rls.sql` (amb fallback documentat si l'entorn ho restringeix) i la seva configuració (`pgaudit.log`) queda documentada com a pas manual
- [x] La llista negra de camps sensibles (§7.8) està documentada i assignada als agents responsables de complir-la
- [x] Totes les funcions PL/pgSQL porten `search_path` fix a la definició (§7.7), mitigant l'advisory de seguretat `function_search_path_mutable`
