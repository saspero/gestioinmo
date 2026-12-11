import type { NextRequest, NextResponse } from 'next/server';
import { apiError, apiSuccess } from '../../../../../../../lib/errors';
import { desarPartDocument, llegirPartDocument } from '../../../../../../../lib/db/documents';
import { documentPortal, pujadaPortal } from '../../../../../../../lib/db/portal';
import { uuidSchema } from '../../../../../../../lib/validations/common';
import { midaPartDocument } from '../../../../../../../lib/validations/documents';
import { indexPart, llegirCosPart, respostaPart } from '../../../../../documents/parts';
import { ambPortal } from '../../../../_lib/portal';

interface RouteParams {
  params: Promise<{ id: string; idx: string }>;
}

export async function PUT(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return ambPortal(request, 'actuar', async ({ client, sessio }) => {
    const { id, idx } = await params;
    const n = indexPart(idx);
    if (n === null || !uuidSchema.safeParse(id).success) return apiError('NOT_FOUND', 'Tros no trobat.');

    const pujada = await pujadaPortal(client, sessio.personaId, id);
    if (!pujada) return apiError('NOT_FOUND', 'Document no trobat.');

    const dades = await llegirCosPart(request);
    if (!dades) return apiError('VALIDATION_ERROR', 'El tros és massa gran.');
    if (n >= pujada.parts || dades.length !== midaPartDocument(pujada.mida, n)) {
      return apiError('VALIDATION_ERROR', 'El tros no té la mida esperada.');
    }
    await desarPartDocument(client, id, n, dades);
    return apiSuccess({ idx: n });
  });
}

export async function GET(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return ambPortal(request, 'consulta', async ({ client, sessio }) => {
    const { id, idx } = await params;
    const n = indexPart(idx);
    if (n === null || !uuidSchema.safeParse(id).success) return apiError('NOT_FOUND', 'Tros no trobat.');

    const document = await documentPortal(client, sessio.personaId, id);
    const dades = document && (await llegirPartDocument(client, id, n));
    return dades ? respostaPart(dades) : apiError('NOT_FOUND', 'Tros no trobat.');
  });
}
