-- migrations/027_portal_visibilitat.sql
-- Descripció: Què veu l'inquilí al portal (docs/requirements.md §3.9). Tot neix ocult: els
--             comentaris i documents que ja hi ha continuen sent interns de l'agència.
-- Depèn de: 004_persones.sql, 007_incidencies.sql, 019_documents.sql
-- Abast: schema de TENANT — s'executa amb `search_path` apuntant a `tenant_{uuid}`
--        (mai s'executa contra `public`)

BEGIN;

-- Cert només en les incidències que ha obert el mateix inquilí des del portal.
ALTER TABLE incidencies ADD COLUMN IF NOT EXISTS origen_portal BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE incidencia_comentaris ADD COLUMN IF NOT EXISTS visible_llogater BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE documents ADD COLUMN IF NOT EXISTS visible_llogater BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS pujat_per_persona UUID REFERENCES persones(id) ON DELETE SET NULL;

COMMIT;
