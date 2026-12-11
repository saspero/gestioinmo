// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { signPortalToken, signToken } from '@/lib/auth/jwt';
import { middleware } from '@/middleware';

const USUARI = {
  sub: '11111111-1111-4111-8111-111111111111',
  tenant_id: '22222222-2222-4222-8222-222222222222',
  rol: 'gestor' as const,
  jti: '33333333-3333-4333-8333-333333333333',
};

async function peticio(ruta: string, canviContrasenya: boolean): Promise<NextRequest> {
  const token = await signToken({ ...USUARI, ...(canviContrasenya ? { canvi_contrasenya: true as const } : {}) }, 60);
  return new NextRequest(`https://app.test${ruta}`, { headers: { cookie: `gestinmo_session=${token}` } });
}

describe('middleware amb contrasenya temporal', () => {
  it('desvia qualsevol pàgina a "El meu compte"', async () => {
    const resposta = await middleware(await peticio('/propietats', true));
    expect(resposta.status).toBe(307);
    expect(resposta.headers.get('location')).toBe('https://app.test/compte');
  });

  it('deixa passar "El meu compte"', async () => {
    const resposta = await middleware(await peticio('/compte', true));
    expect(resposta.headers.get('location')).toBeNull();
    expect(resposta.status).toBe(200);
  });

  it("respon 403 a l'API", async () => {
    const resposta = await middleware(await peticio('/api/propietats', true));
    expect(resposta.status).toBe(403);
  });

  it('no afecta les sessions normals', async () => {
    const resposta = await middleware(await peticio('/propietats', false));
    expect(resposta.headers.get('location')).toBeNull();
  });
});

describe('middleware del portal del llogater', () => {
  const INQUILI = { sub: USUARI.sub, tenant_id: USUARI.tenant_id, jti: USUARI.jti };
  const anar = (ruta: string, cookie = '') =>
    middleware(new NextRequest(`https://app.test${ruta}`, { headers: cookie ? { cookie } : {} }));

  it('deixa entrar amb la sessió del portal', async () => {
    const cookie = `gestinmo_portal=${await signPortalToken(INQUILI, 60)}`;
    for (const ruta of ['/portal', '/portal/rebuts', '/api/portal/incidencies']) {
      expect((await anar(ruta, cookie)).status, ruta).toBe(200);
    }
  });

  it('les pantalles sense sessió són públiques', async () => {
    for (const ruta of ['/portal/login', '/portal/recuperar', '/portal/activar']) {
      expect((await anar(ruta)).status, ruta).toBe(200);
    }
  });

  it('sense sessió envia al login del portal, i l’API respon 401', async () => {
    expect((await anar('/portal/rebuts')).headers.get('location')).toBe('https://app.test/portal/login');
    expect((await anar('/api/portal/incidencies')).status).toBe(401);
  });

  it('la sessió de l’agència no obre el portal, ni la del portal l’agència', async () => {
    const agencia = await signToken(USUARI, 60);
    const portal = await signPortalToken(INQUILI, 60);
    for (const cookie of [`gestinmo_session=${agencia}`, `gestinmo_portal=${agencia}`]) {
      expect((await anar('/portal', cookie)).headers.get('location')).toBe('https://app.test/portal/login');
    }
    for (const cookie of [`gestinmo_session=${portal}`, `gestinmo_portal=${portal}`]) {
      expect((await anar('/propietats', cookie)).headers.get('location')).toContain('https://app.test/login');
      expect((await anar('/api/inquilins', cookie)).status).toBe(401);
    }
  });
});
