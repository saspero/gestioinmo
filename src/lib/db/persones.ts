// Camps sensibles (docs/db-schema.md §7.1): `nif`, `email`, `iban` i `representant_nif`
// es xifren i desxifren a l'aplicació amb `src/lib/crypto/xifratge.ts` (AES-256-GCM).
// A la base de dades només hi arriben els valors ja xifrats: la clau no hi viatja mai.
// Cada valor queda lligat a la seva fila i columna (`contextCamp`), i per això l'`id`
// de la persona es genera aquí abans d'inserir-la.

import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { desxifrarText, hashCerca, xifrarText } from '../crypto/xifratge';
import { BusinessRuleError } from './business-error';
import { buildLimitOffsetClause, buildOrderByClause, buildMeta } from './pagination';
import type { LlistarPersonesQuery, ActualitzarPersona } from '../validations/persones';

export type TipusPersona = 'propietari' | 'inquili' | 'empresa';

export interface Persona {
  id: string;
  tipus: TipusPersona;
  nom: string;
  cognoms: string | null;
  nif: string | null;
  email: string | null;
  telefon: string | null;
  iban: string | null;
  adreca: string | null;
  notes: string | null;
  estatInquili: string | null;
  personaJuridica: boolean;
  representantNom: string | null;
  representantNif: string | null;
  representantCarrec: string | null;
  createdAt: string;
  updatedAt: string;
}

type CampXifrat = 'nif_enc' | 'email_enc' | 'iban_enc' | 'representant_nif_enc';

/** Dades autenticades de cada valor xifrat: el lliga a la seva taula, columna i fila. */
export function contextCamp(columna: CampXifrat, personaId: string): string {
  return `persones.${columna}:${personaId}`;
}

type FilaPersona = Omit<Persona, 'nif' | 'email' | 'iban' | 'representantNif'> & {
  nifEnc: Buffer | null;
  emailEnc: Buffer | null;
  ibanEnc: Buffer | null;
  representantNifEnc: Buffer | null;
};

const PERSONA_COLUMNS = `
  id, tipus, nom, cognoms,
  nif_enc AS "nifEnc",
  email_enc AS "emailEnc",
  telefon,
  iban_enc AS "ibanEnc",
  adreca, notes, estat_inquili AS "estatInquili",
  persona_juridica AS "personaJuridica",
  representant_nom AS "representantNom",
  representant_nif_enc AS "representantNifEnc",
  representant_carrec AS "representantCarrec",
  created_at AS "createdAt", updated_at AS "updatedAt"
`;

function desxifrarPersona(fila: FilaPersona): Persona {
  const { nifEnc, emailEnc, ibanEnc, representantNifEnc, ...resta } = fila;
  return {
    ...resta,
    nif: desxifrarText(nifEnc, contextCamp('nif_enc', fila.id)),
    email: desxifrarText(emailEnc, contextCamp('email_enc', fila.id)),
    iban: desxifrarText(ibanEnc, contextCamp('iban_enc', fila.id)),
    representantNif: desxifrarText(representantNifEnc, contextCamp('representant_nif_enc', fila.id)),
  };
}

const PERSONES_SORT_COLUMNS = ['nom', 'cognoms', 'created_at'] as const;

export async function llistarPersones(
  client: PoolClient,
  tipus: TipusPersona,
  query: LlistarPersonesQuery
): Promise<{ data: Persona[]; meta: { page: number; pageSize: number; total: number } }> {
  const conditions: string[] = ['deleted_at IS NULL', 'tipus = $1'];
  const values: unknown[] = [tipus];

  if (query.q) {
    values.push(`%${query.q}%`);
    conditions.push(`(nom ILIKE $${values.length} OR cognoms ILIKE $${values.length})`);
  }
  if (query.estatInquili) {
    values.push(query.estatInquili);
    conditions.push(`estat_inquili = $${values.length}`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const orderBy = buildOrderByClause(query, PERSONES_SORT_COLUMNS, 'nom');
  const { clause: limitOffset, values: limitOffsetValues } = buildLimitOffsetClause(query, values.length + 1);

  const { rows } = await client.query<FilaPersona>(
    `SELECT ${PERSONA_COLUMNS} FROM persones ${where} ${orderBy} ${limitOffset}`,
    [...values, ...limitOffsetValues]
  );
  const { rows: countRows } = await client.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM persones ${where}`,
    values
  );

  return { data: rows.map(desxifrarPersona), meta: buildMeta(query, Number(countRows[0]?.total ?? 0)) };
}

export async function obtenirPersona(client: PoolClient, id: string, tipus: TipusPersona): Promise<Persona | null> {
  const { rows } = await client.query<FilaPersona>(
    `SELECT ${PERSONA_COLUMNS} FROM persones WHERE id = $1 AND tipus = $2 AND deleted_at IS NULL`,
    [id, tipus]
  );
  return rows[0] ? desxifrarPersona(rows[0]) : null;
}

interface CrearPersonaInput {
  personaJuridica?: boolean;
  representantNom?: string;
  representantNif?: string;
  representantCarrec?: string;
  nom: string;
  cognoms?: string;
  nif?: string;
  email?: string;
  telefon?: string;
  iban?: string;
  adreca?: string;
  notes?: string;
}

export async function crearPersona(client: PoolClient, tipus: TipusPersona, input: CrearPersonaInput): Promise<Persona> {
  const id = randomUUID();
  // Física: sense representant. Jurídica: sense cognoms (constraint persones_juridica_coherent).
  const juridica = input.personaJuridica ?? false;
  await client.query(
    `INSERT INTO persones (id, tipus, nom, cognoms, nif_enc, nif_hash, email_enc, telefon, iban_enc, adreca, notes,
                           persona_juridica, representant_nom, representant_nif_enc, representant_carrec)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [
      id,
      tipus,
      input.nom,
      juridica ? null : (input.cognoms ?? null),
      xifrarText(input.nif, contextCamp('nif_enc', id)),
      hashCerca(input.nif),
      xifrarText(input.email, contextCamp('email_enc', id)),
      input.telefon ?? null,
      xifrarText(input.iban, contextCamp('iban_enc', id)),
      input.adreca ?? null,
      input.notes ?? null,
      juridica,
      juridica ? (input.representantNom ?? null) : null,
      juridica ? xifrarText(input.representantNif, contextCamp('representant_nif_enc', id)) : null,
      juridica ? (input.representantCarrec ?? null) : null,
    ]
  );

  const persona = await obtenirPersona(client, id, tipus);
  if (!persona) {
    throw new Error("No s'ha pogut recuperar la persona acabada de crear.");
  }
  return persona;
}

export async function actualitzarPersona(
  client: PoolClient,
  id: string,
  tipus: TipusPersona,
  input: ActualitzarPersona
): Promise<Persona | null> {
  const sets: string[] = [];
  const values: unknown[] = [];

  const push = (column: string, value: unknown): void => {
    values.push(value);
    sets.push(`${column} = $${values.length}`);
  };
  const pushEncrypted = (column: CampXifrat, hashColumn: string | null, value: string | null | undefined): void => {
    if (value === undefined) return;
    push(column, xifrarText(value, contextCamp(column, id)));
    if (hashColumn) push(hashColumn, hashCerca(value));
  };

  // Canviar de física a jurídica (o al revés) buida els camps que deixen de tenir sentit.
  // Els camps que el canvi buida no es poden assignar a la mateixa sentència.
  const juridica = input.personaJuridica;
  if (juridica !== undefined) {
    push('persona_juridica', juridica);
    if (juridica) {
      sets.push('cognoms = NULL');
    } else {
      sets.push('representant_nom = NULL', 'representant_nif_enc = NULL', 'representant_carrec = NULL');
    }
  }
  if (juridica !== false) {
    if (input.representantNom !== undefined) push('representant_nom', input.representantNom);
    if (input.representantCarrec !== undefined) push('representant_carrec', input.representantCarrec);
    pushEncrypted('representant_nif_enc', null, input.representantNif);
  }

  if (input.nom !== undefined) push('nom', input.nom);
  if (input.cognoms !== undefined && juridica !== true) push('cognoms', input.cognoms);
  if (input.telefon !== undefined) push('telefon', input.telefon);
  if (input.adreca !== undefined) push('adreca', input.adreca);
  if (input.notes !== undefined) push('notes', input.notes);
  pushEncrypted('nif_enc', 'nif_hash', input.nif);
  pushEncrypted('email_enc', null, input.email);
  pushEncrypted('iban_enc', null, input.iban);

  if (sets.length === 0) {
    return obtenirPersona(client, id, tipus);
  }

  values.push(id, tipus);
  await client.query(
    `UPDATE persones SET ${sets.join(', ')}
      WHERE id = $${values.length - 1} AND tipus = $${values.length} AND deleted_at IS NULL`,
    values
  );
  return obtenirPersona(client, id, tipus);
}

export async function donarBaixaPersona(client: PoolClient, id: string, tipus: TipusPersona): Promise<boolean> {
  if (tipus === 'propietari') {
    const { rows } = await client.query(
      `SELECT 1
         FROM propietat_propietaris pp
         JOIN propietats p ON p.id = pp.propietat_id
        WHERE pp.persona_id = $1 AND p.deleted_at IS NULL
        LIMIT 1`,
      [id]
    );
    if (rows.length > 0) {
      throw new BusinessRuleError(
        'No es pot donar de baixa aquest propietari: encara té propietats associades. Elimina primer la seva titularitat o transfereix-la.'
      );
    }
  }

  const { rowCount } = await client.query(
    'UPDATE persones SET deleted_at = now() WHERE id = $1 AND tipus = $2 AND deleted_at IS NULL',
    [id, tipus]
  );
  return (rowCount ?? 0) > 0;
}
