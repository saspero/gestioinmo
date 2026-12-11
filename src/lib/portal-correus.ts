// Correus del portal del llogater. Cap funció no llença: un correu que no surt no ha de fer
// fallar l'operació. Sense servei de correu configurat no es crida `enviarCorreu`, perquè
// n'escriuria el text (amb l'enllaç d'accés) al registre del servidor.

import type { PoolClient } from 'pg';
import { DIES_VALIDESA_INVITACIO, MINUTS_VALIDESA_RECUPERACIO } from './auth/portal-constants';
import { obtenirAccesPortal } from './auth/portal';
import { obtenirPersona } from './db/persones';
import { correuConfigurat, enviarCorreu, urlApp, type Correu } from './email';
import { logger } from './logger';

async function enviar(correu: Correu): Promise<boolean> {
  if (!correuConfigurat()) return false;
  try {
    await enviarCorreu(correu);
    return true;
  } catch (error) {
    logger.error("No s'ha pogut enviar un correu del portal", {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

const enllacActivar = (token: string) => `${urlApp()}/portal/activar?token=${token}`;

export async function enviarInvitacioPortal(
  email: string,
  nom: string,
  agencia: string,
  token: string
): Promise<{ enviat: boolean; enllac: string }> {
  const enllac = enllacActivar(token);
  const enviat = await enviar({
    to: email,
    subject: `${agencia} et convida al portal de l'inquilí`,
    text: [
      `Hola, ${nom}:`,
      '',
      `${agencia} t'ha donat accés al portal, on pots consultar el teu contracte i els teus rebuts, i avisar d'incidències de l'habitatge o el local.`,
      '',
      'Per entrar-hi, obre aquest enllaç i tria una contrasenya:',
      '',
      enllac,
      '',
      `L'enllaç caduca d'aquí ${DIES_VALIDESA_INVITACIO} dies i només es pot fer servir un cop. No el reenviïs a ningú.`,
    ].join('\n'),
  });
  return { enviat, enllac };
}

export async function enviarRecuperacioPortal(email: string, agencia: string, token: string): Promise<boolean> {
  return enviar({
    to: email,
    subject: `Recupera la contrasenya del portal de ${agencia}`,
    text: [
      'Hola:',
      '',
      `Algú ha demanat canviar la teva contrasenya del portal de l'inquilí de ${agencia}. Per triar-ne una de nova, obre aquest enllaç:`,
      '',
      enllacActivar(token),
      '',
      `L'enllaç caduca d'aquí ${MINUTS_VALIDESA_RECUPERACIO} minuts i només es pot fer servir un cop.`,
      'Si no ho has demanat tu, ignora aquest correu: la teva contrasenya no canviarà.',
    ].join('\n'),
  });
}

export interface AvisIncidencia {
  email: string;
  nom: string;
  incidenciaId: string;
  titol: string;
}

/**
 * A qui cal avisar d'una novetat d'una incidència: l'inquilí que l'ha obert des del portal,
 * si encara hi té accés. `null` si no cal avisar ningú.
 */
export async function destinatariAvis(
  client: PoolClient,
  tenantId: string,
  incidencia: { id: string; titol: string; origenPortal: boolean; reportadorId: string | null }
): Promise<AvisIncidencia | null> {
  if (!incidencia.origenPortal || !incidencia.reportadorId || !correuConfigurat()) return null;
  const persona = await obtenirPersona(client, incidencia.reportadorId, 'inquili');
  if (!persona?.email) return null;
  const acces = await obtenirAccesPortal(tenantId, persona.id, persona.email);
  if (acces.estat !== 'actiu') return null;
  return { email: persona.email, nom: persona.nom, incidenciaId: incidencia.id, titol: incidencia.titol };
}

/** El correu no porta el text de la resposta: cal entrar al portal per llegir-la. */
export async function avisarIncidencia(avis: AvisIncidencia | null, novetat: 'resposta' | 'resolta'): Promise<void> {
  if (!avis) return;
  const frase = novetat === 'resposta' ? "L'agència ha respost la teva incidència" : "S'ha resolt la teva incidència";
  await enviar({
    to: avis.email,
    subject: `${frase}: ${avis.titol}`,
    text: [
      `Hola, ${avis.nom}:`,
      '',
      `${frase} «${avis.titol}». Pots veure'n el detall al portal:`,
      '',
      `${urlApp()}/portal/incidencies/${avis.incidenciaId}`,
    ].join('\n'),
  });
}
