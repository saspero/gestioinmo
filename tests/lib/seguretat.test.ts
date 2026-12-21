// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { signToken } from '@/lib/auth/jwt';
import { configConnexio } from '@/lib/db/pool';
import { enviarCorreu } from '@/lib/email';
import { emailOcult } from '@/lib/logger';
import { actualitzarDespesaSchema, crearDespesaSchema } from '@/lib/validations/despeses';
import { middleware } from '@/middleware';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Content-Security-Policy', () => {
  const politica = async (ruta: string) =>
    (await middleware(new NextRequest(`https://app.test${ruta}`))).headers.get('content-security-policy') ?? '';

  it('és a totes les respostes i només admet scripts amb el nonce', async () => {
    for (const ruta of ['/login', '/recuperar', '/portal/login', '/propietats', '/api/propietats']) {
      const csp = await politica(ruta);
      expect(csp, ruta).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]{20,}' 'strict-dynamic';/);
      expect(csp, ruta).toContain("frame-ancestors 'none'");
    }
    expect(await politica('/login')).not.toContain('unsafe-eval');
  });

  it('el nonce canvia a cada petició', async () => {
    expect(await politica('/login')).not.toBe(await politica('/login'));
  });
});

describe('peticions des d’una altra web (CSRF)', () => {
  const enviar = async (method: string, headers: Record<string, string>) => {
    const token = await signToken(
      {
        sub: '11111111-1111-4111-8111-111111111111',
        tenant_id: '22222222-2222-4222-8222-222222222222',
        rol: 'admin',
        jti: '33333333-3333-4333-8333-333333333333',
      },
      60
    );
    const cookie = `gestinmo_session=${token}`;
    return (
      await middleware(new NextRequest('https://app.test/api/propietats', { method, headers: { cookie, host: 'app.test', ...headers } }))
    ).status;
  };

  it('rebutja canvis d’un altre origen encara que portin una sessió vàlida', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(await enviar(method, { origin: 'https://atacant.test' }), method).toBe(403);
    }
    expect(await enviar('POST', { origin: 'null' })).toBe(403);
    expect(await enviar('POST', { 'sec-fetch-site': 'cross-site' })).toBe(403);
  });

  it('deixa passar els de la mateixa web', async () => {
    expect(await enviar('POST', { origin: 'https://app.test' })).toBe(200);
    expect(await enviar('POST', {})).toBe(200);
  });

  it('no deixa que el client es faci passar per un altre usuari amb capçaleres', async () => {
    const resposta = await middleware(
      new NextRequest('https://app.test/login', { headers: { 'x-tenant-id': 'fals', 'x-user-id': 'fals' } })
    );
    expect(resposta.headers.get('x-middleware-override-headers')).not.toMatch(/x-tenant-id|x-user-id/);
  });
});

describe('connexió amb la base de dades', () => {
  it('fora de local, comprova sempre el certificat i ignora el que digui la URL', () => {
    for (const extra of ['', '?sslmode=disable', '?sslmode=no-verify', '?ssl=false', '?uselibpqcompat=true&sslmode=require']) {
      const config = configConnexio(`postgresql://u:c%40u@db.exemple.supabase.co:5432/postgres${extra}`);
      expect(config.connectionString, extra).toBe('postgresql://u:c%40u@db.exemple.supabase.co:5432/postgres');
      expect(config.ssl, extra).toMatchObject({ rejectUnauthorized: true });
    }
  });

  it('conserva els altres paràmetres', () => {
    const { connectionString } = configConnexio('postgresql://u:c@h.cat/db?sslmode=require&application_name=x');
    expect(connectionString).toBe('postgresql://u:c@h.cat/db?application_name=x');
  });

  it('en local no demana certificat, i un host que ho sembla sí', () => {
    expect(configConnexio('postgresql://u:c@localhost:5432/db').ssl).toBeUndefined();
    expect(configConnexio('postgresql://u:c@127.0.0.1/db').ssl).toBeUndefined();
    expect(configConnexio('postgresql://u:c@localhost.atacant.test/db').ssl).toBeDefined();
  });
});

describe('enllaç de la factura', () => {
  const despesa = {
    propietatId: '11111111-1111-4111-8111-111111111111',
    concepte: 'Pintura',
    import: 10,
    dataDespesa: '2026-01-01',
  };

  it('només admet adreces web', () => {
    for (const facturaUrl of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'x\nhttps://a.cat']) {
      expect(crearDespesaSchema.safeParse({ ...despesa, facturaUrl }).success, facturaUrl).toBe(false);
      expect(actualitzarDespesaSchema.safeParse({ facturaUrl }).success, facturaUrl).toBe(false);
    }
    for (const facturaUrl of ['https://exemple.cat/f.pdf', '', undefined]) {
      expect(crearDespesaSchema.safeParse({ ...despesa, facturaUrl }).success).toBe(true);
    }
  });
});

describe('registre del servidor', () => {
  it('no hi escriu emails sencers', () => {
    expect(emailOcult('anna@exemple.cat')).toBe('a***@exemple.cat');
    expect(emailOcult('sense-arrova')).toBe('***');
  });

  it('en producció no hi escriu l’enllaç de recuperació', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RESEND_API_KEY', '');
    const avis = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await enviarCorreu({ to: 'anna@exemple.cat', subject: 'Recupera', text: 'https://app.test/restablir?token=SECRET' });
    const linia = String(avis.mock.calls[0][0]);
    expect(linia).not.toContain('SECRET');
    expect(linia).not.toContain('anna@');
  });

  it('avisa si JWT_SECRET és massa curt, sense escriure’l', async () => {
    vi.stubEnv('JWT_SECRET', 'curt-123');
    vi.resetModules();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { verifyToken } = await import('@/lib/auth/jwt');
    await verifyToken('x.y.z');
    expect(String(error.mock.calls[0][0])).toContain('JWT_SECRET massa curt');
    expect(String(error.mock.calls[0][0])).not.toContain('curt-123');
  });
});
