import { formatValor } from '@/lib/validations/informes';

export const formatEuros = (valor: string) => formatValor(Number(valor), 'import');

/** Data sense hora (`2026-03-01`), tal com ve de la base de dades. */
export const formatDia = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

/** Moment concret, sempre en hora local encara que el servidor sigui en UTC. */
export const formatMoment = (moment: string | Date) =>
  new Date(moment).toLocaleString('ca-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' });
