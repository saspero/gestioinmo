// Accés d'un inquilí al portal, gestionat des de la seva fitxa: consultar-lo, convidar-lo
// (o tornar-lo a convidar) i revocar-lo (docs/requirements.md §3.9).

import type { NextRequest, NextResponse } from 'next/server';
import { authorize } from '../../../_lib/auth';
import { runHandler } from '../../../_lib/handler';
import { apiError, apiSuccess } from '../../../../../lib/errors';
import type { JwtPayload } from '../../../../../lib/auth/jwt';
import { convidarPortal, obtenirAccesPortal, revocarPortal } from '../../../../../lib/auth/portal';
import { withTenantContext } from '../../../../../lib/auth/tenant-context';
import { obtenirPersona } from '../../../../../lib/db/persones';
import { obtenirTenantConfig } from '../../../../../lib/db/usuaris';
import { enviarInvitacioPortal } from '../../../../../lib/portal-correus';
import { uuidSchema } from '../../../../../lib/validations/common';

interface RouteParams {
  params: Promise<{ id: string }>;
}

async function trobarInquili(payload: JwtPayload, id: string) {
  if (!uuidSchema.safeParse(id).success) return null;
  return withTenantContext(payload, (client) => obtenirPersona(client, id, 'inquili'));
}

export async function GET(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return runHandler(async () => {
    const auth = await authorize(request, 'inquilins', 'lectura');
    if (!auth.ok) return auth.response;

    const inquili = await trobarInquili(auth.payload, (await params).id);
    if (!inquili) return apiError('NOT_FOUND', 'Inquilí no trobat.');
    return apiSuccess(await obtenirAccesPortal(auth.payload.tenant_id, inquili.id, inquili.email));
  });
}

/**
 * Convida l'inquilí al seu email. L'enllaç només es retorna si no s'ha pogut enviar el
 * correu, perquè l'agència l'hi faci arribar a mà: qui el té pot triar la contrasenya.
 */
export async function POST(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return runHandler(async () => {
    const auth = await authorize(request, 'inquilins', 'escriptura');
    if (!auth.ok) return auth.response;

    const inquili = await trobarInquili(auth.payload, (await params).id);
    if (!inquili) return apiError('NOT_FOUND', 'Inquilí no trobat.');
    if (!inquili.email) {
      return apiError('CONFLICT', "Aquest inquilí no té email. Afegeix-l'hi a la fitxa abans de convidar-lo.");
    }

    const { tenant_id: tenantId } = auth.payload;
    const token = await convidarPortal(tenantId, inquili.id, inquili.email);
    const agencia = (await obtenirTenantConfig(tenantId))?.nom ?? 'La teva agència';
    const { enviat, enllac } = await enviarInvitacioPortal(inquili.email, inquili.nom, agencia, token);
    return apiSuccess({ correuEnviat: enviat, enllac: enviat ? null : enllac }, undefined, 201);
  });
}

export async function DELETE(request: NextRequest, { params }: RouteParams): Promise<NextResponse> {
  return runHandler(async () => {
    const auth = await authorize(request, 'inquilins', 'escriptura');
    if (!auth.ok) return auth.response;

    const inquili = await trobarInquili(auth.payload, (await params).id);
    if (!inquili) return apiError('NOT_FOUND', 'Inquilí no trobat.');
    if (!(await revocarPortal(auth.payload.tenant_id, inquili.id))) {
      return apiError('NOT_FOUND', 'Aquest inquilí no té accés al portal.');
    }
    return apiSuccess({ id: inquili.id });
  });
}
