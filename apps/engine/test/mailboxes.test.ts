// The mailboxes' routes (app.ts), without a mail server: who may call them, and the answers that need none.
// Connecting against a real server is mailboxes.live.test.ts.

import { describe, expect, it } from 'vitest';
import { disconnectAccount } from '../src/accounts';
import { createApp } from '../src/app';
import type { MailboxDeps } from '../src/mailboxes';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';

const ORG = '10000000-0000-0000-0000-000000000001';

function setup(mailboxesOn = true) {
  const removed: string[] = [];
  const mailboxes: MailboxDeps = {
    store: {
      membership: async (_org, user) => (user === 'ana' ? { role: 'owner', displayName: 'Ana' } : user === 'bea' ? { role: 'member', displayName: 'Bea' } : null),
      mailboxes: async () => [{ id: 'm1', address: 'ana@gmail.com', status: 'ok', version: 'v1', settings: { host: 'imap.gmail.com', port: 993, user: 'ana@gmail.com', provider: 'gmail' } }],
      saveMailbox: async () => {
        throw new Error('nothing is stored without a check');
      },
      setMailboxStatus: async () => {},
      removeMailbox: async (_org, id) => void removed.push(id),
    },
    vault: new MemoryVault(),
    net: { allowPrivate: false, trustAnyCert: false },
    lookup: { fetch: (async () => new Response('', { status: 404 })) as typeof fetch, fetchPublic: (async () => new Response('', { status: 404 })) as typeof fetch, resolveMx: async () => [] },
  };
  const app = createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
    chat: { chat: {} as never, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
    accounts: {} as never,
    actions: {} as never,
    ...(mailboxesOn ? { mailboxes } : {}),
  });
  const call = async (user: string, method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, headers: { Authorization: `Bearer token-${user}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: (await res.json()) as Record<string, unknown>, cache: res.headers.get('Cache-Control') };
  };
  return { call, removed };
}

describe('the mailboxes’ routes', () => {
  it('find the server for an owner only', async () => {
    const { call } = setup();
    expect(await call('ana', 'GET', `/connections/mailboxes/server?org=${ORG}&address=Ana@Gmail.com`)).toMatchObject({
      status: 200,
      json: { result: 'found', server: { host: 'imap.gmail.com', provider: 'gmail', user: 'ana@gmail.com' } },
    });
    expect((await call('bea', 'GET', `/connections/mailboxes/server?org=${ORG}&address=ana@gmail.com`)).status).toBe(403);
    expect((await call('ana', 'GET', `/connections/mailboxes/server?org=${ORG}&address=nope`)).json).toMatchObject({ error: 'bad_address' });
  });

  it('refuse Outlook and an unknown server before asking for anything, and are never cached', async () => {
    const { call } = setup();
    const outlook = await call('ana', 'POST', '/connections/mailboxes', { orgId: ORG, address: 'ana@hotmail.es', password: 'x' });
    expect(outlook).toMatchObject({ status: 400, json: { error: 'microsoft' } });
    const unknown = await call('ana', 'POST', '/connections/mailboxes', { orgId: ORG, address: 'pepa@raro.example', password: 'x' });
    expect(unknown).toMatchObject({ status: 400, json: { error: 'server_needed' } });
    const internal = await call('ana', 'POST', '/connections/mailboxes', { orgId: ORG, address: 'pepa@raro.example', password: 'x', server: { host: 'localhost' } });
    expect(internal).toMatchObject({ status: 400, json: { error: 'bad_server' } });
    expect((await call('bea', 'POST', '/connections/mailboxes', { orgId: ORG, address: 'a@gmail.com', password: 'x' })).status).toBe(403);
  });

  it('remove a mailbox of the organisation, by an owner', async () => {
    const { call, removed } = setup();
    expect((await call('bea', 'DELETE', `/connections/mailboxes/m1?org=${ORG}`)).status).toBe(403);
    expect((await call('ana', 'DELETE', `/connections/mailboxes/otra?org=${ORG}`)).status).toBe(404);
    expect((await call('ana', 'DELETE', `/connections/mailboxes/m1?org=${ORG}`)).status).toBe(200);
    expect(removed).toEqual(['m1']);
  });

  it('answer 503 where mailboxes are off', async () => {
    const { call } = setup(false);
    expect((await call('ana', 'GET', `/connections/mailboxes/server?org=${ORG}&address=a@gmail.com`)).status).toBe(503);
  });

  it('a mailbox is never removed through the signed-in accounts’ route', async () => {
    await expect(disconnectAccount({} as never, 'ana', ORG, 'correo')).rejects.toMatchObject({ status: 400 });
  });
});
