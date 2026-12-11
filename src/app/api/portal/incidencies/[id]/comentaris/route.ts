import type { NextRequest, NextResponse } from 'next/server';
import { apiError, apiSuccess } from '../../../../../../lib/errors';
import { crearComentariPortal } from '../../../../../../lib/db/portal';
import { uuidSchema, zodFieldErrors } from '../../../../../../lib/validations/common';
import { crearComentariPortalSchema } from '../../../../../../lib/validations/portal';
import { ambPortal } from '../../../_lib/portal';

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return ambPortal(request, 'actuar', async ({ client, sessio }) => {
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return apiError('NOT_FOUND', 'Incidència no trobada.');

    const parsed = crearComentariPortalSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'Comentari no vàlid.', zodFieldErrors(parsed.error));
    }
    const comentari = await crearComentariPortal(client, sessio.personaId, id, parsed.data.text);
    if (!comentari) return apiError('NOT_FOUND', 'Incidència no trobada.');
    return apiSuccess(comentari, undefined, 201);
  });
}
