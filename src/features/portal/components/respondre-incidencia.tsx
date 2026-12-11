'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/use-toast';
import { apiFetch } from '@/hooks/api-client';
import { adjuntarFitxers, errorFitxerPortal, missatgeError } from '../api';
import { SelectorFitxers } from './selector-fitxers';

/** Comentaris i fitxers nous en una incidència que encara no està resolta. */
export function RespondreIncidencia({ incidenciaId }: { incidenciaId: string }) {
  const router = useRouter();
  const [text, setText] = React.useState('');
  const [enviant, setEnviant] = React.useState(false);
  const [adjuntant, setAdjuntant] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) {
      setError('Escriu el comentari abans d’enviar-lo.');
      return;
    }
    setError(undefined);
    setEnviant(true);
    try {
      await apiFetch(`/api/portal/incidencies/${incidenciaId}/comentaris`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      setText('');
      router.refresh();
    } catch (err) {
      setError(missatgeError(err));
    } finally {
      setEnviant(false);
    }
  }

  async function handleAdjuntar(fitxers: File[]) {
    const dolent = fitxers.map(errorFitxerPortal).find(Boolean);
    if (dolent) {
      setError(dolent);
      return;
    }
    setError(undefined);
    setAdjuntant(true);
    try {
      await adjuntarFitxers(incidenciaId, fitxers);
      toast({ title: fitxers.length === 1 ? 'Fitxer adjuntat' : 'Fitxers adjuntats' });
    } catch (err) {
      setError(missatgeError(err));
    } finally {
      setAdjuntant(false);
      router.refresh();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
      <Textarea
        rows={3}
        maxLength={4000}
        placeholder="Escriu a l'agència…"
        aria-label="Nou comentari"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={enviant}>
          Envia
        </Button>
        <SelectorFitxers etiqueta="Adjunta fotos o un PDF" loading={adjuntant} onTriar={handleAdjuntar} />
      </div>
    </form>
  );
}
