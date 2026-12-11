import type { NextRequest } from 'next/server';
import type { NextResponse } from 'next/server';
import { authorize } from '../../../_lib/auth';
import { runHandler } from '../../../_lib/handler';
import { apiError, apiSuccess } from '../../../../../lib/errors';
import { withTenantContext } from '../../../../../lib/auth/tenant-context';
import { uuidSchema, zodFieldErrors } from '../../../../../lib/validations/common';
import { resoldreIncidenciaSchema } from '../../../../../lib/validations/incidencies';
import { resoldreIncidencia } from '../../../../../lib/db/incidencies';
import { avisarIncidencia, destinatariAvis } from '../../../../../lib/portal-correus';

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return runHandler(async () => {
    const auth = await authorize(request, 'incidencies', 'escriptura');
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return apiError('NOT_FOUND', 'Incidència no trobada.');

    const body = await request.json().catch(() => null);
    const parsed = resoldreIncidenciaSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'Dades de resolució no vàlides.', zodFieldErrors(parsed.error));
    }

    const resultat = await withTenantContext(auth.payload, async (client) => {
      const incidencia = await resoldreIncidencia(client, id, parsed.data);
      return incidencia && { incidencia, avis: await destinatariAvis(client, auth.payload.tenant_id, incidencia) };
    });
    if (!resultat) return apiError('NOT_FOUND', 'Incidència no trobada.');
    await avisarIncidencia(resultat.avis, 'resolta');
    return apiSuccess(resultat.incidencia);
  });
}
