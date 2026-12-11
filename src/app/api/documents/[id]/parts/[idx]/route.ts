import type { NextRequest, NextResponse } from 'next/server';
import { runHandler } from '../../../../_lib/handler';
import { apiError, apiSuccess } from '../../../../../../lib/errors';
import { desarPartDocument, llegirPartDocument } from '../../../../../../lib/db/documents';
import { midaPartDocument } from '../../../../../../lib/validations/documents';
import { ambDocument } from '../../../acces';
import { indexPart, llegirCosPart, respostaPart } from '../../../parts';

interface RouteParams {
  params: Promise<{ id: string; idx: string }>;
}

/** Puja un tros del fitxer, en binari (`application/octet-stream`). */
export async function PUT(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return runHandler(async () => {
    const { id, idx } = await params;
    const n = indexPart(idx);
    if (n === null) return apiError('NOT_FOUND', 'Tros no trobat.');

    const dades = await llegirCosPart(request);
    if (!dades) return apiError('VALIDATION_ERROR', 'El tros és massa gran.');

    const resultat = await ambDocument(request, id, 'escriptura', async (client, document) => {
      if (document.complet) return 'complet' as const;
      if (n >= document.parts || dades.length !== midaPartDocument(document.mida, n)) return 'mida' as const;
      await desarPartDocument(client, id, n, dades);
      return 'ok' as const;
    });
    if (!resultat.ok) return resultat.response;
    if (resultat.valor === 'complet') return apiError('CONFLICT', 'Aquest document ja està complet.');
    if (resultat.valor === 'mida') return apiError('VALIDATION_ERROR', 'El tros no té la mida esperada.');
    return apiSuccess({ idx: n });
  });
}

/** Descarrega un tros del fitxer, en binari. */
export async function GET(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return runHandler(async () => {
    const { id, idx } = await params;
    const n = indexPart(idx);
    if (n === null) return apiError('NOT_FOUND', 'Tros no trobat.');

    const resultat = await ambDocument(request, id, 'lectura', (client, document) =>
      document.complet ? llegirPartDocument(client, id, n) : Promise.resolve(null)
    );
    if (!resultat.ok) return resultat.response;
    return resultat.valor ? respostaPart(resultat.valor) : apiError('NOT_FOUND', 'Tros no trobat.');
  });
}
