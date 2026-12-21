'use client';

import { DataTable } from '@/components/shared';
import type { ColumnDef } from '@/components/shared/data-table/types';
import type { Esdeveniment } from '@/lib/db/seguretat';

const ETIQUETES: Record<Esdeveniment['tipus'], string> = {
  entrada: 'Ha entrat',
  entrada_fallida: 'Contrasenya incorrecta',
  compte_bloquejat: 'Compte bloquejat per massa intents',
  contrasenya_canviada: 'Contrasenya canviada',
  contrasenya_recuperada: 'Contrasenya recuperada per correu',
  contrasenya_restablerta: 'Contrasenya restablerta',
  usuari_creat: 'Usuari creat',
  usuari_desactivat: 'Usuari desactivat',
  usuari_reactivat: 'Usuari reactivat',
};

const columns: ColumnDef<Esdeveniment>[] = [
  { id: 'quan', header: 'Data', cell: (row) => row.createdAt },
  {
    id: 'que',
    header: 'Què ha passat',
    cell: (row) => (
      <span className={row.tipus === 'compte_bloquejat' ? 'font-medium text-destructive' : undefined}>
        {ETIQUETES[row.tipus]}
        {row.autor && <span className="text-muted-foreground"> per {row.autor}</span>}
      </span>
    ),
  },
  { id: 'qui', header: 'Compte', cell: (row) => (row.portal ? `${row.qui} (inquilí)` : row.qui) },
  { id: 'ip', header: 'Adreça IP', cell: (row) => row.ip ?? '—' },
];

export function SeguretatSection({ esdeveniments }: { esdeveniments: Esdeveniment[] }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-2xl text-sm text-muted-foreground">
        Últims 100 moviments dels comptes de l&apos;agència i del portal. Si en veieu cap que no reconeixeu, restabliu la
        contrasenya d&apos;aquell usuari a la pestanya Usuaris. Es guarden 180 dies.
      </p>
      {esdeveniments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Encara no hi ha activitat registrada.</p>
      ) : (
        <DataTable columns={columns} data={esdeveniments} getRowId={(row) => row.id} />
      )}
    </div>
  );
}
