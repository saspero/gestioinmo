import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PageHeader, StatusBadge } from '@/components/shared';
import { DocumentsLlista } from '@/features/portal/components/documents-llista';
import { RespondreIncidencia } from '@/features/portal/components/respondre-incidencia';
import { formatMoment } from '@/features/portal/format';
import { withPortalContext } from '@/lib/auth/tenant-context';
import { comentarisPortal, documentsPortal, incidenciaPortal } from '@/lib/db/portal';
import { uuidSchema } from '@/lib/validations/common';
import { getPortalSession } from '../../../../_lib/session';

export const metadata: Metadata = { title: "Incidència · Portal de l'inquilí" };

export default async function PortalIncidenciaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tenantId, personaId, inquili } = await getPortalSession();
  if (!uuidSchema.safeParse(id).success) notFound();

  const { incidencia, comentaris, documents } = await withPortalContext(tenantId, async (client) => ({
    incidencia: await incidenciaPortal(client, personaId, id),
    comentaris: await comentarisPortal(client, personaId, id),
    documents: await documentsPortal(client, personaId, id),
  }));
  if (!incidencia) notFound();
  const oberta = incidencia.estat !== 'resolta';

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <PageHeader
          title={incidencia.titol}
          description={incidencia.adreca}
          breadcrumbs={[{ label: 'Incidències', href: '/portal/incidencies' }, { label: incidencia.titol }]}
          actions={<StatusBadge type="incidencia" value={incidencia.estat} />}
        />
        <p className="text-xs text-muted-foreground">
          Enviada el {formatMoment(incidencia.createdAt)}
          {incidencia.resoltaEl && ` · Resolta el ${formatMoment(incidencia.resoltaEl)}`}
        </p>
        {incidencia.descripcio && (
          <p className="whitespace-pre-wrap break-words text-sm text-foreground">{incidencia.descripcio}</p>
        )}
      </div>

      {documents.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-foreground">Fitxers</h2>
          <DocumentsLlista documents={documents} />
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-foreground">Missatges</h2>
        {comentaris.length === 0 ? (
          <p className="text-sm text-muted-foreground">Encara no hi ha cap missatge.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {comentaris.map((comentari) => (
              <li
                key={comentari.id}
                className={`rounded-lg border border-border p-3 text-sm ${comentari.propi ? 'ml-8 bg-muted' : 'mr-8'}`}
              >
                <p className="text-xs font-medium text-muted-foreground">
                  {comentari.propi ? 'Tu' : "L'agència"} · {formatMoment(comentari.createdAt)}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-foreground">{comentari.text}</p>
              </li>
            ))}
          </ul>
        )}
        {oberta && inquili.potActuar && <RespondreIncidencia incidenciaId={id} />}
        {!oberta && (
          <p className="text-sm text-muted-foreground">
            Aquesta incidència està resolta. Si el problema continua, obre&apos;n una de nova.
          </p>
        )}
      </section>
    </div>
  );
}
