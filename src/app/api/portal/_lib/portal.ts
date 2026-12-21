// Porta d'entrada de tots els endpoints del portal: valida la cookie del portal (mai la dels
// usuaris interns), comprova a la BD que l'accés i l'inquilí continuen vigents i, si
// l'operació canvia res, que tingui algun contracte actiu (docs/requirements.md §3.9).

import type { NextRequest, NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import { apiError } from '../../../../lib/errors';
import { verifyPortalToken } from '../../../../lib/auth/jwt';
import { dinsDelLimitApi } from '../../../../lib/auth/limit';
import { PORTAL_COOKIE_NAME, sessioPortalVigent, type SessioPortal } from '../../../../lib/auth/portal';
import { withPortalContext } from '../../../../lib/auth/tenant-context';
import { obtenirInquiliPortal, type InquiliPortal } from '../../../../lib/db/portal';
import { runHandler } from '../../_lib/handler';

export interface ContextPortal {
  client: PoolClient;
  sessio: SessioPortal;
  inquili: InquiliPortal;
}

/** `consulta`: només llegeix. `actuar`: crea o modifica, i cal un contracte actiu. */
export function ambPortal(
  request: NextRequest,
  mode: 'consulta' | 'actuar',
  fn: (context: ContextPortal) => Promise<NextResponse>
): Promise<NextResponse> {
  return runHandler(async () => {
    const token = request.cookies.get(PORTAL_COOKIE_NAME)?.value;
    const payload = token ? await verifyPortalToken(token) : null;
    if (payload && !dinsDelLimitApi(payload.sub)) {
      return apiError('TOO_MANY_REQUESTS', 'Massa peticions seguides. Espera un minut i torna-ho a provar.');
    }
    const sessio = payload && (await sessioPortalVigent(payload));
    if (!sessio) return apiError('UNAUTHORIZED', 'La sessió ha caducat. Torna a entrar al portal.');

    return withPortalContext(sessio.tenantId, async (client) => {
      const inquili = await obtenirInquiliPortal(client, sessio.personaId);
      if (!inquili) return apiError('UNAUTHORIZED', 'La sessió ha caducat. Torna a entrar al portal.');
      if (mode === 'actuar' && !inquili.potActuar) {
        return apiError('FORBIDDEN', 'No tens cap contracte actiu: només pots consultar el teu històric.');
      }
      return fn({ client, sessio, inquili });
    });
  });
}
