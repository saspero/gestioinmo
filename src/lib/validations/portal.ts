import { z } from 'zod';
import { uuidSchema } from './common';
import { crearDocumentSchema } from './documents';

/** Límits per inquilí: eviten que un compte ompli la base de dades. */
export const MAX_INCIDENCIES_PER_DIA = 10;
export const MAX_DOCUMENTS_PER_INCIDENCIA = 5;

export const crearIncidenciaPortalSchema = z.object({
  contracteId: uuidSchema,
  titol: z.string().trim().min(1, 'Explica en poques paraules què passa.').max(150, 'El títol és massa llarg.'),
  descripcio: z.string().trim().max(4000, 'El text és massa llarg.').optional(),
});
export type CrearIncidenciaPortal = z.infer<typeof crearIncidenciaPortalSchema>;

export const crearComentariPortalSchema = z.object({
  text: z.string().trim().min(1, 'Escriu el comentari abans d’enviar-lo.').max(4000, 'El text és massa llarg.'),
});

/** Només fotos i PDF, i sempre sobre una incidència pròpia. */
export const TIPUS_DOCUMENT_PORTAL = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

export const crearDocumentPortalSchema = crearDocumentSchema
  .pick({ nom: true, mida: true })
  .extend({
    incidenciaId: uuidSchema,
    mime: z.string().refine((mime) => TIPUS_DOCUMENT_PORTAL.includes(mime), 'Només s’hi poden adjuntar fotos o PDF.'),
  });
export type CrearDocumentPortal = z.infer<typeof crearDocumentPortalSchema>;

/** Estat d'un rebut tal com l'entén l'inquilí, sense els termes interns (remesa, mora). */
export type EstatRebutPortal = 'pendent' | 'en_tramit' | 'pagat' | 'vencut';

export function estatRebutPortal(estat: string): EstatRebutPortal {
  switch (estat) {
    case 'cobrat':
    case 'regularitzat':
      return 'pagat';
    case 'remesa':
      return 'en_tramit';
    case 'vencut':
    case 'mora':
      return 'vencut';
    default:
      return 'pendent';
  }
}

export const ETIQUETA_REBUT_PORTAL: Record<EstatRebutPortal, string> = {
  pendent: 'Pendent',
  en_tramit: 'En tràmit',
  pagat: 'Pagat',
  vencut: 'Vençut',
};
