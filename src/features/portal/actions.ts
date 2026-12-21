'use server';

import { isIP } from 'node:net';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { after } from 'next/server';

import { verifyPortalToken } from '@/lib/auth/jwt';
import {
  PORTAL_COOKIE_NAME,
  canviarContrasenyaPortal,
  loginPortal,
  sessioPortalVigent,
  sollicitarRecuperacioPortal,
  tancarSessioPortal,
  triarContrasenyaPortal,
  type SessioPortalNova,
} from '@/lib/auth/portal';
import type { LoginMeta } from '@/lib/auth/session';
import { logger } from '@/lib/logger';
import { enviarRecuperacioPortal } from '@/lib/portal-correus';
import {
  canviContrasenyaSchema,
  loginSchema,
  restablirContrasenyaSchema,
  sollicitarRecuperacioSchema,
} from '@/lib/validations/auth';
import { zodFieldErrors } from '@/lib/validations/common';
import type { CanviContrasenyaState, LoginState } from '@/features/auth/actions';
import type { RecuperacioState, RestablirState } from '@/features/auth/recuperacio-actions';

const BLOQUEJAT = "Accés bloquejat temporalment per massa intents. Torna-ho a provar d'aquí uns minuts.";

function registrarError(context: string, error: unknown): void {
  logger.error(context, { error: error instanceof Error ? error.message : String(error) });
}

async function metaPeticio(): Promise<LoginMeta> {
  const store = await headers();
  const ip = store.get('x-forwarded-for')?.split(',')[0]?.trim();
  return { ipAddress: ip && isIP(ip) ? ip : undefined, userAgent: store.get('user-agent') ?? undefined };
}

async function desarCookie({ token, expiresAt }: SessioPortalNova): Promise<void> {
  (await cookies()).set(PORTAL_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export async function loginPortalAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get('email') ?? '');
  const parsed = loginSchema.safeParse({ email, password: formData.get('password') });
  if (!parsed.success) {
    const errors = parsed.error.flatten().fieldErrors;
    return { email, fields: { email: errors.email?.[0], password: errors.password?.[0] } };
  }

  try {
    const resultat = await loginPortal(parsed.data.email, parsed.data.password, await metaPeticio());
    if (!resultat.ok) {
      return { email, error: resultat.reason === 'account_locked' ? BLOQUEJAT : 'Email o contrasenya incorrectes.' };
    }
    await desarCookie(resultat);
  } catch (error) {
    registrarError('Error inesperat al login del portal', error);
    return { email, error: "No s'ha pogut iniciar sessió. Torna-ho a provar." };
  }
  redirect('/portal');
}

export async function logoutPortalAction(): Promise<void> {
  const store = await cookies();
  const token = store.get(PORTAL_COOKIE_NAME)?.value;
  const payload = token ? await verifyPortalToken(token) : null;
  try {
    if (payload) await tancarSessioPortal(payload.jti);
  } catch (error) {
    // La cookie s'esborra igualment: ha de poder sortir encara que falli la BD.
    registrarError("No s'ha pogut tancar la sessió del portal", error);
  }
  store.delete(PORTAL_COOKIE_NAME);
  redirect('/portal/login');
}

export async function recuperarPortalAction(_prev: RecuperacioState, formData: FormData): Promise<RecuperacioState> {
  const email = String(formData.get('email') ?? '');
  const parsed = sollicitarRecuperacioSchema.safeParse({ email });
  if (!parsed.success) return { email, fields: zodFieldErrors(parsed.error) };

  const meta = await metaPeticio();
  // Després de respondre: ni la resposta ni el temps que tarda revelen si l'email existeix.
  after(async () => {
    try {
      for (const { token, agencia } of await sollicitarRecuperacioPortal(parsed.data.email, meta)) {
        await enviarRecuperacioPortal(parsed.data.email, agencia, token);
      }
    } catch (error) {
      registrarError('Error en recuperar la contrasenya del portal', error);
    }
  });
  return { enviat: true, email: parsed.data.email };
}

/** Accepta la invitació o la recuperació: desa la contrasenya i entra directament. */
export async function activarPortalAction(_prev: RestablirState, formData: FormData): Promise<RestablirState> {
  const parsed = restablirContrasenyaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fields = zodFieldErrors(parsed.error);
    return fields.token ? { error: fields.token } : { fields };
  }

  try {
    const sessio = await triarContrasenyaPortal(parsed.data.token, parsed.data.nova, await metaPeticio());
    if (!sessio) return { error: "L'enllaç ha caducat o ja s'ha fet servir. Demana'n un de nou a la teva agència." };
    await desarCookie(sessio);
  } catch (error) {
    registrarError("Error en activar l'accés al portal", error);
    return { error: "S'ha produït un error inesperat. Torna-ho a provar més tard." };
  }
  redirect('/portal');
}

export async function canviarContrasenyaPortalAction(
  _prev: CanviContrasenyaState,
  formData: FormData
): Promise<CanviContrasenyaState> {
  const parsed = canviContrasenyaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fields: zodFieldErrors(parsed.error) };

  try {
    const token = (await cookies()).get(PORTAL_COOKIE_NAME)?.value;
    const payload = token ? await verifyPortalToken(token) : null;
    const sessio = payload && (await sessioPortalVigent(payload));
    if (!sessio) return { error: 'La sessió ha caducat. Torna a entrar al portal.' };

    const resultat = await canviarContrasenyaPortal(sessio, parsed.data.actual, parsed.data.nova);
    if (resultat === 'compte_bloquejat') return { error: BLOQUEJAT };
    if (resultat !== 'ok') return { error: 'La contrasenya actual no és correcta.' };
  } catch (error) {
    registrarError('Error en canviar la contrasenya del portal', error);
    return { error: "No s'ha pogut canviar la contrasenya. Torna-ho a provar." };
  }
  return { ok: true };
}
