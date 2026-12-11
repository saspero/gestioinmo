import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { PageHeader } from '@/components/shared';
import { NovaIncidenciaForm } from '@/features/portal/components/nova-incidencia-form';
import { withPortalContext } from '@/lib/auth/tenant-context';
import { contractesPortal } from '@/lib/db/portal';
import { getPortalSession } from '../../../../_lib/session';

export const metadata: Metadata = { title: "Nova incidència · Portal de l'inquilí" };

export default async function PortalNovaIncidenciaPage() {
  const { tenantId, personaId } = await getPortalSession();
  const contractes = await withPortalContext(tenantId, (client) => contractesPortal(client, personaId));
  const actius = contractes.filter((c) => c.estat === 'actiu').map(({ id, adreca }) => ({ id, adreca }));
  if (actius.length === 0) redirect('/portal/incidencies');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Nova incidència"
        description={actius.length === 1 ? actius[0].adreca : undefined}
        breadcrumbs={[{ label: 'Incidències', href: '/portal/incidencies' }, { label: 'Nova incidència' }]}
      />
      <NovaIncidenciaForm contractes={actius} />
    </div>
  );
}
