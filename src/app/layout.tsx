import type { Metadata } from 'next';
import { connection } from 'next/server';

import { Providers } from './providers';
import './globals.css';

// Arrel compartida per `(auth)`, `(dashboard)` i `(portal)` (docs/architecture.md §3:
// "lang=\"ca\" fixat a app/layout.tsx arrel").
export const metadata: Metadata = {
  title: 'Gestinmo',
  description: 'Portal de gestió immobiliària multitenant.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Cap pàgina es genera per endavant: els scripts han de portar el nonce de cada petició
  // (Content-Security-Policy, `src/middleware.ts`).
  await connection();

  return (
    <html lang="ca">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
