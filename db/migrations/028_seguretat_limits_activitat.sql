-- migrations/028_seguretat_limits_activitat.sql
-- Descripció: Límit d'intents compartit entre tots els servidors de l'aplicació
--             (`limit_peticions`) i registre d'activitat de seguretat de cada agència
--             (`esdeveniments_seguretat`): entrades, intents fallits, bloquejos i canvis de
--             contrasenya o d'usuaris. Una tasca nocturna n'esborra el que ja no cal.
-- Depèn de: 001_tenants.sql, 002_auth.sql
-- Abast: GLOBAL — schema public, s'executa una única vegada, no per tenant

BEGIN;

-- `clau` és l'acció i un HMAC de la IP o de l'email: no s'hi desa cap dada en clar.
CREATE TABLE IF NOT EXISTS public.limit_peticions (
  clau           TEXT PRIMARY KEY,
  intents        INTEGER NOT NULL,
  finestra_fins  TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS limit_peticions_finestra_idx ON public.limit_peticions (finestra_fins);

-- `persona_id` és de la taula `persones` de l'schema del tenant: no pot tenir FK.
CREATE TABLE IF NOT EXISTS public.esdeveniments_seguretat (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  tipus       TEXT NOT NULL,
  -- Compte afectat: un usuari intern o un inquilí del portal.
  usuari_id   UUID REFERENCES public.tenant_users(id) ON DELETE CASCADE,
  persona_id  UUID,
  -- Qui ho ha fet, si no és el mateix titular.
  autor_id    UUID REFERENCES public.tenant_users(id) ON DELETE SET NULL,
  ip_address  INET,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS esdeveniments_seguretat_tenant_idx
  ON public.esdeveniments_seguretat (tenant_id, created_at DESC);

-- La IP és una dada personal: el registre es guarda 180 dies.
CREATE OR REPLACE FUNCTION public.netejar_dades_seguretat()
RETURNS void AS $$
BEGIN
  DELETE FROM public.limit_peticions WHERE finestra_fins < now();
  DELETE FROM public.esdeveniments_seguretat WHERE created_at < now() - interval '180 days';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public;

REVOKE ALL ON FUNCTION public.netejar_dades_seguretat() FROM PUBLIC;

-- Com la resta de `public`: res per a l'API pública de Supabase.
ALTER TABLE public.limit_peticions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esdeveniments_seguretat ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  REVOKE ALL ON public.limit_peticions, public.esdeveniments_seguretat FROM anon, authenticated;
  REVOKE ALL ON FUNCTION public.netejar_dades_seguretat() FROM anon, authenticated;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

-- pg_cron només existeix a Supabase: a CI i en local la programació se salta.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('gestinmo-neteja-seguretat', '30 3 * * *', 'SELECT public.netejar_dades_seguretat()');
  END IF;
END $$;

COMMIT;
