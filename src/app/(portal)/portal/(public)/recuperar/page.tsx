import type { Metadata } from 'next';

import { SollicitarRecuperacioForm } from '@/features/auth/components/recuperacio-forms';
import { recuperarPortalAction } from '@/features/portal/actions';
import { TargetaAcces } from '@/features/portal/components/targeta-acces';

export const metadata: Metadata = { title: "Recuperar la contrasenya · Portal de l'inquilí" };

export default function PortalRecuperarPage() {
  return (
    <TargetaAcces
      titol="Recuperar la contrasenya"
      descripcio="Escriu el teu email i t'enviarem un enllaç per triar-ne una de nova."
    >
      <SollicitarRecuperacioForm
        action={recuperarPortalAction}
        loginHref="/portal/login"
        ajuda="Si no el reps, mira la carpeta de correu brossa o demana a la teva agència que et torni a convidar."
      />
    </TargetaAcces>
  );
}
