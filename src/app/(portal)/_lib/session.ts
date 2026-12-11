// Sessió del portal per als Server Components de `(portal)`. `cache()` la resol un sol cop
// per petició entre el layout i la pàgina.

import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { verifyPortalToken } from '@/lib/auth/jwt';
import { PORTAL_COOKIE_NAME, sessioPortalVigent, type SessioPortal } from '@/lib/auth/portal';
import { withPortalContext } from '@/lib/auth/tenant-context';
import { obtenirInquiliPortal, type InquiliPortal } from '@/lib/db/portal';

export type PortalActual = SessioPortal & { inquili: InquiliPortal };

/** Comprova la sessió sencera contra la BD. `null` si no n'hi ha cap de vàlida. */
export const portalActual = cache(async (): Promise<PortalActual | null> => {
  const token = (await cookies()).get(PORTAL_COOKIE_NAME)?.value;
  const payload = token ? await verifyPortalToken(token) : null;
  const sessio = payload && (await sessioPortalVigent(payload));
  if (!sessio) return null;
  const inquili = await withPortalContext(sessio.tenantId, (client) => obtenirInquiliPortal(client, sessio.personaId));
  return inquili && { ...sessio, inquili };
});

export async function getPortalSession(): Promise<PortalActual> {
  return (await portalActual()) ?? redirect('/portal/login');
}
