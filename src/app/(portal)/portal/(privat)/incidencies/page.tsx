import type { Metadata } from 'next';
import Link from 'next/link';

import { EmptyState, PageHeader, StatusBadge } from '@/components/shared';
import { buttonVariants } from '@/components/ui/button';
import { formatMoment } from '@/features/portal/format';
import { withPortalContext } from '@/lib/auth/tenant-context';
import { incidenciesPortal } from '@/lib/db/portal';
import { getPortalSession } from '../../../_lib/session';

export const metadata: Metadata = { title: "Incidències · Portal de l'inquilí" };

export default async function PortalIncidenciesPage() {
  const { tenantId, personaId, inquili } = await getPortalSession();
  const incidencies = await withPortalContext(tenantId, (client) => incidenciesPortal(client, personaId));
  const nova = inquili.potActuar && (
    <Link href="/portal/incidencies/nova" className={buttonVariants()}>
      Nova incidència
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Les meves incidències" actions={incidencies.length > 0 && nova} />
      {incidencies.length === 0 ? (
        <EmptyState
          title="Encara no tens cap incidència oberta."
          description="Avisa l'agència si hi ha alguna cosa espatllada."
          action={nova}
        />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {incidencies.map((incidencia) => (
            <li key={incidencia.id}>
              <Link
                href={`/portal/incidencies/${incidencia.id}`}
                className="flex items-center justify-between gap-3 p-4 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="min-w-0">
                  <span className="block break-words text-sm font-medium text-foreground">{incidencia.titol}</span>
                  <span className="block text-xs text-muted-foreground">{formatMoment(incidencia.createdAt)}</span>
                </span>
                <StatusBadge type="incidencia" value={incidencia.estat} className="shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
