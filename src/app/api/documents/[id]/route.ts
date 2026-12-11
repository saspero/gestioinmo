import type { NextRequest, NextResponse } from 'next/server';
import { runHandler } from '../../_lib/handler';
import { apiError, apiSuccess } from '../../../../lib/errors';
import { compartirDocument, esborrarDocument } from '../../../../lib/db/documents';
import { zodFieldErrors } from '../../../../lib/validations/common';
import { compartirDocumentSchema } from '../../../../lib/validations/documents';
import { ambDocument } from '../acces';

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** Comparteix el document amb l'inquilí al portal, o el deixa de compartir. */
export async function PATCH(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return runHandler(async () => {
    const { id } = await params;
    const parsed = compartirDocumentSchema.safeParse(await request.json().catch(() => null));
    const resultat = await ambDocument(request, id, 'escriptura', (client) =>
      parsed.success ? compartirDocument(client, id, parsed.data.visibleLlogater) : Promise.resolve(null)
    );
    if (!resultat.ok) return resultat.response;
    if (!parsed.success) return apiError('VALIDATION_ERROR', 'Dades no vàlides.', zodFieldErrors(parsed.error));
    return apiSuccess(resultat.valor);
  });
}

export async function DELETE(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return runHandler(async () => {
    const { id } = await params;
    const resultat = await ambDocument(request, id, 'escriptura', (client) => esborrarDocument(client, id));
    if (!resultat.ok) return resultat.response;
    return apiSuccess({ id });
  });
}
