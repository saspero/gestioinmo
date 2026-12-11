/** Targeta centrada de les pantalles sense sessió del portal (login, recuperar, activar). */
export function TargetaAcces({
  titol,
  descripcio,
  children,
}: {
  titol: string;
  descripcio?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-6">
        <h1 className="mb-1 text-xl font-semibold text-foreground">{titol}</h1>
        {descripcio && <p className="mb-6 text-sm text-muted-foreground">{descripcio}</p>}
        {children}
      </div>
    </main>
  );
}
