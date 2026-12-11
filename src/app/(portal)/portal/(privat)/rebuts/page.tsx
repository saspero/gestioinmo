import type { Metadata } from 'next';

import { EmptyState, PageHeader } from '@/components/shared';
import { RebutsLlista } from '@/features/portal/components/rebuts-llista';
import { withPortalContext } from '@/lib/auth/tenant-context';
import { rebutsPortal } from '@/lib/db/portal';
import { getPortalSession } from '../../../_lib/session';

export const metadata: Metadata = { title: "Rebuts · Portal de l'inquilí" };

export default async function PortalRebutsPage() {
  const { tenantId, personaId } = await getPortalSession();
  const rebuts = await withPortalContext(tenantId, (client) => rebutsPortal(client, personaId));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Els meus rebuts" />
      {rebuts.length === 0 ? (
        <EmptyState title="Encara no tens cap rebut." />
      ) : (
        <RebutsLlista rebuts={rebuts} ambAdreca={new Set(rebuts.map((rebut) => rebut.adreca)).size > 1} />
      )}
    </div>
  );
}
