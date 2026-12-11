'use client';

import * as React from 'react';

import { useAccesPortal, useConvidarPortal, useRevocarPortal, type AccesPortal } from '@/hooks/use-inquilins';
import { ApiFetchError } from '@/hooks/api-client';
import { ConfirmDialog, LoadingSkeleton } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { DIES_VALIDESA_INVITACIO } from '@/lib/auth/portal-constants';

const ESTAT: Record<AccesPortal['estat'], { etiqueta: string; text: string; className: string }> = {
  sense_acces: {
    etiqueta: 'Sense accés',
    text: "Convida l'inquilí perquè consulti el seu contracte i els seus rebuts, i obri incidències.",
    className: 'border-slate-200 bg-slate-100 text-slate-600',
  },
  convidat: {
    etiqueta: 'Convidat',
    text: 'Encara no ha triat la contrasenya.',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
  },
  actiu: { etiqueta: 'Actiu', text: '', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  revocat: {
    etiqueta: 'Revocat',
    text: 'Ja no pot entrar al portal.',
    className: 'border-red-200 bg-red-50 text-red-700',
  },
};

const formatData = (iso: string) => new Date(iso).toLocaleDateString('ca-ES');

interface AccesPortalSectionProps {
  inquiliId: string;
  email: string | null;
  canWrite: boolean;
}

/** Accés de l'inquilí al portal: estat, invitació i revocació (docs/requirements.md §3.9). */
export function AccesPortalSection({ inquiliId, email, canWrite }: AccesPortalSectionProps) {
  const { data: acces, isLoading } = useAccesPortal(inquiliId);
  const convidar = useConvidarPortal(inquiliId);
  const revocar = useRevocarPortal(inquiliId);
  const [enllac, setEnllac] = React.useState<string | undefined>(undefined);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  if (isLoading || !acces) return <LoadingSkeleton variant="detail" sections={1} />;

  const missatge = (error: unknown) =>
    error instanceof ApiFetchError ? error.message : "S'ha produït un error inesperat. Torna-ho a provar més tard.";

  async function handleConvidar() {
    setEnllac(undefined);
    try {
      const resultat = await convidar.mutateAsync();
      if (resultat.enllac) setEnllac(resultat.enllac);
      else toast({ title: 'Invitació enviada', description: `S'ha enviat a ${email}.` });
    } catch (error) {
      toast({ variant: 'destructive', title: "No s'ha pogut convidar", description: missatge(error) });
    }
  }

  async function handleRevocar() {
    try {
      await revocar.mutateAsync();
      setEnllac(undefined);
      toast({ title: 'Accés revocat' });
    } catch (error) {
      toast({ variant: 'destructive', title: "No s'ha pogut revocar", description: missatge(error) });
    } finally {
      setConfirmOpen(false);
    }
  }

  async function handleCopiar() {
    try {
      await navigator.clipboard.writeText(enllac ?? '');
      toast({ title: 'Enllaç copiat' });
    } catch {
      toast({ variant: 'destructive', title: "No s'ha pogut copiar", description: "Selecciona l'enllaç i copia'l a mà." });
    }
  }

  const { etiqueta, text, className } = ESTAT[acces.estat];
  const teAcces = acces.estat === 'convidat' || acces.estat === 'actiu';

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-foreground">Accés al portal</h2>
        <Badge variant="outline" className={className}>
          {etiqueta}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {acces.estat === 'actiu' && acces.ultimLogin ? `Última entrada: ${formatData(acces.ultimLogin)}.` : text}
        {acces.estat === 'convidat' && acces.convidatEl && ` Convidat el ${formatData(acces.convidatEl)}.`}
      </p>
      {teAcces && acces.emailCanviat && (
        <p role="status" className="text-sm text-amber-700">
          L&apos;email de la fitxa ha canviat des que el vas convidar. Continua entrant amb l&apos;antic fins que el
          tornis a convidar.
        </p>
      )}
      {canWrite && !email && (
        <p className="text-sm text-muted-foreground">Cal un email a la fitxa per poder convidar-lo.</p>
      )}

      {enllac && (
        <div className="flex max-w-2xl flex-col gap-2 rounded-lg border border-border bg-muted p-4">
          <p role="status" className="text-sm text-foreground">
            No s&apos;ha pogut enviar el correu. Copia aquest enllaç i fes-lo arribar només a l&apos;inquilí: qui el
            tingui podrà triar la contrasenya. Caduca d&apos;aquí {DIES_VALIDESA_INVITACIO} dies.
          </p>
          <div className="flex gap-2">
            <Input readOnly value={enllac} aria-label="Enllaç d'invitació" onFocus={(event) => event.target.select()} />
            <Button type="button" variant="outline" onClick={handleCopiar}>
              Copiar
            </Button>
          </div>
        </div>
      )}

      {canWrite && (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={!email} loading={convidar.isPending} onClick={handleConvidar}>
            {acces.estat === 'sense_acces' ? 'Convidar al portal' : 'Tornar a convidar'}
          </Button>
          {teAcces && (
            <Button variant="outline" size="sm" onClick={() => setConfirmOpen(true)}>
              Revocar l&apos;accés
            </Button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Revocar l'accés al portal"
        description="L'inquilí sortirà del portal i no hi podrà tornar a entrar fins que el tornis a convidar."
        destructive
        loading={revocar.isPending}
        onConfirm={handleRevocar}
      />
    </section>
  );
}
