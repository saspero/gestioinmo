'use client';

import * as React from 'react';

import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { formatMida } from '@/features/documents/components/documents-section';
import { descarregarDocument } from '@/hooks/use-documents';
import type { DocumentPortal } from '@/lib/db/portal';
import { API_DOCUMENTS_PORTAL, missatgeError } from '../api';

export function DocumentsLlista({ documents }: { documents: DocumentPortal[] }) {
  const [descarregant, setDescarregant] = React.useState<string | undefined>(undefined);

  async function handleDescarregar(document: DocumentPortal) {
    setDescarregant(document.id);
    try {
      await descarregarDocument(document, API_DOCUMENTS_PORTAL);
    } catch (error) {
      toast({ title: "No s'ha pogut descarregar", description: missatgeError(error), variant: 'destructive' });
    } finally {
      setDescarregant(undefined);
    }
  }

  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {documents.map((document) => (
        <li key={document.id} className="flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="break-all text-sm font-medium text-foreground">{document.nom}</p>
            <p className="text-xs text-muted-foreground">{formatMida(document.mida)}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            loading={descarregant === document.id}
            onClick={() => handleDescarregar(document)}
            aria-label={`Descarrega ${document.nom}`}
          >
            Descarrega
          </Button>
        </li>
      ))}
    </ul>
  );
}
