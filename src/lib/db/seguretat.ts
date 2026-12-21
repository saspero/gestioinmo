// Registre d'activitat de seguretat (`public.esdeveniments_seguretat`, migració 028). El veu
// l'administrador de l'agència a Configuració › Seguretat.

import type { PoolClient } from 'pg';
import { logger } from '../logger';
import { getDomainPool } from './pool';

export const TIPUS_ESDEVENIMENT = [
  'entrada',
  'entrada_fallida',
  'compte_bloquejat',
  'contrasenya_canviada',
  'contrasenya_recuperada',
  'contrasenya_restablerta',
  'usuari_creat',
  'usuari_desactivat',
  'usuari_reactivat',
] as const;
export type TipusEsdeveniment = (typeof TIPUS_ESDEVENIMENT)[number];

export interface Esdeveniment {
  id: string;
  tipus: TipusEsdeveniment;
  /** Nom del compte afectat. */
  qui: string;
  /** Cert si és un inquilí del portal. */
  portal: boolean;
  /** Administrador que ho ha fet, si no és el mateix titular. */
  autor: string | null;
  ip: string | null;
  createdAt: string;
}

interface Detalls {
  ip?: string;
  autorId?: string;
}

// Mai fa fallar l'operació que s'està registrant.
async function registrar(sql: string, values: unknown[]): Promise<void> {
  try {
    await getDomainPool().query(sql, values);
  } catch (error) {
    logger.error("No s'ha pogut registrar un esdeveniment de seguretat", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export function registrarUsuari(tipus: TipusEsdeveniment, usuariId: string, { ip, autorId }: Detalls = {}): Promise<void> {
  return registrar(
    `INSERT INTO public.esdeveniments_seguretat (tenant_id, tipus, usuari_id, ip_address, autor_id)
     SELECT tenant_id, $2, id, $3, $4 FROM public.tenant_users WHERE id = $1`,
    [usuariId, tipus, ip ?? null, autorId ?? null]
  );
}

export function registrarPortal(tipus: TipusEsdeveniment, accesId: string, ip?: string): Promise<void> {
  return registrar(
    `INSERT INTO public.esdeveniments_seguretat (tenant_id, tipus, persona_id, ip_address)
     SELECT tenant_id, $2, persona_id, $3 FROM public.portal_accessos WHERE id = $1`,
    [accesId, tipus, ip ?? null]
  );
}

/** Els més recents primer. `client` ve de `withTenantContext`: hi llegeix el nom dels inquilins. */
export async function llistarEsdeveniments(client: PoolClient, tenantId: string): Promise<Esdeveniment[]> {
  const { rows } = await client.query<Esdeveniment>(
    `SELECT e.id, e.tipus, e.persona_id IS NOT NULL AS portal, host(e.ip_address) AS ip,
            COALESCE(NULLIF(concat_ws(' ', u.nom, u.cognoms), ''), NULLIF(concat_ws(' ', p.nom, p.cognoms), ''), '—') AS qui,
            NULLIF(concat_ws(' ', a.nom, a.cognoms), '') AS autor,
            to_char(e.created_at AT TIME ZONE 'Europe/Madrid', 'DD/MM/YYYY HH24:MI') AS "createdAt"
       FROM public.esdeveniments_seguretat e
       LEFT JOIN public.tenant_users u ON u.id = e.usuari_id
       LEFT JOIN public.tenant_users a ON a.id = e.autor_id
       LEFT JOIN persones p ON p.id = e.persona_id
      WHERE e.tenant_id = $1
      ORDER BY e.created_at DESC
      LIMIT 100`,
    [tenantId]
  );
  return rows;
}
