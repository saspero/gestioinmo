import { PortalShell } from '@/features/portal/components/portal-shell';
import { obtenirTenantConfig } from '@/lib/db/usuaris';
import { getPortalSession } from '../../_lib/session';

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const { tenantId, inquili } = await getPortalSession();
  const agencia = await obtenirTenantConfig(tenantId);

  return (
    <PortalShell agencia={agencia?.nom ?? 'Portal'} inquili={inquili.nom}>
      {!inquili.potActuar && (
        <p role="status" className="mb-6 rounded-md border border-border bg-muted p-3 text-sm text-foreground">
          Ara mateix no tens cap contracte actiu. Pots continuar consultant el teu històric, però no obrir incidències
          ni escriure-hi.
        </p>
      )}
      {children}
    </PortalShell>
  );
}
