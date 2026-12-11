import type { NextRequest, NextResponse } from 'next/server';
import { apiError, apiSuccess } from '../../../../../../lib/errors';
import { completarDocument } from '../../../../../../lib/db/documents';
import { pujadaPortal } from '../../../../../../lib/db/portal';
import { uuidSchema } from '../../../../../../lib/validations/common';
import { ambPortal } from '../../../_lib/portal';

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return ambPortal(request, 'actuar', async ({ client, sessio }) => {
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success || !(await pujadaPortal(client, sessio.personaId, id))) {
      return apiError('NOT_FOUND', 'Document no trobat.');
    }
    await completarDocument(client, id);
    return apiSuccess({ id });
  });
}
