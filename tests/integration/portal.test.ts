// @vitest-environment node
//
// Portal del llogater contra PostgreSQL real: invitació, contrasenya, sessió i, sobretot, que
// un inquilí no pugui veure ni tocar res que no sigui seu.

import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signPortalToken, verifyPortalToken, verifyToken } from '@/lib/auth/jwt';
import {
  canviarContrasenyaPortal,
  enllacPortalVigent,
  loginPortal,
  PORTAL_COOKIE_NAME,
  sessioPortalVigent,
  sollicitarRecuperacioPortal,
  tancarSessioPortal,
  triarContrasenyaPortal,
} from '@/lib/auth/portal';
import { createSession } from '@/lib/auth/session';
import { withPortalContext } from '@/lib/auth/tenant-context';
import { getDomainPool } from '@/lib/db/pool';
import {
  comentarisPortal,
  contractesPortal,
  documentsPortal,
  incidenciaPortal,
  incidenciesPortal,
  obtenirInquiliPortal,
  rebutPortal,
  rebutsPortal,
} from '@/lib/db/portal';
import { provisionarTenant } from '@/lib/db/tenants';
import { MAX_DOCUMENTS_PER_INCIDENCIA, MAX_INCIDENCIES_PER_DIA } from '@/lib/validations/portal';
import { cridar, endpointsExistents, type Metode } from '../helpers/api';
import { crearBdTest } from '../helpers/test-db';

const adminUrl = process.env.TEST_DATABASE_URL;
const CONTRASENYA = 'contrasenya-inquili';

interface Inquili {
  id: string;
  email: string;
  contracte: string;
  propietat: string;
  unitat: string;
  token: string;
}

/** Tots els endpoints del portal, amb una petició vàlida. */
const ENDPOINTS_PORTAL: [Metode, string, (ids: Record<string, string>) => string, ((ids: Record<string, string>) => unknown)?][] = [
  ['POST', '/portal/incidencies', () => '/portal/incidencies', (x) => ({ contracteId: x.contracte, titol: 'Nova' })],
  ['POST', '/portal/incidencies/[id]/comentaris', (x) => `/portal/incidencies/${x.incidencia}/comentaris`, () => ({ text: 'x' })],
  ['POST', '/portal/documents', () => '/portal/documents', (x) => ({ incidenciaId: x.incidencia, nom: 'a.png', mime: 'image/png', mida: 4 })],
  ['PUT', '/portal/documents/[id]/parts/[idx]', (x) => `/portal/documents/${x.pujada}/parts/0`, () => Buffer.from('foto')],
  ['POST', '/portal/documents/[id]/completar', (x) => `/portal/documents/${x.pujada}/completar`],
  ['GET', '/portal/documents/[id]/parts/[idx]', (x) => `/portal/documents/${x.document}/parts/0`],
  ['GET', '/portal/rebuts/[id]/pdf', (x) => `/portal/rebuts/${x.rebut}/pdf`],
];

describe.skipIf(!adminUrl)('portal del llogater', () => {
  let eliminar: () => Promise<void>;
  const tenants = {} as Record<'a' | 'b', string>;
  const admins = {} as Record<'a' | 'b', string>;
  let comptable: string;
  let anna: Inquili;
  let biel: Inquili;

  const portal = (metode: Metode, url: string, token: string | null, cos?: unknown) =>
    cridar(metode, url, token, cos, PORTAL_COOKIE_NAME);
  const llegir = <T>(tenant: 'a' | 'b', fn: Parameters<typeof withPortalContext<T>>[1]) =>
    withPortalContext(tenants[tenant], fn);

  async function crear(url: string, token: string, cos: unknown, esperat = 201) {
    const resposta = await cridar('POST', url, token, cos);
    expect(resposta.status, `POST ${url}: ${resposta.text}`).toBe(esperat);
    return resposta.json.data;
  }

  /** Convida des de l'agència i torna el token de l'enllaç (sense correu configurat es retorna). */
  async function convidar(admin: string, inquili: string): Promise<string> {
    const { correuEnviat, enllac } = await crear(`/inquilins/${inquili}/portal`, admin, undefined);
    expect(correuEnviat).toBe(false);
    return new URL(enllac).searchParams.get('token')!;
  }

  async function entrar(email: string, contrasenya = CONTRASENYA): Promise<string> {
    const resultat = await loginPortal(email, contrasenya);
    if (!resultat.ok) throw new Error(resultat.reason);
    return resultat.token;
  }

  let comptador = 0;
  async function nouInquili(tenant: 'a' | 'b', email: string, estat: 'actiu' | 'esborrany' = 'actiu'): Promise<Inquili> {
    const admin = admins[tenant];
    const marca = `${tenant}${++comptador}`;
    const id = (await crear('/inquilins', admin, { nom: `Inquilí ${marca}`, email, notes: 'NOTA-INTERNA' })).id;
    const propietat = (
      await crear('/propietats', admin, { referencia: marca, tipus: 'edifici', adreca: `Carrer ${marca}` })
    ).id;
    const unitat = (await crear(`/propietats/${propietat}/unitats`, admin, { referencia: '1r 1a' })).id;
    const contracte = (
      await crear('/contractes', admin, { unitatId: unitat, dataInici: '2026-01-01', renda: 700, inquilinsIds: [id] })
    ).id;
    if (estat === 'actiu') {
      expect((await cridar('PATCH', `/contractes/${contracte}`, admin, { estat: 'actiu' })).status).toBe(200);
    }
    const sessio = await triarContrasenyaPortal(await convidar(admin, id), CONTRASENYA);
    return { id, email, contracte, propietat, unitat, token: sessio!.token };
  }

  const nouRebut = async (tenant: 'a' | 'b', contracteId: string, concepte = 'Lloguer') =>
    (await crear('/pagaments', admins[tenant], { contracteId, concepte, import: 700, dataVenciment: '2099-02-01' })).id;

  const novaIncidencia = async (inquili: Inquili, titol = 'Aixeta') => {
    const resposta = await portal('POST', '/portal/incidencies', inquili.token, { contracteId: inquili.contracte, titol });
    expect(resposta.status, resposta.text).toBe(201);
    return resposta.json.data.id as string;
  };

  async function pujarDocument(tenant: 'a' | 'b', entitat: string, entitatId: string, nom: string): Promise<string> {
    const token = admins[tenant];
    const { id } = await crear('/documents', token, { entitat, entitatId, nom, mime: 'application/pdf', mida: 4 });
    expect((await cridar('PUT', `/documents/${id}/parts/0`, token, Buffer.from('hola'))).status).toBe(200);
    await crear(`/documents/${id}/completar`, token, undefined, 200);
    return id;
  }
  const compartir = (tenant: 'a' | 'b', id: string, visibleLlogater = true) =>
    cridar('PATCH', `/documents/${id}`, admins[tenant], { visibleLlogater });

  async function pujarFoto(inquili: Inquili, incidenciaId: string, nom = 'foto.png'): Promise<string> {
    const inici = await portal('POST', '/portal/documents', inquili.token, {
      incidenciaId, nom, mime: 'image/png', mida: 4,
    });
    expect(inici.status, inici.text).toBe(201);
    const { id } = inici.json.data;
    expect((await portal('PUT', `/portal/documents/${id}/parts/0`, inquili.token, Buffer.from('foto'))).status).toBe(200);
    expect((await portal('POST', `/portal/documents/${id}/completar`, inquili.token)).status).toBe(200);
    return id;
  }

  beforeAll(async () => {
    const bd = await crearBdTest(adminUrl!);
    eliminar = bd.eliminar;
    process.env.DATABASE_URL_DEV = bd.url;
    delete process.env.RESEND_API_KEY;

    for (const slug of ['a', 'b'] as const) {
      const { tenantId } = await provisionarTenant({
        nom: `Agència ${slug}`,
        slug,
        admin: { email: `admin@${slug}.cat`, nom: 'Admin', password: 'contrasenya-de-prova' },
      });
      tenants[slug] = tenantId;
      const { rows } = await getDomainPool().query('SELECT id FROM public.tenant_users WHERE tenant_id = $1', [tenantId]);
      admins[slug] = (await createSession({ id: rows[0].id, tenantId, rol: 'admin' }, {}, 60)).token;
    }
    const { rows } = await getDomainPool().query(
      `INSERT INTO public.tenant_users (tenant_id, email, password_hash, nom, rol)
       VALUES ($1, 'compta@a.cat', 'x', 'Compta', 'comptable') RETURNING id`,
      [tenants.a]
    );
    comptable = (await createSession({ id: rows[0].id, tenantId: tenants.a, rol: 'comptable' }, {}, 60)).token;
    anna = await nouInquili('a', 'anna@exemple.cat');
    biel = await nouInquili('a', 'biel@exemple.cat');
  }, 90_000);

  afterAll(async () => {
    await getDomainPool().end();
    await eliminar();
  });

  it('la taula de proves cobreix tots els endpoints del portal', async () => {
    const existents = (await endpointsExistents()).filter((x) => x.includes(' /portal/'));
    expect(ENDPOINTS_PORTAL.map(([metode, ruta]) => `${metode} ${ruta}`).sort()).toEqual(existents);
  });

  describe('accés', () => {
    it("segueix tot el camí: sense accés, convidat, actiu i revocat", async () => {
      const id = (await crear('/inquilins', admins.a, { nom: 'Carla', email: 'Carla@Exemple.cat' })).id;
      const estat = async () => (await cridar('GET', `/inquilins/${id}/portal`, admins.a)).json.data;
      expect((await estat()).estat).toBe('sense_acces');

      const enllac = await convidar(admins.a, id);
      expect(await estat()).toMatchObject({ estat: 'convidat', emailCanviat: false, ultimLogin: null });
      expect(await loginPortal('carla@exemple.cat', CONTRASENYA)).toEqual({ ok: false, reason: 'invalid_credentials' });
      expect(await enllacPortalVigent(enllac)).toEqual({ agencia: 'Agència a' });

      const sessio = (await triarContrasenyaPortal(enllac, CONTRASENYA))!;
      expect((await estat()).estat).toBe('actiu');
      expect(await enllacPortalVigent(enllac)).toBeNull();
      expect(await triarContrasenyaPortal(enllac, 'una-altra-contrasenya')).toBeNull();
      await entrar('CARLA@exemple.cat');

      expect((await cridar('DELETE', `/inquilins/${id}/portal`, admins.a)).status).toBe(200);
      expect((await estat()).estat).toBe('revocat');
      expect(await sessioPortalVigent((await verifyPortalToken(sessio.token))!)).toBeNull();
      expect((await loginPortal('carla@exemple.cat', CONTRASENYA)).ok).toBe(false);

      // Tornar-lo a convidar no li torna la contrasenya antiga.
      await convidar(admins.a, id);
      expect((await estat()).estat).toBe('convidat');
      expect((await loginPortal('carla@exemple.cat', CONTRASENYA)).ok).toBe(false);
    });

    it("una invitació nova invalida l'anterior, i una de caducada no val", async () => {
      const id = (await crear('/inquilins', admins.a, { nom: 'D', email: 'dani@exemple.cat' })).id;
      const primer = await convidar(admins.a, id);
      const segon = await convidar(admins.a, id);
      expect(await enllacPortalVigent(primer)).toBeNull();
      await getDomainPool().query("UPDATE public.portal_enllacos SET expires_at = now() - interval '1 second' WHERE used_at IS NULL");
      expect(await triarContrasenyaPortal(segon, CONTRASENYA)).toBeNull();
    });

    it("avisa si l'email de la fitxa canvia, i en tornar a convidar passa al nou", async () => {
      const inquili = await nouInquili('a', 'vell@exemple.cat');
      await cridar('PATCH', `/inquilins/${inquili.id}`, admins.a, { email: 'nou@exemple.cat' });
      expect((await cridar('GET', `/inquilins/${inquili.id}/portal`, admins.a)).json.data.emailCanviat).toBe(true);
      await entrar('vell@exemple.cat');

      const enllac = await convidar(admins.a, inquili.id);
      expect((await portal('GET', `/portal/rebuts/${randomUUID()}/pdf`, inquili.token)).status).toBe(401);
      expect((await loginPortal('vell@exemple.cat', CONTRASENYA)).ok).toBe(false);
      await triarContrasenyaPortal(enllac, CONTRASENYA);
      await entrar('nou@exemple.cat');
    });

    it('no convida qui no té email ni dos inquilins amb el mateix', async () => {
      const sense = (await crear('/inquilins', admins.a, { nom: 'Sense' })).id;
      expect((await cridar('POST', `/inquilins/${sense}/portal`, admins.a)).status).toBe(409);
      const repetit = (await crear('/inquilins', admins.a, { nom: 'Rep', email: anna.email })).id;
      const resposta = await cridar('POST', `/inquilins/${repetit}/portal`, admins.a);
      expect(resposta.status).toBe(409);
      expect(resposta.json.error.message).toContain('email propi');
      expect((await cridar('DELETE', `/inquilins/${repetit}/portal`, admins.a)).status).toBe(404);
    });

    it('bloqueja després de 5 contrasenyes incorrectes', async () => {
      const inquili = await nouInquili('a', 'bloqueig@exemple.cat');
      for (let i = 0; i < 5; i++) {
        expect(await loginPortal(inquili.email, 'dolenta')).toEqual({ ok: false, reason: 'invalid_credentials' });
      }
      expect(await loginPortal(inquili.email, CONTRASENYA)).toEqual({ ok: false, reason: 'account_locked' });
    });

    it("el mateix email a dues agències entra a la de la contrasenya que escriu", async () => {
      const aA = await nouInquili('a', 'doble@exemple.cat');
      const aB = await nouInquili('b', 'doble@exemple.cat');
      await triarContrasenyaPortal(await convidar(admins.b, aB.id), 'contrasenya-de-la-b');
      expect((await verifyPortalToken(await entrar('doble@exemple.cat')))?.tenant_id).toBe(tenants.a);
      expect((await verifyPortalToken(await entrar('doble@exemple.cat', 'contrasenya-de-la-b')))?.tenant_id).toBe(tenants.b);

      const enllacos = await sollicitarRecuperacioPortal('doble@exemple.cat');
      expect(enllacos.map((x) => x.agencia).sort()).toEqual(['Agència a', 'Agència b']);
      expect(aA.id).not.toBe(aB.id);
    });

    it('recupera la contrasenya, tanca les altres sessions i limita les peticions', async () => {
      const inquili = await nouInquili('a', 'recupera@exemple.cat');
      expect(await sollicitarRecuperacioPortal('ningu@exemple.cat')).toEqual([]);
      const [{ token }] = await sollicitarRecuperacioPortal(inquili.email);
      expect(await triarContrasenyaPortal(token, 'una-de-nova-123')).not.toBeNull();
      expect(await sessioPortalVigent((await verifyPortalToken(inquili.token))!)).toBeNull();
      await entrar(inquili.email, 'una-de-nova-123');

      await sollicitarRecuperacioPortal(inquili.email);
      await sollicitarRecuperacioPortal(inquili.email);
      expect(await sollicitarRecuperacioPortal(inquili.email)).toEqual([]);
    });

    it('canvia la contrasenya i tanca la resta de sessions, no la pròpia', async () => {
      const inquili = await nouInquili('a', 'canvia@exemple.cat');
      const altra = await entrar(inquili.email);
      const sessio = (await sessioPortalVigent((await verifyPortalToken(inquili.token))!))!;
      expect(await canviarContrasenyaPortal(sessio, 'no-es-aquesta', 'nova-contrasenya')).toBe('contrasenya_incorrecta');
      expect(await canviarContrasenyaPortal(sessio, CONTRASENYA, 'nova-contrasenya')).toBe('ok');
      expect(await sessioPortalVigent((await verifyPortalToken(altra))!)).toBeNull();
      expect(await sessioPortalVigent((await verifyPortalToken(inquili.token))!)).not.toBeNull();

      await tancarSessioPortal(sessio.jti);
      expect(await sessioPortalVigent((await verifyPortalToken(inquili.token))!)).toBeNull();
    });

    it("un inquilí donat de baixa ja no hi pot fer res", async () => {
      const inquili = await nouInquili('a', 'baixa@exemple.cat', 'esborrany');
      await getDomainPool().query(`UPDATE "tenant_${tenants.a}".persones SET deleted_at = now() WHERE id = $1`, [inquili.id]);
      expect((await portal('GET', `/portal/rebuts/${randomUUID()}/pdf`, inquili.token)).status).toBe(401);
    });

    it('el comptable veu si té accés, però no el pot donar ni treure', async () => {
      expect((await cridar('GET', `/inquilins/${anna.id}/portal`, comptable)).json.data.estat).toBe('actiu');
      expect((await cridar('POST', `/inquilins/${anna.id}/portal`, comptable)).status).toBe(403);
      expect((await cridar('DELETE', `/inquilins/${anna.id}/portal`, comptable)).status).toBe(403);
    });
  });

  describe('separació de l’aplicació de l’agència', () => {
    it.each(ENDPOINTS_PORTAL)('%s %s no accepta cap sessió que no sigui del portal', async (metode, _, url, cos) => {
      const ids = new Proxy({} as Record<string, string>, { get: () => randomUUID() });
      expect((await portal(metode, url(ids), null, cos?.(ids))).status).toBe(401);
      // El token d'un administrador, a la cookie del portal i a la seva.
      expect((await portal(metode, url(ids), admins.a, cos?.(ids))).status).toBe(401);
      expect((await cridar(metode, url(ids), admins.a, cos?.(ids))).status).toBe(401);
    });

    it("el token del portal no val per a l'API de l'agència", async () => {
      expect(await verifyToken(anna.token)).toBeNull();
      expect((await cridar('GET', '/inquilins', anna.token)).status).toBe(401);
      expect((await portal('GET', '/inquilins', anna.token)).status).toBe(401);
    });

    it("rebutja un token amb l'agència canviada, encara que la signatura sigui bona", async () => {
      const payload = (await verifyPortalToken(anna.token))!;
      const fals = await signPortalToken({ ...payload, tenant_id: tenants.b }, 60);
      expect((await portal('GET', `/portal/rebuts/${randomUUID()}/pdf`, fals)).status).toBe(401);
    });
  });

  describe('què hi veu', () => {
    it('el seu contracte, sense dades internes ni del propietari', async () => {
      const contractes = await llegir('a', (c) => contractesPortal(c, anna.id));
      expect(contractes).toHaveLength(1);
      expect(contractes[0]).toMatchObject({ id: anna.contracte, renda: '700.00', estat: 'actiu' });
      expect(Object.keys(contractes[0]).sort()).toEqual(
        ['adreca', 'conceptes', 'dataFi', 'dataInici', 'estat', 'fianca', 'id', 'moblat', 'renda'].sort()
      );
      expect(await llegir('a', (c) => obtenirInquiliPortal(c, anna.id))).toMatchObject({ potActuar: true });
    });

    it('un contracte en esborrany no es veu, ni deixa obrir incidències', async () => {
      const inquili = await nouInquili('a', 'esborrany@exemple.cat', 'esborrany');
      expect(await llegir('a', (c) => contractesPortal(c, inquili.id))).toEqual([]);
      const resposta = await portal('POST', '/portal/incidencies', inquili.token, { contracteId: inquili.contracte, titol: 'x' });
      expect(resposta.status).toBe(403);
    });

    it('els seus rebuts, amb PDF', async () => {
      const id = await nouRebut('a', anna.contracte, 'Lloguer de gener');
      const rebuts = await llegir('a', (c) => rebutsPortal(c, anna.id));
      expect(rebuts.find((x) => x.id === id)).toMatchObject({ estat: 'pendent', import: '700.00' });

      await crear(`/pagaments/${id}/cobrar`, admins.a, { dataCobrament: '2026-02-02', metode: 'efectiu' }, 200);
      expect((await llegir('a', (c) => rebutPortal(c, anna.id, id)))?.estat).toBe('pagat');

      const pdf = await portal('GET', `/portal/rebuts/${id}/pdf`, anna.token);
      expect(pdf.status).toBe(200);
      expect(pdf.headers.get('content-type')).toBe('application/pdf');
      expect(pdf.text.startsWith('%PDF')).toBe(true);
    });

    it('els documents només si l’agència els comparteix', async () => {
      const ids = {
        contracte: await pujarDocument('a', 'contracte', anna.contracte, 'contracte.pdf'),
        persona: await pujarDocument('a', 'persona', anna.id, 'dni.pdf'),
        propietat: await pujarDocument('a', 'propietat', anna.propietat, 'cedula.pdf'),
      };
      const noms = async () => (await llegir('a', (c) => documentsPortal(c, anna.id))).map((x) => x.nom).sort();
      expect(await noms()).toEqual([]);
      expect((await portal('GET', `/portal/documents/${ids.contracte}/parts/0`, anna.token)).status).toBe(404);

      for (const id of Object.values(ids)) expect((await compartir('a', id)).json.data.visibleLlogater).toBe(true);
      expect(await noms()).toEqual(['cedula.pdf', 'contracte.pdf', 'dni.pdf']);
      const baixat = await portal('GET', `/portal/documents/${ids.contracte}/parts/0`, anna.token);
      expect([baixat.status, baixat.text]).toEqual([200, 'hola']);
      // L'altre inquilí de la mateixa agència no en veu cap.
      expect(await llegir('a', (c) => documentsPortal(c, biel.id))).toEqual([]);

      await compartir('a', ids.contracte, false);
      expect(await noms()).toEqual(['cedula.pdf', 'dni.pdf']);
      expect((await portal('GET', `/portal/documents/${ids.contracte}/parts/0`, anna.token)).status).toBe(404);
      expect((await cridar('PATCH', `/documents/${ids.persona}`, comptable, { visibleLlogater: false })).status).toBe(403);
    });
  });

  describe('incidències', () => {
    it('obre, adjunta, conversa i rep la resposta, però mai la nota interna', async () => {
      const id = await novaIncidencia(anna, 'Perd aigua');
      const interna = (await cridar('GET', `/incidencies/${id}`, admins.a)).json.data;
      expect(interna).toMatchObject({
        origenPortal: true, unitatId: anna.unitat, contracteId: anna.contracte, reportadorId: anna.id, estat: 'oberta',
      });

      const foto = await pujarFoto(anna, id);
      expect(await llegir('a', (c) => documentsPortal(c, anna.id, id))).toMatchObject([{ id: foto, nom: 'foto.png' }]);
      const llista = await cridar('GET', `/documents?entitat=incidencia&entitatId=${id}`, admins.a);
      expect(llista.json.data).toMatchObject([{ id: foto, pujatPerInquili: true }]);
      // La foto que ha enviat ell la veu sempre, encara que l'agència provi d'amagar-la.
      await compartir('a', foto, false);
      expect((await portal('GET', `/portal/documents/${foto}/parts/0`, anna.token)).text).toBe('foto');

      expect((await portal('POST', `/portal/incidencies/${id}/comentaris`, anna.token, { text: 'Encara perd' })).status).toBe(201);
      await crear(`/incidencies/${id}/comentaris`, admins.a, { text: 'NOTA-INTERNA' });
      await crear(`/incidencies/${id}/comentaris`, admins.a, { text: 'Hi anem demà', visibleLlogater: true });
      await cridar('PATCH', `/incidencies/${id}`, admins.a, { costEstimat: 321 });

      const comentaris = await llegir('a', (c) => comentarisPortal(c, anna.id, id));
      expect(comentaris.map(({ text, propi }) => [text, propi])).toEqual([['Encara perd', true], ['Hi anem demà', false]]);
      const vista = JSON.stringify([comentaris, await llegir('a', (c) => incidenciaPortal(c, anna.id, id))]);
      expect(vista).not.toContain('NOTA-INTERNA');
      expect(vista).not.toContain('321');

      const perAgencia = (await cridar('GET', `/incidencies/${id}/comentaris`, admins.a)).json.data;
      expect(perAgencia).toHaveLength(3);
      expect(perAgencia[0]).toMatchObject({ autorPersonaId: anna.id, autorUsuariId: null, visibleLlogater: true });
    });

    it('una de resolta no admet comentaris ni fitxers', async () => {
      const id = await novaIncidencia(anna);
      await crear(`/incidencies/${id}/resoldre`, admins.a, {}, 200);
      expect((await portal('POST', `/portal/incidencies/${id}/comentaris`, anna.token, { text: 'x' })).status).toBe(409);
      const foto = { incidenciaId: id, nom: 'a.png', mime: 'image/png', mida: 4 };
      expect((await portal('POST', '/portal/documents', anna.token, foto)).status).toBe(409);
    });

    it("no veu les incidències que ha obert l'agència, ni un comentari seu hi pot arribar", async () => {
      const id = (
        await crear('/incidencies', admins.a, { unitatId: anna.unitat, reportadorId: anna.id, titol: 'INTERNA' })
      ).id;
      expect((await llegir('a', (c) => incidenciesPortal(c, anna.id))).map((x) => x.titol)).not.toContain('INTERNA');
      expect(await llegir('a', (c) => incidenciaPortal(c, anna.id, id))).toBeNull();
      const comentari = await crear(`/incidencies/${id}/comentaris`, admins.a, { text: 'x', visibleLlogater: true });
      expect(comentari.visibleLlogater).toBe(false);
    });

    it('valida les dades i els tipus de fitxer', async () => {
      const id = await novaIncidencia(anna);
      const enviar = (url: string, cos: unknown) => portal('POST', url, anna.token, cos).then((x) => x.status);
      expect(await enviar('/portal/incidencies', { contracteId: anna.contracte, titol: '  ' })).toBe(400);
      expect(await enviar('/portal/incidencies', '{"trencat')).toBe(400);
      expect(await enviar('/portal/incidencies', { contracteId: anna.contracte, titol: 'a\u0000b' })).toBe(400);
      expect(await enviar(`/portal/incidencies/${id}/comentaris`, { text: '' })).toBe(400);
      expect(await enviar('/portal/incidencies/xx/comentaris', { text: 'x' })).toBe(404);
      const foto = { incidenciaId: id, nom: 'a.html', mime: 'text/html', mida: 4 };
      expect(await enviar('/portal/documents', foto)).toBe(400);
      expect(await enviar('/portal/documents', { ...foto, mime: 'image/png', mida: 11 * 1024 * 1024 })).toBe(400);
      expect((await portal('GET', '/portal/rebuts/xx/pdf', anna.token)).status).toBe(404);
      expect((await portal('GET', '/portal/documents/xx/parts/0', anna.token)).status).toBe(404);
      expect((await portal('POST', '/portal/documents/xx/completar', anna.token)).status).toBe(404);
    });

    it('comprova els trossos que es pugen', async () => {
      const id = await novaIncidencia(anna);
      const { json } = await portal('POST', '/portal/documents', anna.token, {
        incidenciaId: id, nom: 'a.png', mime: 'image/png', mida: 4,
      });
      const base = `/portal/documents/${json.data.id}`;
      expect((await portal('POST', `${base}/completar`, anna.token)).status).toBe(409);
      expect((await portal('PUT', `${base}/parts/0`, anna.token, Buffer.from('massa llarg'))).status).toBe(400);
      expect((await portal('PUT', `${base}/parts/7`, anna.token, Buffer.from('foto'))).status).toBe(400);
      expect((await portal('PUT', `${base}/parts/zz`, anna.token, Buffer.from('foto'))).status).toBe(404);
      expect((await portal('PUT', `${base}/parts/0`, biel.token, Buffer.from('foto'))).status).toBe(404);
      expect((await portal('PUT', `${base}/parts/0`, anna.token, Buffer.from('foto'))).status).toBe(200);
      expect((await portal('POST', `${base}/completar`, biel.token)).status).toBe(404);
      expect((await portal('POST', `${base}/completar`, anna.token)).status).toBe(200);
      // Un cop complet ja no es pot sobreescriure.
      expect((await portal('PUT', `${base}/parts/0`, anna.token, Buffer.from('altr'))).status).toBe(404);
    });

    it('limita els fitxers per incidència i les incidències per dia', async () => {
      const inquili = await nouInquili('a', 'limits@exemple.cat');
      const id = await novaIncidencia(inquili);
      for (let i = 0; i < MAX_DOCUMENTS_PER_INCIDENCIA; i++) await pujarFoto(inquili, id, `${i}.png`);
      const foto = { incidenciaId: id, nom: 'mes.png', mime: 'image/png', mida: 4 };
      expect((await portal('POST', '/portal/documents', inquili.token, foto)).status).toBe(409);

      for (let i = 1; i < MAX_INCIDENCIES_PER_DIA; i++) await novaIncidencia(inquili);
      const resposta = await portal('POST', '/portal/incidencies', inquili.token, { contracteId: inquili.contracte, titol: 'x' });
      expect(resposta.status).toBe(409);
    });
  });

  it("un inquilí no pot llegir ni tocar res d'un altre, ni de la mateixa agència ni d'una altra", async () => {
    const clara = await nouInquili('b', 'clara@exemple.cat');
    for (const [tenant, victima] of [['a', biel], ['b', clara]] as const) {
      const incidencia = await novaIncidencia(victima, 'SECRET');
      const document = await pujarFoto(victima, incidencia);
      const inici = await portal('POST', '/portal/documents', victima.token, {
        incidenciaId: incidencia, nom: 'b.png', mime: 'image/png', mida: 4,
      });
      const rebut = await nouRebut(tenant, victima.contracte, 'SECRET');
      const ids = { contracte: victima.contracte, incidencia, document, pujada: inici.json.data.id, rebut };

      for (const [metode, ruta, url, cos] of ENDPOINTS_PORTAL) {
        const resposta = await portal(metode, url(ids), anna.token, cos?.(ids));
        expect(resposta.status, `${metode} ${ruta}: ${resposta.text}`).toBe(404);
        expect(resposta.text).not.toContain('SECRET');
      }
      // I les mateixes peticions sí que funcionen per al seu amo: els identificadors eren bons.
      for (const [metode, ruta, url, cos] of ENDPOINTS_PORTAL) {
        // Demanar una pujada nova anul·laria la que hi ha en curs.
        if (ruta === '/portal/documents') continue;
        const resposta = await portal(metode, url(ids), victima.token, cos?.(ids));
        expect(resposta.status, `${metode} ${ruta}: ${resposta.text}`).toBeLessThan(300);
      }

      const vista = await llegir('a', async (c) =>
        JSON.stringify([await contractesPortal(c, anna.id), await rebutsPortal(c, anna.id), await incidenciesPortal(c, anna.id)])
      );
      expect(vista).not.toContain('SECRET');
      expect(await llegir('a', (c) => incidenciaPortal(c, anna.id, incidencia))).toBeNull();
      expect(await llegir('a', (c) => comentarisPortal(c, anna.id, incidencia))).toEqual([]);
      expect(await llegir('a', (c) => documentsPortal(c, anna.id, incidencia))).toEqual([]);
      expect(await llegir('a', (c) => rebutPortal(c, anna.id, rebut))).toBeNull();
    }
  });

  it("quan s'acaba el contracte només pot consultar l'històric", async () => {
    const inquili = await nouInquili('a', 'marxa@exemple.cat');
    const incidencia = await novaIncidencia(inquili);
    const rebut = await nouRebut('a', inquili.contracte);
    const cedula = await pujarDocument('a', 'propietat', inquili.propietat, 'cedula.pdf');
    const contracte = await pujarDocument('a', 'contracte', inquili.contracte, 'contracte.pdf');
    for (const id of [cedula, contracte]) await compartir('a', id);

    await crear(`/contractes/${inquili.contracte}/resoldre`, admins.a, { motiuResolucio: 'MOTIU', dataResolucio: '2026-06-30' }, 200);

    const contractes = await llegir('a', (c) => contractesPortal(c, inquili.id));
    expect(contractes).toMatchObject([{ estat: 'resolt', dataFi: '2026-06-30' }]);
    expect(JSON.stringify(contractes)).not.toContain('MOTIU');
    expect((await portal('GET', `/portal/rebuts/${rebut}/pdf`, inquili.token)).status).toBe(200);
    // Els papers del contracte els conserva; els de l'immoble ja no li toquen.
    expect((await llegir('a', (c) => documentsPortal(c, inquili.id))).map((x) => x.nom)).toEqual(['contracte.pdf']);

    const ids = { contracte: inquili.contracte, incidencia, pujada: randomUUID() };
    for (const [metode, ruta, url, cos] of ENDPOINTS_PORTAL.filter(([m]) => m !== 'GET')) {
      const resposta = await portal(metode, url(ids), inquili.token, cos?.(ids));
      expect(resposta.status, `${metode} ${ruta}`).toBe(403);
    }
  });

  describe('avisos per correu', () => {
    const correus: { to: string[]; subject: string; text: string }[] = [];

    beforeEach(() => {
      correus.length = 0;
      vi.stubEnv('RESEND_API_KEY', 'clau');
      vi.stubEnv('EMAIL_FROM', 'Gestinmo <no@exemple.cat>');
      vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
        correus.push(JSON.parse(String(init.body)));
        return new Response('{}');
      });
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it("la invitació va per correu i l'enllaç no es retorna", async () => {
      const id = (await crear('/inquilins', admins.a, { nom: 'Eva', email: 'eva@exemple.cat' })).id;
      expect(await crear(`/inquilins/${id}/portal`, admins.a, undefined)).toEqual({ correuEnviat: true, enllac: null });
      expect(correus).toMatchObject([{ to: ['eva@exemple.cat'] }]);
      const token = /token=([\w-]+)/.exec(correus[0].text)![1];
      expect(await enllacPortalVigent(token)).not.toBeNull();
    });

    it("si el correu falla, retorna l'enllaç", async () => {
      vi.stubGlobal('fetch', async () => new Response('{}', { status: 500 }));
      const id = (await crear('/inquilins', admins.a, { nom: 'Fina', email: 'fina@exemple.cat' })).id;
      const resultat = await crear(`/inquilins/${id}/portal`, admins.a, undefined);
      expect(resultat.correuEnviat).toBe(false);
      expect(resultat.enllac).toContain('/portal/activar?token=');
    });

    it("avisa l'inquilí d'una resposta i de la resolució, no d'una nota interna", async () => {
      const inquili = await nouInquiliAmbCorreu('avisos@exemple.cat');
      const id = await novaIncidencia(inquili, 'Persiana');
      correus.length = 0;
      await crear(`/incidencies/${id}/comentaris`, admins.a, { text: 'NOTA-INTERNA' });
      expect(correus).toEqual([]);
      await crear(`/incidencies/${id}/comentaris`, admins.a, { text: 'Hi anem', visibleLlogater: true });
      await crear(`/incidencies/${id}/resoldre`, admins.a, {}, 200);
      expect(correus.map((x) => x.subject)).toEqual([
        "L'agència ha respost la teva incidència: Persiana",
        "S'ha resolt la teva incidència: Persiana",
      ]);
      expect(correus[0].to).toEqual(['avisos@exemple.cat']);

      // Sense accés al portal no se l'avisa.
      const altra = await novaIncidencia(inquili);
      await cridar('DELETE', `/inquilins/${inquili.id}/portal`, admins.a);
      correus.length = 0;
      await crear(`/incidencies/${altra}/comentaris`, admins.a, { text: 'x', visibleLlogater: true });
      expect(correus).toEqual([]);
    });

    /** `nouInquili` espera l'enllaç a la resposta: aquí es crea amb el correu desactivat. */
    async function nouInquiliAmbCorreu(email: string): Promise<Inquili> {
      vi.stubEnv('RESEND_API_KEY', '');
      const inquili = await nouInquili('a', email);
      vi.stubEnv('RESEND_API_KEY', 'clau');
      return inquili;
    }
  });

  it('el PDF aguanta textos llargs i moltes línies', async () => {
    const { rebutAPdf } = await import('@/app/api/_lib/pdf-rebut');
    const pdf = await rebutAPdf(
      {
        id: randomUUID(), concepte: 'x'.repeat(400), import: '1234.50', dataVenciment: '2026-01-01', dataCobrament: null,
        estat: 'vencut', adreca: 'Carrer Major 1\nLleida',
        linies: Array.from({ length: 80 }, (_, i) => ({ descripcio: `Línia ${i} ${'paraula '.repeat(30)}`, import: '1.00' })),
      },
      { nom: 'Agència', nif: 'B1', adreca: 'Plaça 2' },
      'Anna 漢字'
    );
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(1);
  });
});
