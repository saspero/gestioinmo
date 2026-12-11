import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { LoginForm } from '@/features/auth/components/login-form';
import { loginPortalAction } from '@/features/portal/actions';
import { TargetaAcces } from '@/features/portal/components/targeta-acces';
import { portalActual } from '../../../_lib/session';

export const metadata: Metadata = { title: "Portal de l'inquilí · Gestinmo" };

export default async function PortalLoginPage() {
  if (await portalActual()) redirect('/portal');

  return (
    <TargetaAcces
      titol="Portal de l'inquilí"
      descripcio="Entra-hi amb el correu on vas rebre la invitació de la teva agència."
    >
      <LoginForm action={loginPortalAction} />
      <Link
        href="/portal/recuperar"
        className="mt-4 block text-center text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        Has oblidat la contrasenya?
      </Link>
    </TargetaAcces>
  );
}
