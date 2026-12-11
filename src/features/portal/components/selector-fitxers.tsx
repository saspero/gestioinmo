'use client';

import * as React from 'react';

import { Button } from '@/components/ui/button';
import { TIPUS_DOCUMENT_PORTAL } from '@/lib/validations/portal';

interface SelectorFitxersProps {
  etiqueta: string;
  loading?: boolean;
  onTriar: (fitxers: File[]) => void;
}

/** Botó que obre la càmera o els fitxers del mòbil. */
export function SelectorFitxers({ etiqueta, loading, onTriar }: SelectorFitxersProps) {
  const ref = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        multiple
        accept={TIPUS_DOCUMENT_PORTAL.join(',')}
        className="hidden"
        aria-label={etiqueta}
        onChange={(event) => {
          const fitxers = [...(event.target.files ?? [])];
          event.target.value = '';
          if (fitxers.length > 0) onTriar(fitxers);
        }}
      />
      <Button type="button" variant="outline" size="sm" loading={loading} onClick={() => ref.current?.click()}>
        {etiqueta}
      </Button>
    </>
  );
}
