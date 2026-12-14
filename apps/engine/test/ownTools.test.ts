import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import {
  forgetKeptOwnTools,
  handleOwnTools,
  oauthClientOf,
  type OutsideCall,
  outsideName,
  type OwnToolsDeps,
  resourceMetadata,
} from '../src/ownTools';
import { type AgentTools, NO_TOOLS } from '../src/tools';

const ANA = 'ana';
const ORDAGO = { id: '10000000-0000-0000-0000-000000000001', slug: 'ordago', name: 'Órdago' };
const TALLER = { id: '10000000-0000-0000-0000-000000000002', slug: 'taller', name: 'Taller' };
const schema = { type: 'object' as const, properties: { q: { type: 'string' } } };
const ENGINE = 'https://engine.example';
const AUTH = 'https://ref.supabase.co/auth/v1';

/** An unsigned JWT with these claims: the engine reads claims only after Supabase verified the token. */
const jwt = (claims: Record<string, unknown>) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const TOKEN = jwt({ sub: ANA, client_id: 'claude-code' });

/** Mail tools that read and one that writes, recording every run. */
function mailTools(ran: string[], opts: { throws?: boolean } = {}): AgentTools {
  return {
    ...NO_TOOLS,
    specs: [
      { name: 'correo_buscar', description: 'Busca correo.', input_schema: schema },
      { name: 'correo_borrador', description: 'Deja un borrador.', input_schema: schema },
    ],
    writes: (name) => name === 'correo_borrador',
    async run(name, input) {
      ran.push(`${name} ${JSON.stringify(input)}`);
      if (opts.throws) throw new Error('password=hunter2');
      return { content: `resultado de ${name}`, isError: false };
    },
  };
}

function setup(opts: { recordFails?: boolean; tallerFails?: boolean; throws?: boolean } = {}) {
  const ran: string[] = [];
  const calls: OutsideCall[] = [];
  const deps: OwnToolsDeps = {
    store: {
      ownedOrgs: async (u) => (u === ANA ? [ORDAGO, TALLER] : []),
      recordCall: async (c) => {
        if (opts.recordFails) throw new Error('db down');
        calls.push(c);
      },
    },
    callerFromToken: async (t) => {
      const client = oauthClientOf(t);
      return client ? { userId: ANA, clientId: client } : null;
    },
    toolsOf: async (orgId) => {
      if (orgId === TALLER.id && opts.tallerFails) throw new Error('vault down');
      return mailTools(ran, opts);
    },
    publicUrl: ENGINE,
    authServer: AUTH,
  };
  return { deps, ran, calls };
}

async function connect(deps: OwnToolsDeps, token = TOKEN) {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${ENGINE}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: (url, init) => handleOwnTools(deps, new Request(url, init)),
    }),
  );
  return client;
}

const text = (r: unknown) => (r as { content: { text: string }[] }).content[0]!.text;

afterEach(() => forgetKeptOwnTools());

describe('own tools at /mcp', () => {
  it('asks for a sign-in, and says where to find out how', async () => {
    const { deps } = setup();
    for (const auth of [undefined, `Bearer ${jwt({ sub: ANA })}`]) {
      const res = await handleOwnTools(deps, new Request(`${ENGINE}/mcp`, { method: 'POST', headers: auth ? { Authorization: auth } : {} }));
      expect(res.status).toBe(401);
      expect(res.headers.get('WWW-Authenticate')).toBe(`Bearer resource_metadata="${ENGINE}/.well-known/oauth-protected-resource/mcp"`);
    }
  });

  it('names Supabase as the authorization server for this resource', () => {
    expect(resourceMetadata({ publicUrl: ENGINE, authServer: AUTH })).toMatchObject({ resource: `${ENGINE}/mcp`, authorization_servers: [AUTH] });
  });

  it('serves only the tools that read, of every organisation the person owns', async () => {
    const client = await connect(setup().deps);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['ordago__correo_buscar', 'taller__correo_buscar']);
    expect(tools.find((t) => t.name === 'ordago__correo_buscar')?.description).toBe('Órdago: Busca correo.');
  });

  it('notes a call before it runs it, without what it asked', async () => {
    const { deps, ran, calls } = setup();
    const client = await connect(deps);
    const out = await client.callTool({ name: 'taller__correo_buscar', arguments: { q: 'factura' } });
    expect(text(out)).toBe('resultado de correo_buscar');
    expect(ran).toEqual(['correo_buscar {"q":"factura"}']);
    expect(calls).toEqual([{ orgId: TALLER.id, userId: ANA, clientId: 'claude-code', tool: 'correo_buscar' }]);
  });

  it('never runs a tool that writes', async () => {
    const { deps, ran, calls } = setup();
    const client = await connect(deps);
    const out = await client.callTool({ name: 'ordago__correo_borrador', arguments: { q: 'hola' } });
    expect(out.isError).toBe(true);
    expect(ran).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('does not run a call it could not note', async () => {
    const { deps, ran } = setup({ recordFails: true });
    const client = await connect(deps);
    const out = await client.callTool({ name: 'ordago__correo_buscar', arguments: {} });
    expect(out.isError).toBe(true);
    expect(ran).toEqual([]);
  });

  it('never tells what a failing tool threw', async () => {
    const client = await connect(setup({ throws: true }).deps);
    const out = await client.callTool({ name: 'ordago__correo_buscar', arguments: {} });
    expect(out.isError).toBe(true);
    expect(text(out)).not.toContain('hunter2');
  });

  it('one organisation failing to load leaves the others', async () => {
    const client = await connect(setup({ tallerFails: true }).deps);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['ordago__correo_buscar']);
  });

  it('cuts a long name to fit Claude Code, never to the same name as another', () => {
    const long = outsideName('una-organizacion-con-un-nombre-largo', 'herramienta_de_un_conector_largo');
    expect(long.length).toBeLessThanOrEqual(49);
    expect(outsideName('una-organizacion-con-un-nombre-largo', 'herramienta_de_un_conector_largo_2')).not.toBe(long);
  });
});

describe('oauthClientOf', () => {
  it('reads the client a token was issued to, and nothing from an app token or junk', () => {
    expect(oauthClientOf(TOKEN)).toBe('claude-code');
    expect(oauthClientOf(jwt({ sub: ANA }))).toBeNull();
    expect(oauthClientOf('not-a-jwt')).toBeNull();
    expect(oauthClientOf('a.%%%.b')).toBeNull();
  });
});

describe('the rest of the engine', () => {
  it('refuses a token issued to an outside client', async () => {
    const app = createApp({
      store: {} as never,
      vault: {} as never,
      checks: {} as never,
      userFromToken: async () => ANA,
      chat: {} as never,
      accounts: {} as never,
      actions: {} as never,
    });
    const asOutside = await app.request('/channels', { headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(asOutside.status).toBe(401);
    const asApp = await app.request('/channels', { headers: { Authorization: `Bearer ${jwt({ sub: ANA })}` } });
    expect(asApp.status).not.toBe(401);
  });
});
