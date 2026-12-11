// Dades que veu un inquilí al portal (docs/requirements.md §3.9). Totes les funcions reben el
// `personaId` de la sessió i filtren per aquesta persona a la mateixa consulta: cap retorna
// una fila aliena, encara que qui crida s'equivoqui d'identificador. Només se seleccionen
// columnes que l'inquilí pot veure: ni costos, ni notes internes, ni dades del propietari.

import type { PoolClient } from 'pg';
import { BusinessRuleError } from './business-error';
import { rendaVigentDe } from './contractes';
import {
  MAX_DOCUMENTS_PER_INCIDENCIA,
  MAX_INCIDENCIES_PER_DIA,
  estatRebutPortal,
  type CrearDocumentPortal,
  type CrearIncidenciaPortal,
  type EstatRebutPortal,
} from '../validations/portal';
import { nombrePartsDocument } from '../validations/documents';

export interface InquiliPortal {
  nom: string;
  /** Té algun contracte actiu. Sense, només pot consultar el seu històric. */
  potActuar: boolean;
}

/** `null` si la persona ja no és un inquilí de l'agència (donada de baixa). */
export async function obtenirInquiliPortal(client: PoolClient, personaId: string): Promise<InquiliPortal | null> {
  const { rows } = await client.query<InquiliPortal>(
    `SELECT concat_ws(' ', p.nom, p.cognoms) AS nom,
            EXISTS (SELECT 1 FROM contracte_inquilins ci JOIN contractes c ON c.id = ci.contracte_id
                     WHERE ci.persona_id = p.id AND c.estat = 'actiu' AND c.deleted_at IS NULL) AS "potActuar"
       FROM persones p
      WHERE p.id = $1 AND p.tipus = 'inquili' AND p.deleted_at IS NULL`,
    [personaId]
  );
  return rows[0] ?? null;
}

// Contractes de la persona. Un esborrany encara no s'ha signat: no s'ensenya.
const ES_SEU = `EXISTS (SELECT 1 FROM contracte_inquilins ci WHERE ci.contracte_id = c.id AND ci.persona_id = $1)
        AND c.deleted_at IS NULL AND c.estat <> 'esborrany'`;

const ADRECA = `concat_ws(', ', p.adreca,
    CASE WHEN p.tipus = 'edifici' THEN u.referencia END, p.poblacio)`;

export interface ContractePortal {
  id: string;
  adreca: string;
  estat: 'actiu' | 'finalitzat' | 'resolt';
  dataInici: string;
  dataFi: string | null;
  renda: string;
  fianca: string;
  moblat: boolean;
  /** Altres imports que es cobren avui a més de la renda. */
  conceptes: { descripcio: string | null; tipus: string; import: string; periodicitat: string }[];
}

export async function contractesPortal(client: PoolClient, personaId: string): Promise<ContractePortal[]> {
  const { rows } = await client.query<ContractePortal>(
    `SELECT c.id, ${ADRECA} AS adreca, c.estat, c.data_inici::text AS "dataInici",
            COALESCE(c.data_resolucio, c.data_fi)::text AS "dataFi",
            ${rendaVigentDe('c')} AS renda, c.fianca, c.moblat,
            COALESCE((SELECT json_agg(json_build_object('descripcio', cc.descripcio, 'tipus', cc.tipus,
                               'import', cc.import::text, 'periodicitat', cc.periodicitat) ORDER BY cc.created_at)
                        FROM contracte_conceptes cc
                       WHERE cc.contracte_id = c.id AND cc.tipus <> 'renda' AND cc.vigent_des_de <= current_date
                         AND (cc.vigent_fins IS NULL OR cc.vigent_fins >= current_date)), '[]') AS conceptes
       FROM contractes c JOIN unitats u ON u.id = c.unitat_id JOIN propietats p ON p.id = u.propietat_id
      WHERE ${ES_SEU}
      ORDER BY c.estat = 'actiu' DESC, c.data_inici DESC`,
    [personaId]
  );
  return rows;
}

export interface RebutPortal {
  id: string;
  concepte: string;
  import: string;
  dataVenciment: string;
  dataCobrament: string | null;
  estat: EstatRebutPortal;
  adreca: string;
}

const REBUTS = `
  SELECT pa.id, pa.concepte, pa.import, pa.data_venciment::text AS "dataVenciment",
         pa.data_cobrament::text AS "dataCobrament", pa.estat, ${ADRECA} AS adreca
    FROM pagaments pa JOIN contractes c ON c.id = pa.contracte_id
    JOIN unitats u ON u.id = c.unitat_id JOIN propietats p ON p.id = u.propietat_id
   WHERE ${ES_SEU} AND pa.deleted_at IS NULL`;

const ambEstatPortal = (fila: RebutPortal & { estat: string }): RebutPortal => ({
  ...fila,
  estat: estatRebutPortal(fila.estat),
});

export async function rebutsPortal(client: PoolClient, personaId: string): Promise<RebutPortal[]> {
  const { rows } = await client.query<RebutPortal>(`${REBUTS} ORDER BY pa.data_venciment DESC LIMIT 200`, [personaId]);
  return rows.map(ambEstatPortal);
}

export interface RebutDetallPortal extends RebutPortal {
  linies: { descripcio: string; import: string }[];
}

export async function rebutPortal(client: PoolClient, personaId: string, id: string): Promise<RebutDetallPortal | null> {
  const { rows } = await client.query<RebutPortal>(`${REBUTS} AND pa.id = $2`, [personaId, id]);
  if (!rows[0]) return null;
  const { rows: linies } = await client.query<{ descripcio: string; import: string }>(
    'SELECT descripcio, import FROM pagament_linies WHERE pagament_id = $1 ORDER BY ordre, created_at',
    [id]
  );
  return { ...ambEstatPortal(rows[0]), linies };
}

// --- Incidències: només les que ha obert el mateix inquilí des del portal ---

export interface IncidenciaPortal {
  id: string;
  titol: string;
  descripcio: string | null;
  estat: 'oberta' | 'assignada' | 'en_curs' | 'resolta';
  adreca: string;
  createdAt: string;
  resoltaEl: string | null;
}

const INCIDENCIES = `
  SELECT i.id, i.titol, i.descripcio, i.estat, ${ADRECA} AS adreca,
         i.created_at AS "createdAt", i.resolta_el AS "resoltaEl"
    FROM incidencies i JOIN unitats u ON u.id = i.unitat_id JOIN propietats p ON p.id = u.propietat_id
   WHERE i.reportador_id = $1 AND i.origen_portal AND i.deleted_at IS NULL`;

export async function incidenciesPortal(client: PoolClient, personaId: string): Promise<IncidenciaPortal[]> {
  const { rows } = await client.query<IncidenciaPortal>(`${INCIDENCIES} ORDER BY i.created_at DESC LIMIT 200`, [
    personaId,
  ]);
  return rows;
}

export async function incidenciaPortal(
  client: PoolClient,
  personaId: string,
  id: string
): Promise<IncidenciaPortal | null> {
  const { rows } = await client.query<IncidenciaPortal>(`${INCIDENCIES} AND i.id = $2`, [personaId, id]);
  return rows[0] ?? null;
}

export interface ComentariPortal {
  id: string;
  text: string;
  /** Cert si l'ha escrit l'inquilí; si no, és de l'agència (no se'n diu la persona). */
  propi: boolean;
  createdAt: string;
}

export async function comentarisPortal(
  client: PoolClient,
  personaId: string,
  incidenciaId: string
): Promise<ComentariPortal[]> {
  const { rows } = await client.query<ComentariPortal>(
    `SELECT ic.id, ic.text, ic.autor_persona_id IS NOT NULL AS propi, ic.created_at AS "createdAt"
       FROM incidencia_comentaris ic JOIN incidencies i ON i.id = ic.incidencia_id
      WHERE ic.incidencia_id = $2 AND ic.visible_llogater
        AND i.reportador_id = $1 AND i.origen_portal AND i.deleted_at IS NULL
      ORDER BY ic.created_at`,
    [personaId, incidenciaId]
  );
  return rows;
}

/** La unitat surt del contracte: l'inquilí no la tria. Cal que sigui seu i estigui actiu. */
export async function crearIncidenciaPortal(
  client: PoolClient,
  personaId: string,
  input: CrearIncidenciaPortal
): Promise<{ id: string } | null> {
  // Bloqueja la fila de l'inquilí perquè peticions simultànies no se saltin el límit.
  await client.query('SELECT 1 FROM persones WHERE id = $1 FOR UPDATE', [personaId]);
  const { rows: recents } = await client.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM incidencies
      WHERE reportador_id = $1 AND origen_portal AND created_at > now() - interval '1 day'`,
    [personaId]
  );
  if (recents[0].total >= MAX_INCIDENCIES_PER_DIA) {
    throw new BusinessRuleError("Avui ja has obert moltes incidències. Si és urgent, truca a l'agència.");
  }
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO incidencies (unitat_id, contracte_id, reportador_id, titol, descripcio, origen_portal)
     SELECT c.unitat_id, c.id, $1, $3, $4, true
       FROM contractes c WHERE ${ES_SEU} AND c.id = $2 AND c.estat = 'actiu'
     RETURNING id`,
    [personaId, input.contracteId, input.titol, input.descripcio || null]
  );
  return rows[0] ?? null;
}

async function incidenciaOberta(client: PoolClient, personaId: string, id: string): Promise<boolean> {
  const { rows } = await client.query<{ estat: string }>(
    `SELECT estat FROM incidencies
      WHERE id = $2 AND reportador_id = $1 AND origen_portal AND deleted_at IS NULL FOR UPDATE`,
    [personaId, id]
  );
  if (!rows[0]) return false;
  if (rows[0].estat === 'resolta') {
    throw new BusinessRuleError("Aquesta incidència ja està resolta. Si el problema continua, obre'n una de nova.");
  }
  return true;
}

export async function crearComentariPortal(
  client: PoolClient,
  personaId: string,
  incidenciaId: string,
  text: string
): Promise<{ id: string } | null> {
  if (!(await incidenciaOberta(client, personaId, incidenciaId))) return null;
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO incidencia_comentaris (incidencia_id, autor_persona_id, text, visible_llogater)
     VALUES ($1, $2, $3, true) RETURNING id`,
    [incidenciaId, personaId, text]
  );
  return rows[0];
}

// --- Documents ---

export interface DocumentPortal {
  id: string;
  nom: string;
  mime: string;
  mida: number;
  parts: number;
  createdAt: string;
  entitat: string;
  entitatId: string;
}

// El que ha pujat ell mateix i el que l'agència ha compartit de: la seva fitxa, els seus
// contractes, les seves incidències i les propietats on té un contracte actiu.
const DOCUMENTS = `
  SELECT d.id, d.nom, d.mime, d.mida, d.parts, d.created_at AS "createdAt", d.entitat, d.entitat_id AS "entitatId"
    FROM documents d
   WHERE d.complet AND (d.visible_llogater OR d.pujat_per_persona = $1) AND CASE d.entitat
     WHEN 'persona' THEN d.entitat_id = $1
     WHEN 'contracte' THEN EXISTS (SELECT 1 FROM contractes c WHERE c.id = d.entitat_id AND ${ES_SEU})
     WHEN 'incidencia' THEN EXISTS (
       SELECT 1 FROM incidencies i
        WHERE i.id = d.entitat_id AND i.reportador_id = $1 AND i.origen_portal AND i.deleted_at IS NULL)
     WHEN 'propietat' THEN EXISTS (
       SELECT 1 FROM contractes c JOIN unitats u ON u.id = c.unitat_id
        WHERE u.propietat_id = d.entitat_id AND c.estat = 'actiu' AND ${ES_SEU})
     ELSE false END`;

/** Documents compartits; amb `incidenciaId`, només els d'aquella incidència. */
export async function documentsPortal(
  client: PoolClient,
  personaId: string,
  incidenciaId?: string
): Promise<DocumentPortal[]> {
  const filtre = incidenciaId ? "AND d.entitat = 'incidencia' AND d.entitat_id = $2" : "AND d.entitat <> 'incidencia'";
  const { rows } = await client.query<DocumentPortal>(
    `${DOCUMENTS} ${filtre} ORDER BY d.created_at DESC LIMIT 200`,
    incidenciaId ? [personaId, incidenciaId] : [personaId]
  );
  return rows;
}

export async function documentPortal(client: PoolClient, personaId: string, id: string): Promise<DocumentPortal | null> {
  const { rows } = await client.query<DocumentPortal>(`${DOCUMENTS} AND d.id = $2`, [personaId, id]);
  return rows[0] ?? null;
}

/** Comença a adjuntar un fitxer a una incidència pròpia i oberta. */
export async function crearDocumentPortal(
  client: PoolClient,
  personaId: string,
  input: CrearDocumentPortal
): Promise<{ id: string; parts: number } | null> {
  if (!(await incidenciaOberta(client, personaId, input.incidenciaId))) return null;
  // Les pujades que havien quedat a mitges no compten per al límit.
  await client.query(
    `DELETE FROM documents WHERE NOT complet AND entitat = 'incidencia' AND entitat_id = $1 AND pujat_per_persona = $2`,
    [input.incidenciaId, personaId]
  );
  const { rows: pujats } = await client.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM documents
      WHERE entitat = 'incidencia' AND entitat_id = $1 AND pujat_per_persona = $2`,
    [input.incidenciaId, personaId]
  );
  if (pujats[0].total >= MAX_DOCUMENTS_PER_INCIDENCIA) {
    throw new BusinessRuleError(`Només s'hi poden adjuntar ${MAX_DOCUMENTS_PER_INCIDENCIA} fitxers.`);
  }
  const { rows } = await client.query<{ id: string; parts: number }>(
    `INSERT INTO documents (entitat, entitat_id, nom, mime, mida, parts, pujat_per_persona, visible_llogater)
     VALUES ('incidencia', $1, $2, $3, $4, $5, $6, true) RETURNING id, parts`,
    [input.incidenciaId, input.nom, input.mime, input.mida, nombrePartsDocument(input.mida), personaId]
  );
  return rows[0];
}

/** Pujada en curs de la mateixa persona: és l'única que pot rebre trossos. */
export async function pujadaPortal(
  client: PoolClient,
  personaId: string,
  id: string
): Promise<{ mida: number; parts: number } | null> {
  const { rows } = await client.query<{ mida: number; parts: number }>(
    'SELECT mida, parts FROM documents WHERE id = $1 AND pujat_per_persona = $2 AND NOT complet',
    [id, personaId]
  );
  return rows[0] ?? null;
}
