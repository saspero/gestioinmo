// Límit de peticions (docs/architecture.md §10). Dos mecanismes:
//   - `dinsDelLimit`: recompte a la BD, compartit entre tots els servidors. Per al que un
//     atacant pot provar sense haver entrat (login, recuperació de contrasenya).
//   - `dinsDelLimitApi`: recompte en memòria de cada servidor, sense cost de BD. Frena un
//     compte que fa peticions sense parar un cop dins.

import { hashCerca } from '../crypto/xifratge';
import { logger } from '../logger';
import { getAuthPool } from './tenant-context';

interface Limit {
  max: number;
  minuts: number;
}

export const LIMITS = {
  /** Una oficina sencera pot sortir a internet amb la mateixa IP. */
  loginIp: { max: 40, minuts: 15 },
  /** Per sobre dels 5 intents que bloquegen un compte: atura les ràfegues simultànies. */
  loginEmail: { max: 20, minuts: 15 },
  /** El mateix llindar i durada que el bloqueig d'un compte real, perquè no es distingeixin. */
  loginInexistent: { max: 5, minuts: 15 },
  recuperacioIp: { max: 10, minuts: 60 },
} as const satisfies Record<string, Limit>;

/**
 * Compta un intent i diu si encara és dins del límit. És una sola sentència, així que amb
 * peticions simultànies no se n'escapa cap. Sense valor (IP desconeguda) no limita. Si falla
 * la BD deixa passar: el bloqueig de cada compte continua actuant.
 */
export async function dinsDelLimit(accio: keyof typeof LIMITS, valor: string | undefined): Promise<boolean> {
  if (!valor) return true;
  const { max, minuts } = LIMITS[accio];
  try {
    const { rows } = await getAuthPool().query<{ intents: number }>(
      `INSERT INTO public.limit_peticions AS l (clau, intents, finestra_fins)
       VALUES ($1, 1, now() + make_interval(mins => $2))
       ON CONFLICT (clau) DO UPDATE
         SET intents = CASE WHEN l.finestra_fins <= now() THEN 1 ELSE l.intents + 1 END,
             finestra_fins = CASE WHEN l.finestra_fins <= now() THEN EXCLUDED.finestra_fins ELSE l.finestra_fins END
       RETURNING intents`,
      [`${accio}:${hashCerca(`limit:${valor}`)}`, minuts]
    );
    const { intents } = rows[0];
    if (intents === max + 1) logger.warn("Límit d'intents superat", { accio });
    return intents <= max;
  } catch (error) {
    logger.error("No s'ha pogut comprovar el límit d'intents", {
      accio,
      error: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

/** Una pantalla en fa menys de deu: 600 per minut només les fa un programa. */
export const MAX_PETICIONS_API_PER_MINUT = 600;
const MAX_COMPTES_EN_MEMORIA = 10_000;

const comptes = new Map<string, { peticions: number; fins: number }>();

export function dinsDelLimitApi(compte: string, ara = Date.now()): boolean {
  const actual = comptes.get(compte);
  if (actual && actual.fins > ara) {
    actual.peticions += 1;
    if (actual.peticions === MAX_PETICIONS_API_PER_MINUT + 1) logger.warn("Límit de peticions a l'API superat", { compte });
    return actual.peticions <= MAX_PETICIONS_API_PER_MINUT;
  }
  if (comptes.size >= MAX_COMPTES_EN_MEMORIA) comptes.clear();
  comptes.set(compte, { peticions: 1, fins: ara + 60_000 });
  return true;
}
