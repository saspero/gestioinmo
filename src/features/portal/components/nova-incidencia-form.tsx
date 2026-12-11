'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/use-toast';
import { apiFetch, ApiFetchError } from '@/hooks/api-client';
import { MAX_DOCUMENTS_PER_INCIDENCIA } from '@/lib/validations/portal';
import { adjuntarFitxers, errorFitxerPortal, missatgeError } from '../api';
import { SelectorFitxers } from './selector-fitxers';

/** `contractes`: els actius. Si només n'hi ha un, no cal triar l'immoble. */
export function NovaIncidenciaForm({ contractes }: { contractes: { id: string; adreca: string }[] }) {
  const router = useRouter();
  const [contracteId, setContracteId] = React.useState(contractes[0].id);
  const [titol, setTitol] = React.useState('');
  const [descripcio, setDescripcio] = React.useState('');
  const [fitxers, setFitxers] = React.useState<File[]>([]);
  const [enviant, setEnviant] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [fields, setFields] = React.useState<Record<string, string>>({});

  function afegir(nous: File[]) {
    const dolent = nous.map(errorFitxerPortal).find(Boolean);
    const tots = [...fitxers, ...nous];
    if (dolent) return setError(dolent);
    if (tots.length > MAX_DOCUMENTS_PER_INCIDENCIA) {
      return setError(`Només s'hi poden adjuntar ${MAX_DOCUMENTS_PER_INCIDENCIA} fitxers.`);
    }
    setError(undefined);
    setFitxers(tots);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEnviant(true);
    setError(undefined);
    setFields({});

    let id: string;
    try {
      const { data } = await apiFetch<{ id: string }>('/api/portal/incidencies', {
        method: 'POST',
        body: JSON.stringify({ contracteId, titol, descripcio }),
      });
      id = data.id;
    } catch (err) {
      if (err instanceof ApiFetchError && err.fields) setFields(err.fields);
      else setError(missatgeError(err));
      setEnviant(false);
      return;
    }

    // La incidència ja existeix: si falla un fitxer, es pot tornar a adjuntar des del detall.
    try {
      await adjuntarFitxers(id, fitxers);
      toast({ title: 'Incidència enviada', description: "L'agència ja la pot veure." });
    } catch (err) {
      toast({
        title: "La incidència s'ha enviat, però falten fitxers",
        description: `${missatgeError(err)} Els pots tornar a adjuntar aquí mateix.`,
        variant: 'destructive',
      });
    }
    router.replace(`/portal/incidencies/${id}`);
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      {contractes.length > 1 && (
        <FormField label="On és el problema?" required error={fields.contracteId}>
          <Select value={contracteId} onChange={(event) => setContracteId(event.target.value)}>
            {contractes.map((contracte) => (
              <option key={contracte.id} value={contracte.id}>
                {contracte.adreca}
              </option>
            ))}
          </Select>
        </FormField>
      )}
      <FormField label="Què passa?" required error={fields.titol} description="Per exemple: «Perd aigua l'aixeta de la cuina».">
        <Input value={titol} maxLength={150} onChange={(event) => setTitol(event.target.value)} />
      </FormField>
      <FormField label="Explica-ho amb més detall" error={fields.descripcio}>
        <Textarea
          rows={5}
          maxLength={4000}
          value={descripcio}
          onChange={(event) => setDescripcio(event.target.value)}
        />
      </FormField>
      <div className="flex flex-col items-start gap-2">
        <SelectorFitxers etiqueta="Afegeix fotos o un PDF" onTriar={afegir} />
        <p className="text-xs text-muted-foreground">
          Fins a {MAX_DOCUMENTS_PER_INCIDENCIA} fitxers de 10 MB cadascun.
        </p>
        {fitxers.length > 0 && (
          <ul className="w-full divide-y divide-border rounded-lg border border-border text-sm">
            {fitxers.map((fitxer, index) => (
              <li key={`${index}-${fitxer.name}`} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="break-all">{fitxer.name}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Treu ${fitxer.name}`}
                  onClick={() => setFitxers(fitxers.filter((_, i) => i !== index))}
                >
                  Treu
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" loading={enviant} className="self-start">
        {enviant ? 'Enviant…' : 'Envia la incidència'}
      </Button>
    </form>
  );
}
