import { CircleCheck, Clock, Info, TriangleAlert } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import type { RebutPortal } from '@/lib/db/portal';
import { ETIQUETA_REBUT_PORTAL, type EstatRebutPortal } from '@/lib/validations/portal';
import { formatDia, formatEuros } from '../format';

const ESTIL: Record<EstatRebutPortal, { className: string; icon: typeof Clock }> = {
  pendent: { className: 'border-amber-200 bg-amber-50 text-amber-700', icon: Clock },
  en_tramit: { className: 'border-sky-200 bg-sky-50 text-sky-700', icon: Info },
  pagat: { className: 'border-emerald-200 bg-emerald-50 text-emerald-700', icon: CircleCheck },
  vencut: { className: 'border-red-200 bg-red-50 text-red-700', icon: TriangleAlert },
};

function EstatRebut({ estat }: { estat: EstatRebutPortal }) {
  const { className, icon: Icon } = ESTIL[estat];
  return (
    <Badge variant="outline" className={className}>
      <Icon className="size-3" aria-hidden="true" />
      {ETIQUETA_REBUT_PORTAL[estat]}
    </Badge>
  );
}

/** `ambAdreca`: quan l'inquilí té més d'un contracte, cal saber de quin immoble és cada rebut. */
export function RebutsLlista({ rebuts, ambAdreca }: { rebuts: RebutPortal[]; ambAdreca: boolean }) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {rebuts.map((rebut) => (
        <li key={rebut.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0 flex-1 basis-48">
            <p className="text-sm font-medium text-foreground">{rebut.concepte}</p>
            {ambAdreca && <p className="text-xs text-muted-foreground">{rebut.adreca}</p>}
            <p className="text-xs text-muted-foreground">
              {rebut.estat === 'pagat' && rebut.dataCobrament
                ? `Pagat el ${formatDia(rebut.dataCobrament)}`
                : `Venciment: ${formatDia(rebut.dataVenciment)}`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <EstatRebut estat={rebut.estat} />
            <span className="text-sm font-semibold tabular-nums text-foreground">{formatEuros(rebut.import)}</span>
            <a
              href={`/api/portal/rebuts/${rebut.id}/pdf`}
              download
              aria-label={`Descarrega el PDF del rebut ${rebut.concepte}`}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              PDF
            </a>
          </div>
        </li>
      ))}
    </ul>
  );
}
