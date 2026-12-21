// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { dinsDelLimit, dinsDelLimitApi, LIMITS, MAX_PETICIONS_API_PER_MINUT } from '@/lib/auth/limit';
import { convidarPortal, loginPortal, sollicitarRecuperacioPortal, triarContrasenyaPortal } from '@/lib/auth/portal';
import { restablirAmbToken, sollicitarRecuperacio } from '@/lib/auth/recuperacio';
import { canviarContrasenya, login } from '@/lib/auth/session';
import { withTenantContext } from '@/lib/auth/tenant-context';
import { crearPersona } from '@/lib/db/persones';
import { getDomainPool } from '@/lib/db/pool';
import { llistarEsdeveniments, registrarUsuari } from '@/lib/db/seguretat';
import { provisionarTenant } from '@/lib/db/tenants';
import { crearBdTest } from '../helpers/test-db';
import { cridar } from '../helpers/api';

const adminUrl = process.env.TEST_DATABASE_URL;
const PASSWORD = 'contrasenya-de-prova';

describe.skipIf(!adminUrl)('límit d’intents i activitat de seguretat', () => {
  let eliminar: () => Promise<void>;
  const tenants: Record<string, string> = {};

  const idUsuari = async (email: string): Promise<string> =>
    (await getDomainPool().query('SELECT id FROM public.tenant_users WHERE email = $1', [email])).rows[0].id;
  const activitat = async (slug: string) => {
    const sub = await idUsuari(`${slug}@test.cat`);
    return withTenantContext({ tenant_id: tenants[slug], sub }, (client) => llistarEsdeveniments(client, tenants[slug]));
  };

  beforeAll(async () => {
    const bd = await crearBdTest(adminUrl!);
    eliminar = bd.eliminar;
    process.env.DATABASE_URL_DEV = bd.url;
    for (const slug of ['aa', 'bb']) {
      tenants[slug] = (
        await provisionarTenant({ nom: slug, slug, admin: { email: `${slug}@test.cat`, nom: 'Admin', password: PASSWORD } })
      ).tenantId;
    }
  }, 90_000);

  afterAll(async () => {
    await getDomainPool().end();
    await eliminar();
  });

  it('compta tots els intents encara que arribin alhora', async () => {
    const { max } = LIMITS.recuperacioIp;
    const resultats = await Promise.all(Array.from({ length: max + 15 }, () => dinsDelLimit('recuperacioIp', '10.0.0.1')));
    expect(resultats.filter(Boolean)).toHaveLength(max);
    expect(await dinsDelLimit('recuperacioIp', '10.0.0.2')).toBe(true);
    expect(await dinsDelLimit('recuperacioIp', undefined)).toBe(true);
  });

  it('torna a deixar passar quan s’acaba la finestra, i no desa la IP en clar', async () => {
    const { rows } = await getDomainPool().query('SELECT clau FROM public.limit_peticions');
    expect(JSON.stringify(rows)).not.toContain('10.0.0.1');
    await getDomainPool().query("UPDATE public.limit_peticions SET finestra_fins = now() - interval '1 second'");
    expect(await dinsDelLimit('recuperacioIp', '10.0.0.1')).toBe(true);
  });

  it('si falla la base de dades no deixa ningú fora', async () => {
    vi.spyOn(getDomainPool(), 'query').mockRejectedValue(new Error('caiguda') as never);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await dinsDelLimit('loginIp', '10.0.0.9')).toBe(true);
    await expect(registrarUsuari('entrada', '11111111-1111-4111-8111-111111111111')).resolves.toBeUndefined();
  });

  it('una IP no pot provar contrasenyes sense parar, ni a l’agència ni al portal', async () => {
    const meta = { ipAddress: '10.1.1.1' };
    await getDomainPool().query('DELETE FROM public.limit_peticions');
    for (let i = 0; i < LIMITS.loginIp.max; i += 1) await dinsDelLimit('loginIp', meta.ipAddress);
    expect(await login('aa@test.cat', PASSWORD, meta)).toMatchObject({ ok: false, reason: 'account_locked' });
    expect(await loginPortal('x@test.cat', PASSWORD, meta)).toEqual({ ok: false, reason: 'account_locked' });
    expect(await login('aa@test.cat', PASSWORD, { ipAddress: '10.1.1.2' })).toMatchObject({ ok: true });
  });

  it('un email que no existeix es bloqueja igual que un que sí', async () => {
    const respostes = async (fn: () => Promise<{ ok: boolean; reason?: string }>) => {
      const vistes: (string | undefined)[] = [];
      for (let i = 0; i < 7; i += 1) vistes.push((await fn()).reason);
      return vistes;
    };
    const real = await respostes(() => login('bb@test.cat', 'dolenta'));
    expect(real).toEqual([...Array(5).fill('invalid_credentials'), 'account_locked', 'account_locked']);
    expect(await respostes(() => login('ningu@test.cat', 'dolenta'))).toEqual(real);
    expect(await respostes(() => loginPortal('ningu@test.cat', 'dolenta') as never)).toEqual(real);
  });

  it('l’administrador veu l’activitat de la seva agència i cap altra', async () => {
    const id = await idUsuari('aa@test.cat');
    await login('aa@test.cat', 'dolenta', { ipAddress: '10.2.2.2' });
    await canviarContrasenya(id, PASSWORD, 'una-de-nova-1', '33333333-3333-4333-8333-333333333333');
    const enllac = await sollicitarRecuperacio('aa@test.cat');
    expect(await restablirAmbToken('A'.repeat(43), PASSWORD)).toBe(false);
    expect(await restablirAmbToken(enllac!.token, PASSWORD)).toBe(true);
    await registrarUsuari('usuari_creat', id, { autorId: id });

    const aa = await activitat('aa');
    expect(aa.map((e) => e.tipus).slice(0, 4)).toEqual([
      'usuari_creat',
      'contrasenya_recuperada',
      'contrasenya_canviada',
      'entrada_fallida',
    ]);
    expect(aa[0]).toMatchObject({ qui: 'Admin', autor: 'Admin', portal: false });
    expect(aa[3]).toMatchObject({ ip: '10.2.2.2', autor: null });
    expect((await activitat('bb')).map((e) => e.tipus)).toEqual(['compte_bloquejat', ...Array(4).fill('entrada_fallida')]);
  });

  it('hi surten els inquilins del portal amb el seu nom', async () => {
    const sub = await idUsuari('aa@test.cat');
    const persona = await withTenantContext({ tenant_id: tenants.aa, sub }, (client) =>
      crearPersona(client, 'inquili', { nom: 'Anna', cognoms: 'Puig', email: 'anna@test.cat' })
    );
    const token = await convidarPortal(tenants.aa, persona.id, 'anna@test.cat');
    expect(await triarContrasenyaPortal('B'.repeat(43), PASSWORD)).toBeNull();
    expect(await triarContrasenyaPortal(token, PASSWORD, { ipAddress: '10.3.3.3' })).not.toBeNull();
    await loginPortal('anna@test.cat', PASSWORD, { ipAddress: '10.3.3.3' });
    for (let i = 0; i < 5; i += 1) await loginPortal('anna@test.cat', 'dolenta');
    const [bloqueig, ...resta] = await activitat('aa');
    expect(bloqueig).toMatchObject({ tipus: 'compte_bloquejat', qui: 'Anna Puig', portal: true });
    expect(resta[4]).toMatchObject({ tipus: 'entrada', ip: '10.3.3.3' });
    for (let i = 0; i <= LIMITS.recuperacioIp.max; i += 1) await dinsDelLimit('recuperacioIp', '10.3.3.3');
    expect(await sollicitarRecuperacioPortal('anna@test.cat', { ipAddress: '10.3.3.3' })).toEqual([]);
    expect(await sollicitarRecuperacio('aa@test.cat', { ipAddress: '10.3.3.3' })).toBeNull();
  });

  it('la neteja nocturna esborra el que ja no cal', async () => {
    await getDomainPool().query("UPDATE public.esdeveniments_seguretat SET created_at = now() - interval '181 days'");
    await getDomainPool().query("UPDATE public.limit_peticions SET finestra_fins = now() - interval '1 second'");
    await getDomainPool().query('SELECT public.netejar_dades_seguretat()');
    const { rows } = await getDomainPool().query(
      'SELECT (SELECT count(*)::int FROM public.esdeveniments_seguretat) + (SELECT count(*)::int FROM public.limit_peticions) AS n'
    );
    expect(rows[0].n).toBe(0);
  });

  it('l’API respon 429 a un compte que fa peticions sense parar', async () => {
    const sessio = await login('aa@test.cat', PASSWORD);
    if (!sessio.ok) throw new Error('El login de preparació ha fallat.');
    expect((await cridar('GET', '/propietats', sessio.token)).status).toBe(200);
    for (let i = 0; i < MAX_PETICIONS_API_PER_MINUT; i += 1) dinsDelLimitApi(sessio.payload.sub);
    expect((await cridar('GET', '/propietats', sessio.token)).status).toBe(429);
    expect(dinsDelLimitApi(sessio.payload.sub, Date.now() + 61_000)).toBe(true);
  });
});
