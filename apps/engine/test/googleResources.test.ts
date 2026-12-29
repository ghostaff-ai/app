import { type GoogleAccessFound, parseGoogleResource } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { CloudAccountNotReady } from '../src/cloudAccounts';
import { type AskGoogle, checkGoogle, googleAccessOf, googleNeedTools, type GoogleResourceStore, GoogleUnsure, NEED_GOOGLE_TOOL, type ResourceToCheck } from '../src/googleResources';

/** A Google that answers by the end of the address (before any question mark), and records what it was asked. */
function google(answers: Record<string, { status: number; data?: unknown }>) {
  const asked: { method: string; url: string; body?: unknown }[] = [];
  const ask: AskGoogle = async (method, url, body) => {
    asked.push({ method, url, body });
    const key = Object.keys(answers).find((k) => url.split('?')[0]!.endsWith(k));
    if (!key) throw new Error(`unexpected ${url}`);
    return { status: answers[key]!.status, data: answers[key]!.data ?? null };
  };
  return { ask, asked };
}
const of = (raw: string, answers: Parameters<typeof google>[0]) => googleAccessOf(google(answers).ask, parseGoogleResource(raw)!);
const has = (...permissions: string[]) => ({ status: 200, data: { permissions } });

describe('what an account can reach', () => {
  it('asks a project with a query that never runs', async () => {
    const g = google({ '/projects/ordago-prod/queries': { status: 200 } });
    expect(await googleAccessOf(g.ask, parseGoogleResource('ordago-prod')!)).toBe('query');
    expect(g.asked[0]!.body).toMatchObject({ dryRun: true });
    expect(await of('ordago-prod', { '/queries': { status: 403 } })).toBe('none');
  });

  it('tells reading a table from writing it', async () => {
    const at = '/tables/t1:testIamPermissions';
    expect(await of('ordago-prod.bi.t1', { [at]: has('bigquery.tables.getData') })).toBe('read');
    expect(await of('ordago-prod.bi.t1', { [at]: has('bigquery.tables.getData', 'bigquery.tables.updateData') })).toBe('write');
    expect(await of('ordago-prod.bi.t1', { [at]: { status: 200, data: {} } })).toBe('none');
    expect(await of('ordago-prod.bi.t1', { [at]: { status: 404 } })).toBe('missing');
  });

  it('does not take seeing a dataset for reading its tables', async () => {
    const tables = { status: 200, data: { tables: [{ tableReference: { tableId: 'jugadores' } }] } };
    expect(await of('ordago-prod.bi', { '/bi/tables': tables, '/tables/jugadores:testIamPermissions': { status: 200, data: {} } })).toBe('none');
    expect(await of('ordago-prod.bi', { '/bi/tables': tables, '/tables/jugadores:testIamPermissions': has('bigquery.tables.getData') })).toBe('read');
    expect(await of('ordago-prod.bi', { '/bi/tables': { status: 200, data: {} } })).toBe('read');
    expect(await of('ordago-prod.bi', { '/bi/tables': { status: 403 } })).toBe('none');
  });

  it('needs a bucket both listed and read', async () => {
    const at = '/b/fotos/iam/testPermissions';
    expect(await of('gs://fotos', { [at]: has('storage.objects.get') })).toBe('none');
    expect(await of('gs://fotos', { [at]: has('storage.objects.get', 'storage.objects.list') })).toBe('read');
    expect(await of('gs://fotos', { [at]: has('storage.objects.get', 'storage.objects.list', 'storage.objects.create') })).toBe('write');
  });

  it('never takes a limit or an outage for a no', async () => {
    for (const status of [429, 500, 503]) await expect(of('ordago-prod', { '/queries': { status } })).rejects.toBeInstanceOf(GoogleUnsure);
  });
});

describe('«Comprobar»', () => {
  const row = (id: string, over: Partial<ResourceToCheck> = {}): ResourceToCheck => ({ id, resource: 'ordago-prod', agentId: null, googleAccess: 'shared', ...over });
  function store(rows: ResourceToCheck[]) {
    const found: Record<string, GoogleAccessFound> = {};
    const s: GoogleResourceStore = { list: async () => rows, found: async (id, a) => void (found[id] = a), project: async () => null, declare: async () => {} };
    return { s, found };
  }
  const yes: AskGoogle = async (_m, url) => ({ status: 200, data: url.includes('/projects?') ? { projects: [{ projectReference: { projectId: 'ordago-prod' } }] } : {} });
  const no: AskGoogle = async () => ({ status: 403, data: null });

  it('asks each as the account its agent uses, and nothing for one without Google Cloud', async () => {
    const { s, found } = store([row('sola'), row('compartida', { agentId: 'seo' }), row('propia', { agentId: 'finanzas', googleAccess: 'own' }), row('apagada', { agentId: 'correo', googleAccess: 'off' })]);
    const as: (string | null)[] = [];
    const got = await checkGoogle({ store: s, as: async ({ agentId }) => (as.push(agentId), agentId ? no : yes) }, 'o');
    expect(found).toEqual({ sola: 'query', compartida: 'query', propia: 'none' });
    expect(as.sort()).toEqual(['finanzas', null]);
    expect(got).toEqual({ projects: ['ordago-prod'], unsure: 0 });
  });

  it('keeps what was known of one Google said nothing about, and goes on with the rest', async () => {
    const { s, found } = store([row('mal', { resource: 'gs://fotos' }), row('bien')]);
    const got = await checkGoogle({ store: s, as: async () => async (m, url, b) => (url.includes('/b/') ? { status: 503, data: null } : yes(m, url, b)) }, 'o');
    expect(found).toEqual({ bien: 'query' });
    expect(got.unsure).toBe(1);
  });

  it('says it could not tell while a new account is not ready', async () => {
    const { s, found } = store([row('sola')]);
    const got = await checkGoogle({ store: s, as: async () => Promise.reject(new CloudAccountNotReady('wait')) }, 'o');
    expect(found).toEqual({});
    expect(got).toEqual({ projects: [], unsure: 1 });
  });
});

describe('pedir_google', () => {
  const setup = () => {
    const declared: unknown[][] = [];
    return { declared, tools: googleNeedTools({ declare: async (...a) => void declared.push(a) }, 'seo') };
  };

  it('notes the least the agent asks for, as itself, and gives nothing', async () => {
    const { declared, tools } = setup();
    const out = await tools.run(NEED_GOOGLE_TOOL, { recurso: '`ordago-prod:bi.visitas`', para: 'leer', motivo: ' Las visitas ' });
    expect(declared).toEqual([['seo', 'ordago-prod.bi.visitas', 'read', 'Las visitas']]);
    expect(out.isError).toBe(false);
    expect(out.content).toContain('Lo concede una persona');
  });

  it('refuses what is no resource, a project to read, and no reason', async () => {
    const { declared, tools } = setup();
    for (const input of [{ recurso: 'https://x.com', para: 'leer', motivo: 'x' }, { recurso: 'ordago-prod', para: 'leer', motivo: 'x' }, { recurso: 'ordago-prod.bi', para: 'consultar', motivo: 'x' }, { recurso: 'ordago-prod.bi', para: 'leer', motivo: ' ' }, null])
      expect((await tools.run(NEED_GOOGLE_TOOL, input as never)).isError).toBe(true);
    expect(declared).toEqual([]);
  });
});
