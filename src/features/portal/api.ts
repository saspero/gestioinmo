// Crides del navegador a `/api/portal/**`.

import { apiFetch, ApiFetchError } from '@/hooks/api-client';
import { enviarTrossos } from '@/hooks/use-documents';
import { MIDA_MAXIMA_DOCUMENT, tipusDocument } from '@/lib/validations/documents';
import { TIPUS_DOCUMENT_PORTAL } from '@/lib/validations/portal';

export const API_DOCUMENTS_PORTAL = '/api/portal/documents';

export function errorFitxerPortal(fitxer: File): string | undefined {
  if (fitxer.size === 0) return `«${fitxer.name}» és buit.`;
  if (fitxer.size > MIDA_MAXIMA_DOCUMENT) return `«${fitxer.name}» fa més de 10 MB.`;
  const mime = tipusDocument(fitxer.name, fitxer.type);
  if (!mime || !TIPUS_DOCUMENT_PORTAL.includes(mime)) return `«${fitxer.name}» no és una foto ni un PDF.`;
  return undefined;
}

/** D'un en un: el servidor només manté una pujada en curs per incidència. */
export async function adjuntarFitxers(incidenciaId: string, fitxers: File[]): Promise<void> {
  for (const fitxer of fitxers) {
    const { data } = await apiFetch<{ id: string; parts: number; midaPart: number }>(API_DOCUMENTS_PORTAL, {
      method: 'POST',
      body: JSON.stringify({
        incidenciaId,
        nom: fitxer.name,
        mime: tipusDocument(fitxer.name, fitxer.type),
        mida: fitxer.size,
      }),
    });
    await enviarTrossos(API_DOCUMENTS_PORTAL, data, fitxer);
  }
}

export const missatgeError = (error: unknown) =>
  error instanceof ApiFetchError ? error.message : "S'ha produït un error inesperat. Torna-ho a provar més tard.";
