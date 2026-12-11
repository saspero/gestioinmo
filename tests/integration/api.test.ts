// @vitest-environment node
//
// Tots els endpoints de `src/app/api/**` contra PostgreSQL real: sessió, permisos per rol,
// aïllament entre agències i validació de les dades d'entrada.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signToken, verifyToken } from '@/lib/auth/jwt';
import type { RolUsuari } from '@/lib/auth/rbac';
import { createSession, revokeSession } from '@/lib/auth/session';
import { getDomainPool } from '@/lib/db/pool';
import { provisionarTenant } from '@/lib/db/tenants';
import { canviarEstatUsuari, crearUsuari } from '@/lib/db/usuaris';
import { cridar, endpointsExistents, type Metode } from '../helpers/api';
import {
  contracteNou,
  despesaNova,
  documentNou,
  ENDPOINTS,
  ENDPOINTS_AMB_ID,
  idsAmb,
  nomEndpoint,
  omplirUrl,
  pagamentNou,
  propietatNova,
  type Endpoint,
  type Ids,
} from '../helpers/endpoints';
import { crearBdTest } from '../helpers/test-db';

const adminUrl = process.env.TEST_DATABASE_URL;

const enviar = (endpoint: Endpoint, token: string | null, ids: Ids) =>
  cridar(endpoint.metode, omplirUrl(endpoint.url, ids), token, endpoint.cos?.(ids));
const perNom = (endpoints: Endpoint[]) => endpoints.map((x) => [nomEndpoint(x), x] as const);

describe.skipIf(!adminUrl)('API amb PostgreSQL real', () => {
  let eliminar: () => Promise<void>;
  let tenantA: string;
  let tenantB: string;
  let idsA: Ids;
  let idsB: Ids;
  let adminB: string;
  let usuariB: string;
  const usuaris = {} as Record<RolUsuari, string>;
  const tokens = {} as Record<RolUsuari, string>;

  async function idUsuari(email: string): Promise<string> {
    const { rows } = await getDomainPool().query('SELECT id FROM public.tenant_users WHERE email = $1', [email]);
    return rows[0].id;
  }
  const sessio = async (id: string, tenantId: string, rol: RolUsuari) =>
    (await createSession({ id, tenantId, rol }, {}, 60)).token;

  /** POST que ha d'anar bé; si no, el test falla amb el cos de l'error. */
  async function crear(url: string, token: string, cos: unknown, esperat = 201) {
    const resposta = await cridar('POST', url, token, cos);
    expect(resposta.status, `POST ${url}: ${resposta.text}`).toBe(esperat);
    return resposta.json.data;
  }

  /** Omple una agència amb una dada de cada mena, tot passant per l'API. */
  async function sembrar(token: string, marca: string, nif: string): Promise<Ids> {
    const ids: Ids = {};
    ids.propietari = (
      await crear('/propietaris', token, { nom: `Propietari ${marca}`, nif, iban: 'ES9121000418450200051332' })
    ).id;
    ids.inquili = (await crear('/inquilins', token, { nom: `Inquilí ${marca}`, email: 'i@exemple.cat' })).id;
    ids.propietat = (
      await crear('/propietats', token, {
        ...propietatNova(`Ref ${marca}`),
        comissioPercentatge: 10,
        titulars: [{ personaId: ids.propietari, percentatge: 100 }],
      })
    ).id;
    ids.unitat = (await crear(`/propietats/${ids.propietat}/unitats`, token, { referencia: `Unitat ${marca}` })).id;

    ids.contracte = (await crear('/contractes', token, contracteNou(ids))).id;
    const actiu = await cridar('PATCH', `/contractes/${ids.contracte}`, token, { estat: 'actiu' });
    expect(actiu.json.data?.estat, actiu.text).toBe('actiu');
    ids.concepte = (
      await crear(`/contractes/${ids.contracte}/conceptes`, token, {
        tipus: 'escombraries',
        import: 12,
        vigentDesDe: '2026-01-01',
      })
    ).id;
    ids.garantia = (
      await crear(`/contractes/${ids.contracte}/garanties`, token, { tipus: 'aval_bancari', entitat: marca })
    ).id;

    // Un rebut cobrat i liquidat, i un altre de pendent.
    const cobrat = (await crear('/pagaments', token, { ...pagamentNou(ids), import: 700 })).id;
    await crear(`/pagaments/${cobrat}/cobrar`, token, { dataCobrament: '2026-02-02', metode: 'transferencia' }, 200);
    const creades = await crear('/liquidacions', token, { periodeInici: '2026-02-01', periodeFi: '2026-02-28' });
    expect(creades).toHaveLength(1);
    ids.liquidacio = creades[0].id;
    ids.pagament = (
      await crear('/pagaments', token, {
        ...pagamentNou(ids),
        dataVenciment: '2099-01-01',
        concepte: `Rebut ${marca}`,
      })
    ).id;

    ids.despesa = (await crear('/despeses', token, { ...despesaNova(ids), concepte: `Despesa ${marca}` })).id;
    ids.incidencia = (
      await crear('/incidencies', token, { unitatId: ids.unitat, titol: `Incidència ${marca}` })
    ).id;
    await crear(`/incidencies/${ids.incidencia}/comentaris`, token, { text: `Comentari ${marca}` });

    const contingut = Buffer.from(`Document ${marca}`);
    ids.document = (
      await crear('/documents', token, { ...documentNou(ids), nom: `${marca}.pdf`, mida: contingut.length })
    ).id;
    expect((await cridar('PUT', `/documents/${ids.document}/parts/0`, token, contingut)).status).toBe(200);
    await crear(`/documents/${ids.document}/completar`, token, undefined, 200);
    return ids;
  }

  beforeAll(async () => {
    const bd = await crearBdTest(adminUrl!);
    eliminar = bd.eliminar;
    process.env.DATABASE_URL_DEV = bd.url;

    const admin = (email: string) => ({ email, nom: 'Admin', password: 'contrasenya-de-prova' });
    tenantA = (await provisionarTenant({ nom: 'Agència A', slug: 'a', admin: admin('admin@a.cat') })).tenantId;
    tenantB = (await provisionarTenant({ nom: 'Agència B', slug: 'b', admin: admin('admin@b.cat') })).tenantId;

    for (const rol of ['gestor', 'comptable'] as const) {
      await crearUsuari(tenantA, { email: `${rol}@a.cat`, nom: rol, rol }, 'hash-que-no-es-fa-servir');
    }
    for (const rol of ['admin', 'gestor', 'comptable'] as const) {
      usuaris[rol] = await idUsuari(`${rol}@a.cat`);
      tokens[rol] = await sessio(usuaris[rol], tenantA, rol);
    }
    usuariB = await idUsuari('admin@b.cat');
    adminB = await sessio(usuariB, tenantB, 'admin');

    idsA = await sembrar(tokens.admin, 'AGENCIA-A', '12345678Z');
    idsB = await sembrar(adminB, 'SECRET-B', '87654321X');
  }, 90_000);

  afterAll(async () => {
    await getDomainPool().end();
    await eliminar();
  });

  it('la taula de proves cobreix tots els endpoints que existeixen', async () => {
    // Els del portal del llogater tenen una altra sessió: es proven a `portal.test.ts`.
    const existents = (await endpointsExistents()).filter((x) => !x.includes(' /portal/'));
    expect(ENDPOINTS.map(nomEndpoint).sort()).toEqual(existents);
  });

  describe('sessió', () => {
    it.each(perNom(ENDPOINTS))('%s demana haver iniciat sessió', async (_, endpoint) => {
      const resposta = await enviar(endpoint, null, idsA);
      expect(resposta.status).toBe(401);
      expect(resposta.json).toEqual({ error: { code: 'UNAUTHORIZED', message: 'No autenticat.' } });
    });

    it('rebutja un token inventat', async () => {
      expect((await cridar('GET', '/propietats', 'aixo.no.es-un-token')).status).toBe(401);
    });

    it('rebutja la cookie després de tancar la sessió', async () => {
      const { token, jti } = await createSession({ id: usuaris.gestor, tenantId: tenantA, rol: 'gestor' }, {}, 60);
      expect((await cridar('GET', '/propietats', token)).status).toBe(200);
      await revokeSession(jti);
      expect((await cridar('GET', '/propietats', token)).status).toBe(401);
    });

    it('rebutja un usuari desactivat encara que tingui la sessió oberta', async () => {
      await crearUsuari(tenantA, { email: 'baixa@a.cat', nom: 'Baixa', rol: 'gestor' }, 'hash');
      const id = await idUsuari('baixa@a.cat');
      const token = await sessio(id, tenantA, 'gestor');
      expect((await cridar('GET', '/propietats', token)).status).toBe(200);
      await canviarEstatUsuari(tenantA, id, false);
      expect((await cridar('GET', '/propietats', token)).status).toBe(401);
    });

    it("rebutja un token amb l'agència canviada, encara que la signatura sigui bona", async () => {
      const payload = (await verifyToken(tokens.admin))!;
      const token = await signToken({ sub: payload.sub, rol: 'admin', jti: payload.jti, tenant_id: tenantB }, 60);
      expect((await cridar('GET', '/propietats', token)).status).toBe(401);
    });

    it('fa servir el rol de la base de dades, no el del token', async () => {
      const payload = (await verifyToken(tokens.comptable))!;
      const token = await signToken({ sub: payload.sub, rol: 'admin', jti: payload.jti, tenant_id: tenantA }, 60);
      expect((await cridar('POST', '/propietats', token, propietatNova('X'))).status).toBe(403);
    });
  });

  describe('permisos per rol', () => {
    // Amb dades reals i cossos vàlids: si el permís fallés, la petició tindria efecte.
    it.each(perNom(ENDPOINTS.filter((x) => !x.comptable)))('el comptable no pot fer %s', async (_, endpoint) => {
      const resposta = await enviar(endpoint, tokens.comptable, idsA);
      expect(resposta.status).toBe(403);
      expect(resposta.json.error.code).toBe('FORBIDDEN');
    });

    // Amb identificadors inexistents, per no gastar les dades: n'hi ha prou que passi el permís.
    const permesos = (['admin', 'gestor', 'comptable'] as const).flatMap((rol) =>
      ENDPOINTS.filter((x) => rol !== 'comptable' || x.comptable).map((x) => [rol, nomEndpoint(x), x] as const)
    );
    it.each(permesos)('%s pot fer %s', async (rol, _, endpoint) => {
      const resposta = await enviar(endpoint, tokens[rol], idsAmb(randomUUID));
      expect([200, 201, 404, 409], resposta.text).toContain(resposta.status);
    });
  });

  describe('aïllament entre agències', () => {
    const LLISTES_BUIDES = ['GET /propietats/[id]/titulars', 'GET /propietaris/[id]/propietats'];

    const fotoB = async () => {
      const foto: Record<string, string> = {};
      for (const x of ENDPOINTS.filter((x) => x.metode === 'GET')) {
        foto[nomEndpoint(x)] = (await enviar(x, adminB, idsB)).text;
      }
      return foto;
    };

    it("una agència no pot llegir, canviar ni esborrar res d'una altra", async () => {
      const abans = await fotoB();
      // La marca hi ha de ser: si no, la comprovació de després no voldria dir res.
      expect(abans['GET /propietats/[id]']).toContain('SECRET-B');
      expect(abans['GET /documents/[id]/parts/[idx]']).toContain('SECRET-B');

      for (const endpoint of ENDPOINTS_AMB_ID) {
        const resposta = await enviar(endpoint, tokens.admin, idsB);
        if (LLISTES_BUIDES.includes(nomEndpoint(endpoint))) expect(resposta.json).toEqual({ data: [] });
        else expect(resposta.status, `${nomEndpoint(endpoint)}: ${resposta.text}`).toBe(404);
      }
      expect(await fotoB()).toEqual(abans);
    });

    it('cap llistat, informe ni exportació barreja dades', async () => {
      const llistats = ['propietats', 'propietaris', 'inquilins', 'contractes', 'pagaments', 'incidencies'];
      const urls = [
        ...[...llistats, 'liquidacions', 'despeses'].map((x) => `/${x}?pageSize=100`),
        ...llistats.map((x) => `/informes/${x}/export?format=csv`),
        ...['ingressos', 'rendiment', 'liquidacions', 'morositat', 'venciments'].map(
          (x) => `/informes/llistats/${x}?dataInici=2026-01-01&dataFi=2026-12-31&propietariId=${idsB.propietari}`
        ),
      ];
      for (const url of urls) {
        const resposta = await cridar('GET', url, tokens.admin);
        expect(resposta.status, url).toBe(200);
        expect(resposta.text, url).not.toContain('SECRET-B');
        for (const [clau, id] of Object.entries(idsB)) {
          // Els informes retornen els filtres demanats, i aquí hi ha el propietari de B.
          if (clau !== 'propietari') expect(resposta.text, url).not.toContain(id);
        }
      }
    });

    it.each([
      ['contracte', '/pagaments'],
      ['propietari', '/liquidacions'],
      ['propietat', '/despeses'],
      ['unitat', '/incidencies'],
      ['unitat', '/contractes'],
      ['inquili', '/contractes'],
    ])("filtrar per un identificador de %s d'una altra agència a %s no retorna res", async (clau, url) => {
      const resposta = await cridar('GET', `${url}?${clau}Id=${idsB[clau]}`, tokens.admin);
      expect(resposta.json).toMatchObject({ data: [], meta: { total: 0 } });
    });

    it('filtra els contractes per inquilí', async () => {
      const altre = (await crear('/inquilins', tokens.admin, { nom: 'Sense contracte' })).id;
      const contractesDe = async (inquili: string) => {
        const resposta = await cridar('GET', `/contractes?inquiliId=${inquili}`, tokens.admin);
        return resposta.json.data.map((x: { id: string }) => x.id);
      };
      expect(await contractesDe(idsA.inquili)).toContain(idsA.contracte);
      expect(await contractesDe(altre)).toEqual([]);
    });

    it("no es poden enllaçar dades pròpies amb les d'una altra agència", async () => {
      const barrejats: [string, unknown, number][] = [
        ['/contractes', { ...contracteNou(idsA), unitatId: idsB.unitat }, 409],
        ['/contractes', { ...contracteNou(idsA), inquilinsIds: [idsB.inquili] }, 409],
        ['/propietats', { ...propietatNova('Z'), titulars: [{ personaId: idsB.propietari, percentatge: 100 }] }, 409],
        ['/pagaments', pagamentNou(idsB), 409],
        ['/pagaments/remeses', { referencia: 'R', pagamentsIds: [idsB.pagament] }, 409],
        ['/despeses', despesaNova(idsB), 409],
        ['/despeses', { ...despesaNova(idsA), unitatId: idsB.unitat }, 409],
        ['/incidencies', { unitatId: idsB.unitat, titol: 'x' }, 409],
        ['/documents', documentNou(idsB), 404],
      ];
      for (const [url, cos, esperat] of barrejats) {
        const resposta = await cridar('POST', url, tokens.admin, cos);
        expect(resposta.status, `${url}: ${resposta.text}`).toBe(esperat);
      }
      const assignada = await cridar('PATCH', `/incidencies/${idsA.incidencia}`, tokens.admin, { assignatA: usuariB });
      expect(assignada.status).toBe(409);
    });
  });

  describe("dades d'entrada", () => {
    const ambCos = ENDPOINTS.filter((x) => x.cos && x.metode !== 'PUT');

    it.each(perNom(ambCos))('%s rebutja un cos que no és JSON', async (_, endpoint) => {
      const resposta = await cridar(endpoint.metode, omplirUrl(endpoint.url, idsA), tokens.admin, '{"trencat');
      expect(resposta.status).toBe(400);
      expect(resposta.json.error.code).toBe('VALIDATION_ERROR');
    });

    it.each(perNom(ENDPOINTS_AMB_ID))('%s respon 404 a un identificador mal format', async (_, endpoint) => {
      const url = omplirUrl(endpoint.url, idsAmb(() => "1'--"));
      expect((await cridar(endpoint.metode, url, tokens.admin, endpoint.cos?.(idsA))).status).toBe(404);
    });

    it('diu quins camps falten', async () => {
      const resposta = await cridar('POST', '/propietats', tokens.admin, {});
      expect(resposta.status).toBe(400);
      expect(Object.keys(resposta.json.error.fields).sort()).toEqual(['adreca', 'referencia']);
    });

    const esData = (_: string, valor: unknown) => typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor);
    const esImport = (clau: string) => ['import', 'renda', 'costFinal'].includes(clau);
    const esText = (clau: string) =>
      ['notes', 'nom', 'titol', 'text', 'concepte', 'motiuResolucio', 'referencia'].includes(clau);

    it.each([
      ['dates que no existeixen al calendari', esData, '2026-02-31'],
      ['dates amb un altre format', esData, '31/01/2026'],
      ['imports que no caben a la base de dades', esImport, 1e15],
      ['imports negatius', esImport, -1],
      ['textos amb caràcters nuls', esText, 'a\u0000b'],
    ])('rebutja %s', async (_, tria, dolent) => {
      const malament: string[] = [];
      let provats = 0;
      // Cada petició vàlida, amb un sol camp espatllat.
      for (const endpoint of ambCos) {
        const cos = endpoint.cos!(idsA) as Record<string, unknown>;
        for (const [clau, valor] of Object.entries(cos)) {
          if (!tria(clau, valor)) continue;
          provats++;
          const url = omplirUrl(endpoint.url, idsA);
          const resposta = await cridar(endpoint.metode, url, tokens.admin, { ...cos, [clau]: dolent });
          if (resposta.status !== 400) malament.push(`${nomEndpoint(endpoint)} ${clau}: ${resposta.status}`);
        }
      }
      expect(provats).toBeGreaterThan(3);
      expect(malament).toEqual([]);
    });

    it.each([
      '/propietats?page=0',
      '/propietats?pageSize=1000',
      '/propietats?page=99999999999999999999',
      '/propietats?tipus=castell',
      '/propietats?q=%00',
      '/pagaments?contracteId=1',
      '/despeses?dataInici=2026-13-01',
      '/documents?entitat=usuari&entitatId=1',
      '/informes/dashboard?dataInici=ahir',
      '/informes/llistats/ingressos?dataInici=2026-02-01&dataFi=2026-01-01',
      '/informes/llistats/ingressos?format=xml',
      '/informes/propietats/export?format=xml',
      '/informes/usuaris/export?format=csv',
    ])('rebutja %s', async (url) => {
      const resposta = await cridar('GET', url, tokens.admin);
      expect(resposta.status, resposta.text).toBe(400);
    });

    it("ignora una ordenació que no és a la llista i no l'executa", async () => {
      const sort = encodeURIComponent('id; DROP TABLE propietats');
      expect((await cridar('GET', `/propietats?sort=${sort}`, tokens.admin)).status).toBe(200);
      expect((await cridar('GET', `/propietats/${idsA.propietat}`, tokens.admin)).status).toBe(200);
    });

    it('un informe desconegut no existeix', async () => {
      expect((await cridar('GET', '/informes/llistats/altres-coses', tokens.admin)).status).toBe(404);
    });
  });

  describe('respostes', () => {
    it('una regla de negoci dona un 409 amb un missatge entenedor', async () => {
      const repetida = await cridar('POST', '/propietats', tokens.admin, propietatNova('Ref AGENCIA-A'));
      expect(repetida.status).toBe(409);
      expect(repetida.json.error.message).toBe('Ja existeix una propietat amb aquesta referència.');
    });

    it('un error inesperat no ensenya cap detall intern', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(getDomainPool(), 'query').mockImplementation(() => Promise.reject(new Error('password=secret')));
      const resposta = await cridar('GET', '/propietats', tokens.admin);
      expect(resposta.status).toBe(500);
      expect(resposta.json).toEqual({
        error: { code: 'INTERNAL_ERROR', message: "S'ha produït un error inesperat." },
      });
    });

    it('els llistats porten la paginació', async () => {
      const url = '/propietats?page=1&pageSize=1&sort=referencia&order=desc';
      const { json } = await cridar('GET', url, tokens.admin);
      expect(json.data).toHaveLength(1);
      expect(json.meta).toMatchObject({ page: 1, pageSize: 1 });
      expect(json.meta.total).toBeGreaterThanOrEqual(1);
    });

    it("descarrega el mateix document que s'ha pujat i no el deixa a la memòria cau", async () => {
      const url = `/documents/${idsA.document}/parts`;
      const resposta = await cridar('GET', `${url}/0`, tokens.comptable);
      expect(resposta.text).toBe('Document AGENCIA-A');
      expect(resposta.headers.get('cache-control')).toBe('private, no-store');
      expect((await cridar('GET', `${url}/1`, tokens.admin)).status).toBe(404);
      expect((await cridar('GET', `${url}/x`, tokens.admin)).status).toBe(404);
    });

    it('controla la mida dels trossos i no deixa reescriure un document acabat', async () => {
      const canvi = Buffer.from('Document AGENCIA-X');
      expect((await cridar('PUT', `/documents/${idsA.document}/parts/0`, tokens.admin, canvi)).status).toBe(409);

      const { id } = await crear('/documents', tokens.admin, documentNou(idsA));
      const parts = `/documents/${id}/parts`;
      expect((await cridar('PUT', `${parts}/0`, tokens.admin, Buffer.from('massa llarg'))).status).toBe(400);
      expect((await cridar('PUT', `${parts}/x`, tokens.admin, Buffer.from('hola'))).status).toBe(404);
      expect((await cridar('POST', `/documents/${id}/completar`, tokens.admin)).status).toBe(409);
      // Mentre no s'ha acabat de pujar, no es pot descarregar.
      expect((await cridar('GET', `${parts}/0`, tokens.admin)).status).toBe(404);
    });

    it.each(['propietats', 'propietaris', 'inquilins', 'contractes', 'pagaments', 'incidencies'])(
      'exporta %s en CSV i en PDF',
      async (recurs) => {
        const csv = await cridar('GET', `/informes/${recurs}/export?format=csv`, tokens.admin);
        expect(csv.headers.get('content-type')).toContain('text/csv');
        expect(csv.headers.get('content-disposition')).toContain(`${recurs}.csv`);
        const pdf = await cridar('GET', `/informes/${recurs}/export?format=pdf`, tokens.admin);
        expect(pdf.text.startsWith('%PDF-')).toBe(true);
      }
    );

    it('un informe surt en pantalla, CSV i PDF', async () => {
      const url = `/informes/llistats/ingressos?dataInici=2026-01-01&dataFi=2026-12-31&propietariId=${idsA.propietari}`;
      expect((await cridar('GET', url, tokens.admin)).json.data.filtres.dataInici).toBe('2026-01-01');
      const csv = await cridar('GET', `${url}&format=csv`, tokens.admin);
      expect(csv.headers.get('content-type')).toContain('text/csv');
      expect((await cridar('GET', `${url}&format=pdf`, tokens.admin)).text.startsWith('%PDF-')).toBe(true);
    });

    it("un text que sembla una fórmula no s'executa en obrir el CSV amb Excel", async () => {
      await crear('/propietaris', tokens.admin, { nom: '=HYPERLINK("http://dolent")' });
      const csv = await cridar('GET', '/informes/propietaris/export?format=csv', tokens.admin);
      expect(csv.text).toContain(`"'=HYPERLINK(""http://dolent"")"`);
    });
  });

  // Al final, perquè esborra les dades de l'agència A.
  it('un gestor canvia, tanca i esborra cada cosa', async () => {
    const ok = async (metode: Metode, url: string, cos?: unknown, esperat = 200) => {
      const resposta = await cridar(metode, url, tokens.gestor, cos);
      expect(resposta.status, `${metode} ${url}: ${resposta.text}`).toBe(esperat);
      return resposta.json.data;
    };
    const propietat = `/propietats/${idsA.propietat}`;
    const unitat = `${propietat}/unitats/${idsA.unitat}`;
    const contracte = `/contractes/${idsA.contracte}`;
    const pagament = `/pagaments/${idsA.pagament}`;
    const liquidacio = `/liquidacions/${idsA.liquidacio}`;
    const despesa = `/despeses/${idsA.despesa}`;
    const incidencia = `/incidencies/${idsA.incidencia}`;

    expect((await ok('PATCH', propietat, { notes: 'Revisada' })).notes).toBe('Revisada');
    expect((await ok('PATCH', unitat, { planta: '2' })).planta).toBe('2');
    expect((await ok('PATCH', `/propietaris/${idsA.propietari}`, { telefon: '600' })).telefon).toBe('600');
    expect((await ok('PATCH', `/inquilins/${idsA.inquili}`, { telefon: '601' })).telefon).toBe('601');

    const nou = await ok(
      'POST',
      `${contracte}/conceptes/${idsA.concepte}/modificar`,
      { import: 15, dataEfecte: '2026-04-01' },
      201
    );
    await ok('POST', `${contracte}/conceptes/${nou.id}/baixa`, { dataEfecte: '2026-06-01' });
    await ok('DELETE', `${contracte}/garanties/${idsA.garantia}`);

    await ok('POST', '/pagaments/generar', { periode: '2026-09' });
    expect((await ok('PATCH', pagament, { concepte: 'Extra' })).concepte).toBe('Extra');
    await ok('DELETE', pagament);
    await ok('POST', `${liquidacio}/pagar`, { dataPagament: '2026-03-05' });
    await ok('DELETE', liquidacio, undefined, 409);

    expect((await ok('PATCH', despesa, { notes: 'Factura rebuda' })).notes).toBe('Factura rebuda');
    await ok('DELETE', despesa);
    expect((await ok('PATCH', incidencia, { assignatA: usuaris.gestor })).assignatA).toBe(usuaris.gestor);
    expect((await ok('POST', `${incidencia}/resoldre`, { costFinal: 30 })).estat).toBe('resolta');
    await ok('POST', `${incidencia}/resoldre`, {}, 409);
    await ok('DELETE', incidencia);
    await ok('DELETE', `/documents/${idsA.document}`);

    // Res del que està llogat no es pot esborrar fins que s'ha resolt el contracte.
    for (const url of [contracte, unitat, propietat, `/inquilins/${idsA.inquili}`, `/propietaris/${idsA.propietari}`]) {
      await ok('DELETE', url, undefined, 409);
    }
    const resolucio = { motiuResolucio: 'Mutu acord', dataResolucio: '2026-10-31' };
    expect((await ok('POST', `${contracte}/resoldre`, resolucio)).estat).toBe('resolt');
    await ok('DELETE', unitat);
    for (const url of [pagament, despesa, incidencia, unitat]) await ok('GET', url, undefined, 404);
  });
});
