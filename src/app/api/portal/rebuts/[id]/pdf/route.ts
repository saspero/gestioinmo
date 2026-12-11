import { NextResponse, type NextRequest } from 'next/server';
import { apiError } from '../../../../../../lib/errors';
import { rebutPortal } from '../../../../../../lib/db/portal';
import { obtenirTenantConfig } from '../../../../../../lib/db/usuaris';
import { uuidSchema } from '../../../../../../lib/validations/common';
import { rebutAPdf } from '../../../../_lib/pdf-rebut';
import { ambPortal } from '../../../_lib/portal';

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return ambPortal(request, 'consulta', async ({ client, sessio, inquili }) => {
    const { id } = await params;
    const rebut = uuidSchema.safeParse(id).success ? await rebutPortal(client, sessio.personaId, id) : null;
    const agencia = rebut && (await obtenirTenantConfig(sessio.tenantId));
    if (!rebut || !agencia) return apiError('NOT_FOUND', 'Rebut no trobat.');

    const pdf = await rebutAPdf(rebut, agencia, inquili.nom);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="rebut-${rebut.dataVenciment}.pdf"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}
