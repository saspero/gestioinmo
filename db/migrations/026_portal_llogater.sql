-- migrations/026_portal_llogater.sql
-- Descripció: Accés dels inquilins al portal (docs/requirements.md §3.9): comptes, sessions
--             i enllaços d'invitació o de recuperació. Separats de `tenant_users`: un
--             inquilí mai és un usuari intern de l'agència.
--             L'email no s'hi desa en clar: només un HMAC calculat a l'aplicació, per
--             trobar el compte en iniciar sessió. Dels enllaços se'n desa el hash SHA-256.
-- Depèn de: 001_tenants.sql
-- Abast: GLOBAL — schema public, s'executa una única vegada, no per tenant

BEGIN;

-- `persona_id` és de la taula `persones` de l'schema del tenant: no pot tenir FK.
CREATE TABLE IF NOT EXISTS public.portal_accessos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  persona_id      UUID NOT NULL,
  email_hash      TEXT NOT NULL,
  -- NULL fins que l'inquilí accepta la invitació i tria la contrasenya.
  password_hash   TEXT,
  actiu           BOOLEAN NOT NULL DEFAULT true,
  intents_fallits INTEGER NOT NULL DEFAULT 0,
  bloquejat_fins  TIMESTAMPTZ,
  ultim_login     TIMESTAMPTZ,
  convidat_el     TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT portal_accessos_persona_unique UNIQUE (tenant_id, persona_id),
  CONSTRAINT portal_accessos_email_unique UNIQUE (tenant_id, email_hash)
);

CREATE INDEX IF NOT EXISTS portal_accessos_email_idx ON public.portal_accessos (email_hash);

CREATE OR REPLACE TRIGGER trg_portal_accessos_updated_at
  BEFORE UPDATE ON public.portal_accessos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE TABLE IF NOT EXISTS public.portal_sessions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  acces_id   UUID NOT NULL REFERENCES public.portal_accessos(id) ON DELETE CASCADE,
  token_jti  UUID NOT NULL,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT portal_sessions_jti_unique UNIQUE (token_jti)
);

CREATE INDEX IF NOT EXISTS portal_sessions_acces_idx ON public.portal_sessions (acces_id);

CREATE TABLE IF NOT EXISTS public.portal_enllacos (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  acces_id   UUID NOT NULL REFERENCES public.portal_accessos(id) ON DELETE CASCADE,
  tipus      TEXT NOT NULL CHECK (tipus IN ('invitacio', 'recuperacio')),
  token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  CONSTRAINT portal_enllacos_token_hash_unique UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS portal_enllacos_acces_idx ON public.portal_enllacos (acces_id, created_at);

-- Com la resta de `public`: res per a l'API pública de Supabase.
ALTER TABLE public.portal_accessos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_enllacos ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  REVOKE ALL ON public.portal_accessos, public.portal_sessions, public.portal_enllacos FROM anon, authenticated;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

COMMIT;
