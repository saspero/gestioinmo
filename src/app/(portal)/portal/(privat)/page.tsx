import type { Metadata } from 'next';
import Link from 'next/link';

import { EmptyState, PageHeader, StatusBadge } from '@/components/shared';
import { Card, CardContent } from '@/components/ui/card';
import { nomConcepte } from '@/features/contractes/types';
import { RebutsLlista } from '@/features/portal/components/rebuts-llista';
import { formatDia, formatEuros } from '@/features/portal/format';
import { withPortalContext } from '@/lib/auth/tenant-context';
import { contractesPortal, rebutsPortal, type ContractePortal } from '@/lib/db/portal';
import { getPortalSession } from '../../_lib/session';

export const metadata: Metadata = { title: "Inici · Portal de l'inquilí" };

const MAX_REBUTS_INICI = 5;

export default async function PortalIniciPage() {
  const { tenantId, personaId } = await getPortalSession();
  const { contractes, rebuts } = await withPortalContext(tenantId, async (client) => ({
    contractes: await contractesPortal(client, personaId),
    rebuts: await rebutsPortal(client, personaId),
  }));
  const pendents = rebuts.filter((rebut) => rebut.estat !== 'pagat');
  const mostrats = (pendents.length > 0 ? pendents : rebuts).slice(0, MAX_REBUTS_INICI);

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <PageHeader title={contractes.length > 1 ? 'Els meus contractes' : 'El meu contracte'} />
        {contractes.length === 0 ? (
          <EmptyState title="Encara no hi ha cap contracte." description="Quan se'n signi un, el veuràs aquí." />
        ) : (
          contractes.map((contracte) => <ContracteTargeta key={contracte.id} contracte={contracte} />)
        )}
      </section>

      {mostrats.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">
              {pendents.length > 0 ? 'Rebuts per pagar' : 'Últims rebuts'}
            </h2>
            <Link href="/portal/rebuts" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
              Tots els rebuts
            </Link>
          </div>
          <RebutsLlista rebuts={mostrats} ambAdreca={contractes.length > 1} />
        </section>
      )}
    </div>
  );
}

function ContracteTargeta({ contracte }: { contracte: ContractePortal }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">{contracte.adreca}</h2>
          <StatusBadge type="contracte" value={contracte.estat} />
        </div>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Dada etiqueta="Des del" valor={formatDia(contracte.dataInici)} />
          <Dada etiqueta="Fins al" valor={contracte.dataFi ? formatDia(contracte.dataFi) : 'Sense data'} />
          <Dada etiqueta="Renda mensual" valor={formatEuros(contracte.renda)} />
          <Dada etiqueta="Fiança" valor={formatEuros(contracte.fianca)} />
          {contracte.moblat && <Dada etiqueta="Moblat" valor="Sí" />}
        </dl>
        {contracte.conceptes.length > 0 && (
          <div>
            <p className="text-xs font-medium text-muted-foreground">A més de la renda</p>
            <ul className="mt-1 text-sm text-foreground">
              {contracte.conceptes.map((concepte, index) => (
                <li key={index}>
                  {nomConcepte(concepte.tipus, concepte.descripcio)}: {formatEuros(concepte.import)}{' '}
                  {concepte.periodicitat === 'anual' ? "l'any" : 'al mes'}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Dada({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm text-foreground">{valor}</dd>
    </div>
  );
}
