import type { NextRequest, NextResponse } from 'next/server';
import { apiError, apiSuccess } from '../../../../lib/errors';
import { crearDocumentPortal } from '../../../../lib/db/portal';
import { zodFieldErrors } from '../../../../lib/validations/common';
import { MIDA_PART_DOCUMENT } from '../../../../lib/validations/documents';
import { crearDocumentPortalSchema } from '../../../../lib/validations/portal';
import { ambPortal } from '../_lib/portal';

/** Comença a pujar una foto o un PDF a una incidència pròpia. Mateix protocol de trossos que `/api/documents`. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  return ambPortal(request, 'actuar', async ({ client, sessio }) => {
    const parsed = crearDocumentPortalSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'Dades del document no vàlides.', zodFieldErrors(parsed.error));
    }
    const document = await crearDocumentPortal(client, sessio.personaId, parsed.data);
    if (!document) return apiError('NOT_FOUND', 'Incidència no trobada.');
    return apiSuccess({ ...document, midaPart: MIDA_PART_DOCUMENT }, undefined, 201);
  });
}
