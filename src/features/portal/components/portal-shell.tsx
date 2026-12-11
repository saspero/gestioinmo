'use client';

import { useTransition } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/components/lib/utils';
import { Button } from '@/components/ui/button';
import { logoutPortalAction } from '../actions';

const NAVEGACIO = [
  { label: 'Inici', href: '/portal' },
  { label: 'Rebuts', href: '/portal/rebuts' },
  { label: 'Incidències', href: '/portal/incidencies' },
  { label: 'Documents', href: '/portal/documents' },
  { label: 'El meu compte', href: '/portal/compte' },
];

interface PortalShellProps {
  agencia: string;
  inquili: string;
  children: React.ReactNode;
}

/** Marc del portal, pensat primer per al mòbil. Sense cap enllaç cap a l'aplicació de l'agència. */
export function PortalShell({ agencia, inquili, children }: PortalShellProps) {
  const pathname = usePathname();
  const [sortint, startTransition] = useTransition();
  const actiu = (href: string) => (href === '/portal' ? pathname === href : pathname.startsWith(href));

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{agencia}</p>
            <p className="truncate text-xs text-muted-foreground">{inquili}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            loading={sortint}
            onClick={() => startTransition(() => logoutPortalAction())}
          >
            Surt
          </Button>
        </div>
        <nav aria-label="Menú principal" className="mx-auto max-w-3xl overflow-x-auto px-2">
          <ul className="flex gap-1">
            {NAVEGACIO.map(({ label, href }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={actiu(href) ? 'page' : undefined}
                  className={cn(
                    'block whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    actiu(href)
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  )}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6">{children}</main>
    </div>
  );
}
