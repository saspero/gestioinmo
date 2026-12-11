import type { Metadata } from 'next';
import Link from 'next/link';

import { RestablirContrasenyaForm } from '@/features/auth/components/recuperacio-forms';
import { activarPortalAction } from '@/features/portal/actions';
import { TargetaAcces } from '@/features/portal/components/targeta-acces';
import { enllacPortalVigent } from '@/lib/auth/portal';
import { restablirContrasenyaSchema } from '@/lib/validations/auth';

export const metadata: Metadata = { title: "Portal de l'inquilí · Gestinmo", referrer: 'no-referrer' };

export default async function PortalActivarPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const valid = restablirContrasenyaSchema.shape.token.safeParse(token);
  const enllac = valid.success ? await enllacPortalVigent(valid.data) : null;

  if (!valid.success || !enllac) {
    return (
      <TargetaAcces titol="Enllaç no vàlid">
        <div className="mt-4 flex flex-col gap-4">
          <p role="alert" className="text-sm text-foreground">
            Aquest enllaç ha caducat o ja s&apos;ha fet servir. Si ja tens contrasenya, entra al portal; si no, demana a
            la teva agència que et torni a convidar.
          </p>
          <Link href="/portal/login" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            Entra al portal
          </Link>
        </div>
      </TargetaAcces>
    );
  }

  return (
    <TargetaAcces titol={enllac.agencia} descripcio="Tria la contrasenya per entrar al portal de l'inquilí.">
      <RestablirContrasenyaForm token={valid.data} action={activarPortalAction} loginHref="/portal/login" />
    </TargetaAcces>
  );
}
