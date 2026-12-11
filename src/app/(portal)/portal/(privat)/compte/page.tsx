import type { Metadata } from 'next';

import { PageHeader } from '@/components/shared';
import { CanviContrasenyaForm } from '@/features/auth/components/canvi-contrasenya-form';
import { canviarContrasenyaPortalAction } from '@/features/portal/actions';

export const metadata: Metadata = { title: "El meu compte · Portal de l'inquilí" };

export default function PortalComptePage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="El meu compte"
        description="Si canvies de telèfon, de correu o de compte bancari, avisa la teva agència."
      />
      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold text-foreground">Canviar contrasenya</h2>
        <CanviContrasenyaForm action={canviarContrasenyaPortalAction} />
      </section>
    </div>
  );
}
