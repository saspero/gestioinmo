// Accés dels inquilins al portal (docs/requirements.md §3.9): invitació, contrasenya, login i
// sessió. És independent dels usuaris interns: taules, cookie i tipus de token propis, de
// manera que una sessió del portal mai val per a l'aplicació de l'agència, ni al revés.

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { hashCerca } from '../crypto/xifratge';
import { BusinessRuleError } from '../db/business-error';
import { registrarPortal } from '../db/seguretat';
import { signPortalToken, type PortalJwtPayload } from './jwt';
import { dinsDelLimit } from './limit';
import { hashPassword, verifyPassword } from './password';
import {
  DIES_VALIDESA_INVITACIO,
  HORES_SESSIO_PORTAL,
  MAX_RECUPERACIONS_PER_HORA,
  MINUTS_VALIDESA_RECUPERACIO,
} from './portal-constants';
import type { LoginMeta } from './session';
import { getAuthPool } from './tenant-context';

/** Cookie del portal, diferent de la dels usuaris interns. El middleware la duplica. */
export const PORTAL_COOKIE_NAME = 'gestinmo_portal';

const MAX_INTENTS_FALLITS = 5;
const BLOQUEIG_MINUTS = 15;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** HMAC de l'email: a `public` no s'hi desa en clar. Majúscules i espais no compten. */
function hashEmail(email: string): string {
  return hashCerca(`portal-email:${email.trim().toLowerCase()}`)!;
}

async function enTransaccio<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getAuthPool().connect();
  try {
    await client.query('BEGIN');
    const resultat = await fn(client);
    await client.query('COMMIT');
    return resultat;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Crea un enllaç d'un sol ús i invalida els anteriors encara vigents. */
async function crearEnllac(
  client: PoolClient,
  accesId: string,
  tipus: 'invitacio' | 'recuperacio',
  minuts: number
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await client.query('UPDATE public.portal_enllacos SET used_at = now() WHERE acces_id = $1 AND used_at IS NULL', [
    accesId,
  ]);
  await client.query(
    `INSERT INTO public.portal_enllacos (acces_id, tipus, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
    [accesId, tipus, hashToken(token), minuts]
  );
  return token;
}

// --- Gestió des de l'agència ---

export type EstatAccesPortal = 'sense_acces' | 'convidat' | 'actiu' | 'revocat';

export interface AccesPortal {
  estat: EstatAccesPortal;
  convidatEl: string | null;
  ultimLogin: string | null;
  /** L'email de la fitxa ja no és el que fa servir per entrar. */
  emailCanviat: boolean;
}

export async function obtenirAccesPortal(
  tenantId: string,
  personaId: string,
  email: string | null
): Promise<AccesPortal> {
  const { rows } = await getAuthPool().query<{
    actiu: boolean;
    acceptat: boolean;
    emailHash: string;
    convidatEl: string;
    ultimLogin: string | null;
  }>(
    `SELECT actiu, password_hash IS NOT NULL AS acceptat, email_hash AS "emailHash",
            convidat_el AS "convidatEl", ultim_login AS "ultimLogin"
       FROM public.portal_accessos WHERE tenant_id = $1 AND persona_id = $2`,
    [tenantId, personaId]
  );
  const acces = rows[0];
  if (!acces) return { estat: 'sense_acces', convidatEl: null, ultimLogin: null, emailCanviat: false };
  return {
    estat: !acces.actiu ? 'revocat' : acces.acceptat ? 'actiu' : 'convidat',
    convidatEl: acces.convidatEl,
    ultimLogin: acces.ultimLogin,
    emailCanviat: !email || hashEmail(email) !== acces.emailHash,
  };
}

/**
 * Convida un inquilí (o el torna a convidar) i retorna el token de l'enllaç. Si l'accés
 * estava revocat o l'email ha canviat, la contrasenya antiga deixa de valer: l'ha de tornar
 * a triar qui rep el correu.
 */
export async function convidarPortal(tenantId: string, personaId: string, email: string): Promise<string> {
  try {
    return await enTransaccio(async (client) => {
      const { rows } = await client.query<{ id: string; teContrasenya: boolean }>(
        `INSERT INTO public.portal_accessos AS a (tenant_id, persona_id, email_hash)
         VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, persona_id) DO UPDATE
           SET password_hash = CASE WHEN a.actiu AND a.email_hash = EXCLUDED.email_hash THEN a.password_hash END,
               email_hash = EXCLUDED.email_hash,
               actiu = true, intents_fallits = 0, bloquejat_fins = NULL, convidat_el = now()
         RETURNING id, password_hash IS NOT NULL AS "teContrasenya"`,
        [tenantId, personaId, hashEmail(email)]
      );
      const { id, teContrasenya } = rows[0];
      if (!teContrasenya) await tancarSessions(client, id);
      return crearEnllac(client, id, 'invitacio', DIES_VALIDESA_INVITACIO * 24 * 60);
    });
  } catch (error) {
    if ((error as { constraint?: string }).constraint === 'portal_accessos_email_unique') {
      throw new BusinessRuleError(
        'Un altre inquilí ja entra al portal amb aquest email. Cada inquilí necessita un email propi.'
      );
    }
    throw error;
  }
}

async function tancarSessions(client: PoolClient, accesId: string): Promise<void> {
  await client.query('UPDATE public.portal_sessions SET revoked_at = now() WHERE acces_id = $1 AND revoked_at IS NULL', [
    accesId,
  ]);
}

/** Treu l'accés: tanca les sessions i invalida els enllaços pendents. */
export async function revocarPortal(tenantId: string, personaId: string): Promise<boolean> {
  return enTransaccio(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `UPDATE public.portal_accessos SET actiu = false
        WHERE tenant_id = $1 AND persona_id = $2 AND actiu RETURNING id`,
      [tenantId, personaId]
    );
    if (!rows[0]) return false;
    await tancarSessions(client, rows[0].id);
    await client.query('UPDATE public.portal_enllacos SET used_at = now() WHERE acces_id = $1 AND used_at IS NULL', [
      rows[0].id,
    ]);
    return true;
  });
}

// --- Enllaços de l'inquilí ---

/**
 * Enllaços per triar una contrasenya nova, un per cada agència on aquest email té accés. Qui
 * crida ha de respondre igual encara que no n'hi hagi cap, perquè no es pugui saber quins
 * emails hi ha.
 */
export async function sollicitarRecuperacioPortal(
  email: string,
  meta: LoginMeta = {}
): Promise<{ token: string; agencia: string }[]> {
  if (!(await dinsDelLimit('recuperacioIp', meta.ipAddress))) return [];

  const { rows } = await getAuthPool().query<{ id: string; agencia: string }>(
    `SELECT a.id, t.nom AS agencia
       FROM public.portal_accessos a JOIN public.tenants t ON t.id = a.tenant_id
      WHERE a.email_hash = $1 AND a.actiu AND a.password_hash IS NOT NULL
        AND (SELECT count(*) FROM public.portal_enllacos e
              WHERE e.acces_id = a.id AND e.tipus = 'recuperacio' AND e.created_at > now() - interval '1 hour') < $2
      ORDER BY a.created_at LIMIT 10`,
    [hashEmail(email), MAX_RECUPERACIONS_PER_HORA]
  );
  const enllacos: { token: string; agencia: string }[] = [];
  for (const { id, agencia } of rows) {
    const token = await enTransaccio((client) => crearEnllac(client, id, 'recuperacio', MINUTS_VALIDESA_RECUPERACIO));
    enllacos.push({ token, agencia });
  }
  return enllacos;
}

const ENLLAC_VIGENT = `
  FROM public.portal_enllacos e
  JOIN public.portal_accessos a ON a.id = e.acces_id
  JOIN public.tenants t ON t.id = a.tenant_id
 WHERE e.token_hash = $1 AND e.used_at IS NULL AND e.expires_at > now() AND a.actiu`;

/** Nom de l'agència si l'enllaç encara es pot fer servir, o `null`. */
export async function enllacPortalVigent(token: string): Promise<{ agencia: string } | null> {
  const { rows } = await getAuthPool().query<{ agencia: string }>(`SELECT t.nom AS agencia ${ENLLAC_VIGENT}`, [
    hashToken(token),
  ]);
  return rows[0] ?? null;
}

export interface SessioPortalNova {
  token: string;
  expiresAt: Date;
}

/**
 * Tria la contrasenya amb un enllaç (invitació o recuperació), el gasta, tanca les altres
 * sessions i n'obre una de nova. `null` si l'enllaç ja no val.
 */
export async function triarContrasenyaPortal(
  token: string,
  nova: string,
  meta: LoginMeta = {}
): Promise<SessioPortalNova | null> {
  // Abans de calcular el hash, que és lent: un token inventat no ha de costar res.
  if (!(await enllacPortalVigent(token))) return null;

  const passwordHash = await hashPassword(nova);
  const acces = await enTransaccio(async (client) => {
    const { rows } = await client.query<{ enllacId: string; id: string; tenantId: string }>(
      `SELECT e.id AS "enllacId", a.id, a.tenant_id AS "tenantId" ${ENLLAC_VIGENT} FOR UPDATE OF e, a`,
      [hashToken(token)]
    );
    const trobat = rows[0];
    if (!trobat) return null;
    await client.query('UPDATE public.portal_enllacos SET used_at = now() WHERE id = $1', [trobat.enllacId]);
    await client.query(
      `UPDATE public.portal_accessos
          SET password_hash = $2, intents_fallits = 0, bloquejat_fins = NULL, ultim_login = now() WHERE id = $1`,
      [trobat.id, passwordHash]
    );
    await tancarSessions(client, trobat.id);
    return trobat;
  });
  if (!acces) return null;
  await registrarPortal('contrasenya_canviada', acces.id, meta.ipAddress);
  return crearSessioPortal(acces.id, acces.tenantId, meta);
}

// --- Login i sessió ---

export async function crearSessioPortal(
  accesId: string,
  tenantId: string,
  meta: LoginMeta = {}
): Promise<SessioPortalNova> {
  const jti = randomUUID();
  const expiresAt = new Date(Date.now() + HORES_SESSIO_PORTAL * 3_600_000);
  await getAuthPool().query(
    `INSERT INTO public.portal_sessions (acces_id, token_jti, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [accesId, jti, meta.ipAddress ?? null, meta.userAgent ?? null, expiresAt]
  );
  const token = await signPortalToken({ sub: accesId, tenant_id: tenantId, jti }, HORES_SESSIO_PORTAL * 60);
  return { token, expiresAt };
}

export type LoginPortalResult =
  | ({ ok: true } & SessioPortalNova)
  | { ok: false; reason: 'invalid_credentials' | 'account_locked' };

let hashFals: Promise<string> | undefined;

/**
 * El mateix email pot tenir accés a més d'una agència: entra a la primera on la contrasenya
 * coincideix. Un compte inexistent, revocat o pendent d'acceptar respon igual que una
 * contrasenya incorrecta.
 */
export async function loginPortal(email: string, password: string, meta: LoginMeta = {}): Promise<LoginPortalResult> {
  if (!(await dinsDelLimit('loginIp', meta.ipAddress)) || !(await dinsDelLimit('loginEmail', `portal:${email}`))) {
    return { ok: false, reason: 'account_locked' };
  }

  const pool = getAuthPool();
  const { rows } = await pool.query<{ id: string; tenantId: string; passwordHash: string; bloquejat: boolean }>(
    `SELECT id, tenant_id AS "tenantId", password_hash AS "passwordHash",
            COALESCE(bloquejat_fins > now(), false) AS bloquejat
       FROM public.portal_accessos
      WHERE email_hash = $1 AND actiu AND password_hash IS NOT NULL
      ORDER BY created_at LIMIT 10`,
    [hashEmail(email)]
  );

  const disponibles = rows.filter((x) => !x.bloquejat);
  if (disponibles.length === 0) {
    if (rows.length > 0) return { ok: false, reason: 'account_locked' };
    // Mateix temps de resposta que amb un email existent.
    hashFals ??= hashPassword('valor-fixe-nomes-per-normalitzar-el-temps-de-resposta');
    await verifyPassword(password, await hashFals);
    // Es bloqueja als mateixos intents que un compte real: així no se'n distingeix.
    if (!(await dinsDelLimit('loginInexistent', `portal:${email}`))) return { ok: false, reason: 'account_locked' };
    return { ok: false, reason: 'invalid_credentials' };
  }

  for (const acces of disponibles) {
    if (!(await verifyPassword(password, acces.passwordHash))) continue;
    await pool.query(
      `UPDATE public.portal_accessos SET intents_fallits = 0, bloquejat_fins = NULL, ultim_login = now() WHERE id = $1`,
      [acces.id]
    );
    await registrarPortal('entrada', acces.id, meta.ipAddress);
    return { ok: true, ...(await crearSessioPortal(acces.id, acces.tenantId, meta)) };
  }

  await registrarIntentsFallits(disponibles.map((x) => x.id), meta.ipAddress);
  return { ok: false, reason: 'invalid_credentials' };
}

async function registrarIntentsFallits(accessos: string[], ip?: string): Promise<void> {
  const { rows } = await getAuthPool().query<{ id: string; bloquejat: boolean }>(
    `UPDATE public.portal_accessos
        SET intents_fallits = CASE WHEN intents_fallits + 1 >= $2 THEN 0 ELSE intents_fallits + 1 END,
            bloquejat_fins = CASE WHEN intents_fallits + 1 >= $2 THEN now() + make_interval(mins => $3)
                                  ELSE bloquejat_fins END
      WHERE id = ANY($1::uuid[])
      RETURNING id, COALESCE(bloquejat_fins > now(), false) AS bloquejat`,
    [accessos, MAX_INTENTS_FALLITS, BLOQUEIG_MINUTS]
  );
  for (const { id, bloquejat } of rows) await registrarPortal(bloquejat ? 'compte_bloquejat' : 'entrada_fallida', id, ip);
}

export interface SessioPortal {
  accesId: string;
  tenantId: string;
  personaId: string;
  jti: string;
}

/** Comprova a la BD que la sessió i l'accés continuen vigents. `null` si ja no valen. */
export async function sessioPortalVigent(payload: PortalJwtPayload): Promise<SessioPortal | null> {
  const { rows } = await getAuthPool().query<{ personaId: string }>(
    `SELECT a.persona_id AS "personaId"
       FROM public.portal_sessions s JOIN public.portal_accessos a ON a.id = s.acces_id
      WHERE s.token_jti = $1 AND a.id = $2 AND a.tenant_id = $3
        AND s.revoked_at IS NULL AND s.expires_at > now() AND a.actiu`,
    [payload.jti, payload.sub, payload.tenant_id]
  );
  if (!rows[0]) return null;
  return { accesId: payload.sub, tenantId: payload.tenant_id, personaId: rows[0].personaId, jti: payload.jti };
}

export async function tancarSessioPortal(jti: string): Promise<void> {
  await getAuthPool().query(
    'UPDATE public.portal_sessions SET revoked_at = now() WHERE token_jti = $1 AND revoked_at IS NULL',
    [jti]
  );
}

export type CanviContrasenyaPortal = 'ok' | 'contrasenya_incorrecta' | 'compte_bloquejat';

/** Canvi des del portal: demana la contrasenya actual i tanca la resta de sessions. */
export async function canviarContrasenyaPortal(
  sessio: SessioPortal,
  actual: string,
  nova: string
): Promise<CanviContrasenyaPortal> {
  const { rows } = await getAuthPool().query<{ passwordHash: string | null; bloquejat: boolean }>(
    `SELECT password_hash AS "passwordHash", COALESCE(bloquejat_fins > now(), false) AS bloquejat
       FROM public.portal_accessos WHERE id = $1 AND actiu`,
    [sessio.accesId]
  );
  const acces = rows[0];
  if (acces?.bloquejat) return 'compte_bloquejat';
  if (!acces?.passwordHash || !(await verifyPassword(actual, acces.passwordHash))) {
    await registrarIntentsFallits([sessio.accesId]);
    return 'contrasenya_incorrecta';
  }
  const passwordHash = await hashPassword(nova);
  await enTransaccio(async (client) => {
    await client.query(
      'UPDATE public.portal_accessos SET password_hash = $2, intents_fallits = 0, bloquejat_fins = NULL WHERE id = $1',
      [sessio.accesId, passwordHash]
    );
    await client.query(
      `UPDATE public.portal_sessions SET revoked_at = now()
        WHERE acces_id = $1 AND token_jti <> $2 AND revoked_at IS NULL`,
      [sessio.accesId, sessio.jti]
    );
  });
  await registrarPortal('contrasenya_canviada', sessio.accesId);
  return 'ok';
}
