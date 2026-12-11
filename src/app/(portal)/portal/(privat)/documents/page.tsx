import type { Metadata } from 'next';

import { EmptyState, PageHeader } from '@/components/shared';
import { DocumentsLlista } from '@/features/portal/components/documents-llista';
import { withPortalContext } from '@/lib/auth/tenant-context';
import { documentsPortal } from '@/lib/db/portal';
import { getPortalSession } from '../../../_lib/session';

export const metadata: Metadata = { title: "Documents · Portal de l'inquilí" };

export default async function PortalDocumentsPage() {
  const { tenantId, personaId } = await getPortalSession();
  const documents = await withPortalContext(tenantId, (client) => documentsPortal(client, personaId));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Documents" description="Els que la teva agència ha compartit amb tu." />
      {documents.length === 0 ? (
        <EmptyState title="L'agència encara no ha compartit cap document." />
      ) : (
        <DocumentsLlista documents={documents} />
      )}
    </div>
  );
}
