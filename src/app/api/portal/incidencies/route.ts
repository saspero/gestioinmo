import type { NextRequest, NextResponse } from 'next/server';
import { apiError, apiSuccess } from '../../../../lib/errors';
import { crearIncidenciaPortal } from '../../../../lib/db/portal';
import { zodFieldErrors } from '../../../../lib/validations/common';
import { crearIncidenciaPortalSchema } from '../../../../lib/validations/portal';
import { ambPortal } from '../_lib/portal';

export async function POST(request: NextRequest): Promise<NextResponse> {
  return ambPortal(request, 'actuar', async ({ client, sessio }) => {
    const parsed = crearIncidenciaPortalSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'Dades de la incidència no vàlides.', zodFieldErrors(parsed.error));
    }
    const incidencia = await crearIncidenciaPortal(client, sessio.personaId, parsed.data);
    if (!incidencia) return apiError('NOT_FOUND', 'Contracte no trobat.');
    return apiSuccess(incidencia, undefined, 201);
  });
}
