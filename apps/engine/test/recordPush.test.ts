import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import {
  cloudTasksQueue,
  ensureHook,
  ensurePushHooks,
  type HookApi,
  inlineQueue,
  pushHookUrl,
  type RecordPushDeps,
  type SyncQueue,
} from '../src/recordPush';
import type { RecordOrg } from '../src/recordSync';
import { MemoryVault } from '../src/vault';

const SECRET = 'the-environment-secret';
const ENGINE = 'https://engine-1.europe-west1.run.app';
const ENGINE_SA = 'engine@ghostaff-beta.iam.gserviceaccount.com';

const ordago: RecordOrg = { id: 'org-ordago', slug: 'ordago', repo: 'ordago-app/business', host: 'github', installation: 7 };
const pepe: RecordOrg = { id: 'org-pepe', slug: 'pepe', repo: 'records/org-pepe', host: 'ghostaff' };
const ana: RecordOrg = { id: 'org-ana', slug: 'ana', repo: 'records/org-ana', host: 'ghostaff' };
const ORGS = [ordago, pepe, ana];

const store = {
  async orgsOfRecord(host: RecordOrg['host'], repo: string) {
    return ORGS.filter((o) => o.host === host && o.repo.toLowerCase() === repo.toLowerCase());
  },
  async orgWithRecord(orgId: string) {
    return ORGS.find((o) => o.id === orgId) ?? null;
  },
  async givenAnswer() {
    return null;
  },
};

function pushDeps(over: Partial<RecordPushDeps> = {}) {
  const queued: Array<{ orgId: string; commit: string }> = [];
  const queuedAt: Array<{ orgId: string; due: string }> = [];
  const synced: string[] = [];
  const woken: string[] = [];
  const queue: SyncQueue = {
    enqueue: async (orgId, commit) => void queued.push({ orgId, commit }),
    enqueueAt: async (orgId, due) => void queuedAt.push({ orgId, due: due.toISOString() }),
  };
  const deps: RecordPushDeps = {
    secret: SECRET,
    store,
    reaches: () => true,
    queue,
    sync: async (org) => {
      synced.push(org.id);
      return true;
    },
    wake: async (orgId) => void woken.push(orgId),
    callers: { fromToken: async (t) => (t === 'engine-id-token' ? ENGINE_SA : t === 'someone-else' ? 'other@x.iam.gserviceaccount.com' : null), audience: ENGINE, allowed: [ENGINE_SA] },
    ...over,
  };
  return { deps, queued, queuedAt, synced, woken };
}

const appWith = (recordPush: RecordPushDeps) =>
  createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => (t === 'ana-token' ? 'ana' : null),
    chat: {} as never,
    accounts: { publicUrl: ENGINE } as never,
    actions: {} as never,
    recordPush,
  });

const pushBody = (repo: string, a: { ref?: string; branch?: string; after?: string } = {}) =>
  JSON.stringify({
    ref: a.ref ?? 'refs/heads/main',
    before: '1'.repeat(40),
    after: a.after ?? 'a'.repeat(40),
    repository: { full_name: repo, default_branch: a.branch ?? 'main' },
    commits: [],
  });

const sign = (body: string, secret = SECRET) => createHmac('sha256', secret).update(body).digest('hex');

/** A push as each host sends it: GitHub signs in X-Hub-Signature-256, Forgejo in X-Forgejo-Signature (and also sends X-GitHub-Event). */
function post(app: ReturnType<typeof appWith>, host: 'github' | 'forgejo', body: string, a: { signature?: string | null; event?: string } = {}) {
  const sig = a.signature === undefined ? sign(body) : a.signature;
  const event = a.event ?? 'push';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (host === 'github') {
    headers['X-GitHub-Event'] = event;
    if (sig !== null) headers['X-Hub-Signature-256'] = `sha256=${sig}`;
  } else {
    headers['X-Forgejo-Event'] = event;
    headers['X-GitHub-Event'] = event;
    if (sig !== null) headers['X-Forgejo-Signature'] = sig;
  }
  return app.request(`/records/push/${host}?v=abc`, { method: 'POST', headers, body });
}

describe('a push to a record', () => {
  it('a valid push on GitHub queues that organisation alone, with the pushed commit', async () => {
    const { deps, queued } = pushDeps();
    const res = await post(appWith(deps), 'github', pushBody('ordago-app/business', { after: 'b'.repeat(40) }));
    expect(res.status).toBe(202);
    expect(queued).toEqual([{ orgId: 'org-ordago', commit: 'b'.repeat(40) }]);
  });

  it('a valid push on Forgejo queues that organisation alone, never another of the same host', async () => {
    const { deps, queued } = pushDeps();
    const res = await post(appWith(deps), 'forgejo', pushBody('records/org-pepe'));
    expect(res.status).toBe(202);
    expect(queued.map((q) => q.orgId)).toEqual(['org-pepe']);
  });

  it('the repo is matched on its host only: a GitHub push naming a Forgejo record syncs nothing', async () => {
    const { deps, queued } = pushDeps();
    const res = await post(appWith(deps), 'github', pushBody('records/org-pepe'));
    expect(res.status).toBe(202);
    expect(queued).toEqual([]);
  });

  it('a GitHub repo name in another case is the same repo', async () => {
    const { deps, queued } = pushDeps();
    await post(appWith(deps), 'github', pushBody('Ordago-App/Business'));
    expect(queued.map((q) => q.orgId)).toEqual(['org-ordago']);
  });

  it('a missing signature is refused and queues nothing', async () => {
    const { deps, queued } = pushDeps();
    for (const host of ['github', 'forgejo'] as const) {
      const res = await post(appWith(deps), host, pushBody(host === 'github' ? 'ordago-app/business' : 'records/org-pepe'), { signature: null });
      expect(res.status).toBe(401);
    }
    expect(queued).toEqual([]);
  });

  it('a signature made with another secret, or of another body, is refused', async () => {
    const { deps, queued } = pushDeps();
    const body = pushBody('ordago-app/business');
    expect((await post(appWith(deps), 'github', body, { signature: sign(body, 'another-secret') })).status).toBe(401);
    expect((await post(appWith(deps), 'github', body, { signature: sign(pushBody('records/org-ana')) })).status).toBe(401);
    expect((await post(appWith(deps), 'forgejo', body, { signature: 'zz' })).status).toBe(401);
    expect(queued).toEqual([]);
  });

  it('a host signs its own way: a GitHub signature does not pass on the Forgejo route', async () => {
    const { deps, queued } = pushDeps();
    const body = pushBody('records/org-pepe');
    const res = await appWith(deps).request('/records/push/forgejo', {
      method: 'POST',
      headers: { 'X-Forgejo-Event': 'push', 'X-Hub-Signature-256': `sha256=${sign(body)}` },
      body,
    });
    expect(res.status).toBe(401);
    expect(queued).toEqual([]);
  });

  it('a repo that is no organisation\'s record is ignored', async () => {
    const { deps, queued } = pushDeps();
    const res = await post(appWith(deps), 'github', pushBody('someone/else'));
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ignored: 'no organisation has this record' });
    expect(queued).toEqual([]);
  });

  it('a record this engine does not reach is ignored', async () => {
    const { deps, queued } = pushDeps({ reaches: (o) => o.host !== 'github' });
    await post(appWith(deps), 'github', pushBody('ordago-app/business'));
    expect(queued).toEqual([]);
  });

  it('a push to another branch, or deleting a branch, syncs nothing', async () => {
    const { deps, queued } = pushDeps();
    const app = appWith(deps);
    expect((await post(app, 'github', pushBody('ordago-app/business', { ref: 'refs/heads/claude/x' }))).status).toBe(202);
    expect((await post(app, 'github', pushBody('ordago-app/business', { after: '0'.repeat(40) }))).status).toBe(202);
    expect(queued).toEqual([]);
  });

  it('the host\'s ping answers 200; other events are ignored', async () => {
    const { deps, queued } = pushDeps();
    const app = appWith(deps);
    const ping = JSON.stringify({ zen: 'x', hook_id: 1 });
    expect((await post(app, 'github', ping, { event: 'ping' })).status).toBe(200);
    expect((await post(app, 'github', pushBody('ordago-app/business'), { event: 'issues' })).status).toBe(202);
    expect(queued).toEqual([]);
  });

  it('a host the engine does not know, or pushes turned off, is not served', async () => {
    const { deps } = pushDeps();
    expect((await appWith(deps).request('/records/push/gitlab', { method: 'POST', body: '{}' })).status).toBe(404);
    const off = pushDeps({ secret: null }).deps;
    expect((await post(appWith(off), 'github', pushBody('ordago-app/business'))).status).toBe(503);
  });

  it('the queue failing answers 503, so the host shows the delivery failed', async () => {
    const { deps } = pushDeps({ queue: { enqueue: async () => Promise.reject(new Error('down')), enqueueAt: async () => {} } });
    expect((await post(appWith(deps), 'github', pushBody('ordago-app/business'))).status).toBe(503);
  });

  it('with no queue (a local engine), the push syncs its organisation and no other', async () => {
    const synced: string[] = [];
    const { deps } = pushDeps({
      queue: inlineQueue(async (orgId) => void synced.push(orgId)),
    });
    await post(appWith(deps), 'forgejo', pushBody('records/org-ana'));
    expect(synced).toEqual(['org-ana']);
  });
});

describe('the queue\'s call, /records/sync', () => {
  const call = (app: ReturnType<typeof appWith>, token: string | null, body: unknown) =>
    app.request('/records/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });

  it('syncs the organisation it names, and only it', async () => {
    const { deps, synced } = pushDeps();
    const res = await call(appWith(deps), 'engine-id-token', { orgId: 'org-pepe' });
    expect(res.status).toBe(200);
    expect(synced).toEqual(['org-pepe']);
  });

  it('is refused without the engine\'s own ID token', async () => {
    const { deps, synced } = pushDeps();
    expect((await call(appWith(deps), null, { orgId: 'org-pepe' })).status).toBe(401);
    expect((await call(appWith(deps), 'someone-else', { orgId: 'org-pepe' })).status).toBe(401);
    expect((await call(appWith(deps), 'forged', { orgId: 'org-pepe' })).status).toBe(401);
    expect(synced).toEqual([]);
  });

  it('a failed sync answers 500, so Cloud Tasks tries again; an organisation gone answers 200', async () => {
    const { deps } = pushDeps({ sync: async () => false });
    expect((await call(appWith(deps), 'engine-id-token', { orgId: 'org-pepe' })).status).toBe(500);
    expect((await call(appWith(deps), 'engine-id-token', { orgId: 'org-gone' })).status).toBe(200);
    expect((await call(appWith(deps), 'engine-id-token', {})).status).toBe(400);
  });
});

describe('waking whoever waited for an answer the sync wrote', () => {
  const call = (app: ReturnType<typeof appWith>) =>
    app.request('/records/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer engine-id-token' }, body: JSON.stringify({ orgId: 'org-pepe' }) });

  it('comes after the sync, for that organisation alone', async () => {
    const order: string[] = [];
    const { deps } = pushDeps({ sync: async (o) => (order.push(`sync ${o.id}`), true), wake: async (id) => void order.push(`wake ${id}`) });
    expect((await call(appWith(deps))).status).toBe(200);
    expect(order).toEqual(['sync org-pepe', 'wake org-pepe']);
  });

  it('waits when the sync failed: the queue syncs again first', async () => {
    const { deps, woken } = pushDeps({ sync: async () => false });
    expect((await call(appWith(deps))).status).toBe(500);
    expect(woken).toEqual([]);
  });

  it('failing, never makes the queue sync again', async () => {
    const { deps } = pushDeps({ wake: async () => Promise.reject(new Error('down')) });
    expect((await call(appWith(deps))).status).toBe(200);
  });
});

describe('a person has just answered a decision, /decisions/:id/answered', () => {
  const ID = '20000000-0000-4000-8000-000000000001';
  const answered = (answeredAt: string, orgId = 'org-pepe') => {
    const asked: string[] = [];
    const given = { ...store, givenAnswer: async (userId: string, decisionId: string) => (asked.push(`${userId} ${decisionId}`), userId === 'ana' && decisionId === ID ? { orgId, answeredAt } : null) };
    return { given, asked };
  };
  const call = (deps: RecordPushDeps, id = ID, token = 'ana-token') => appWith(deps).request(`/decisions/${id}/answered`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });

  it('queues a sync of its organisation for when it can no longer be taken back', async () => {
    const at = new Date(Date.now() - 1000);
    const { given, asked } = answered(at.toISOString());
    const { deps, queuedAt, synced } = pushDeps({ store: given });
    const res = await call(deps);
    expect(await res.json()).toEqual({ queued: true });
    expect(asked).toEqual([`ana ${ID}`]);
    expect(queuedAt).toEqual([{ orgId: 'org-pepe', due: new Date(at.getTime() + 32_000).toISOString() }]);
    expect(synced).toEqual([]);
  });

  it('an answer given a while ago is due now, not in the past', async () => {
    const { given } = answered('2026-12-01T10:00:00Z');
    const { deps, queuedAt } = pushDeps({ store: given });
    const before = Date.now();
    await call(deps);
    expect(Date.parse(queuedAt[0]!.due)).toBeGreaterThanOrEqual(before);
  });

  it('queues nothing for an answer that is not theirs, taken back, or of a record out of reach', async () => {
    const { given } = answered(new Date().toISOString());
    const { deps, queuedAt } = pushDeps({ store: given });
    expect(await (await call(deps, '20000000-0000-4000-8000-000000000002')).json()).toEqual({ queued: false });
    expect(await (await call({ ...deps, reaches: () => false })).json()).toEqual({ queued: false });
    expect((await call(deps, 'nonsense')).status).toBe(404);
    expect((await call(deps, ID, 'nobody')).status).toBe(401);
    expect(queuedAt).toEqual([]);
  });
});

describe('cloudTasksQueue', () => {
  const queue = 'projects/ghostaff-beta/locations/europe-west1/queues/record-sync';

  it('makes a task that calls /records/sync as the engine, named by the organisation and the commit', async () => {
    const request = vi.fn(async () => ({ status: 200, data: {} }));
    const q = cloudTasksQueue({ queue, publicUrl: `${ENGINE}/`, serviceAccount: ENGINE_SA }, request);
    await q.enqueue('org-pepe', 'c'.repeat(40));
    await q.enqueue('org-pepe', 'c'.repeat(40));
    await q.enqueue('org-pepe', 'd'.repeat(40));
    const calls = request.mock.calls as unknown as Array<[string, { task: { name: string; httpRequest: Record<string, unknown> } }]>;
    expect(calls[0]![0]).toBe(`https://cloudtasks.googleapis.com/v2/${queue}/tasks`);
    const task = calls[0]![1].task;
    expect(task.name.startsWith(`${queue}/tasks/sync-`)).toBe(true);
    expect(task.httpRequest).toMatchObject({ httpMethod: 'POST', url: `${ENGINE}/records/sync`, oidcToken: { serviceAccountEmail: ENGINE_SA, audience: ENGINE } });
    expect(JSON.parse(Buffer.from(task.httpRequest.body as string, 'base64').toString())).toEqual({ orgId: 'org-pepe' });
    expect(calls[1]![1].task.name).toBe(task.name);
    expect(calls[2]![1].task.name).not.toBe(task.name);
  });

  it('answers given within a few seconds share one task, at a time all of them are due', async () => {
    const request = vi.fn(async () => ({ status: 200, data: {} }));
    const q = cloudTasksQueue({ queue, publicUrl: ENGINE, serviceAccount: ENGINE_SA }, request);
    for (const [org, due] of [['org-pepe', '10:00:32.000'], ['org-pepe', '10:00:39.999'], ['org-pepe', '10:00:40.000'], ['org-pepe', '10:00:40.001'], ['org-ana', '10:00:32.000']]) {
      await q.enqueueAt(org!, new Date(`2026-12-24T${due}Z`));
    }
    const tasks = (request.mock.calls as unknown as Array<[string, { task: { name: string; scheduleTime: string } }]>).map((c) => c[1].task);
    expect(tasks.map((t) => t.scheduleTime.slice(11, 19))).toEqual(['10:00:40', '10:00:40', '10:00:40', '10:00:50', '10:00:40']);
    expect(new Set(tasks.slice(0, 3).map((t) => t.name)).size).toBe(1);
    expect(new Set(tasks.map((t) => t.name)).size).toBe(3);
  });

  it('a task already there (the host repeating a delivery) is fine; any other refusal throws', async () => {
    await expect(cloudTasksQueue({ queue, publicUrl: ENGINE, serviceAccount: ENGINE_SA }, async () => ({ status: 409, data: {} })).enqueue('o', 'c')).resolves.toBeUndefined();
    await expect(cloudTasksQueue({ queue, publicUrl: ENGINE, serviceAccount: ENGINE_SA }, async () => ({ status: 403, data: {} })).enqueue('o', 'c')).rejects.toThrow(/403/);
    expect(() => cloudTasksQueue({ queue: 'record-sync', publicUrl: ENGINE, serviceAccount: ENGINE_SA }, async () => ({ status: 200, data: {} }))).toThrow();
  });
});

/** A repo's hooks in memory. */
function fakeHooks(initial: Array<{ id: number; url: string }> = []) {
  const hooks = initial.map((h) => ({ ...h, secret: 'old' }));
  const api: HookApi & { hooks: typeof hooks } = {
    hooks,
    list: async () => hooks.map(({ id, url }) => ({ id, url })),
    create: async (url, secret) => void hooks.push({ id: hooks.length + 100, url, secret }),
    update: async (id, url, secret) => {
      const h = hooks.find((x) => x.id === id)!;
      h.url = url;
      h.secret = secret;
    },
  };
  return api;
}

describe('the push hook on each record', () => {
  const base = `${ENGINE}/records/push/forgejo`;
  const url = pushHookUrl(ENGINE, 'forgejo', SECRET);

  it('is made when missing, left alone when there, rewritten when the secret changed', async () => {
    const api = fakeHooks();
    expect(await ensureHook(api, base, url, SECRET)).toBe('made');
    expect(await ensureHook(api, base, url, SECRET)).toBe('there');
    expect(api.hooks).toHaveLength(1);
    const next = pushHookUrl(ENGINE, 'forgejo', 'a-new-secret');
    expect(next).not.toBe(url);
    expect(await ensureHook(api, base, next, 'a-new-secret')).toBe('updated');
    expect(api.hooks).toEqual([{ id: 100, url: next, secret: 'a-new-secret' }]);
  });

  it('never touches a hook to another environment\'s engine', async () => {
    const other = { id: 1, url: 'https://engine-2.europe-west1.run.app/records/push/github?v=111' };
    const api = fakeHooks([other]);
    expect(await ensureHook(api, `${ENGINE}/records/push/github`, pushHookUrl(ENGINE, 'github', SECRET), SECRET)).toBe('made');
    expect(api.hooks[0]).toMatchObject(other);
    expect(api.hooks).toHaveLength(2);
  });

  it('the tick sets it on every record, through the App on GitHub and as admin on Forgejo; one failing never stops the rest', async () => {
    const forgejo = new Map<string, ReturnType<typeof fakeHooks>>([
      ['records/org-pepe', fakeHooks()],
      ['records/org-ana', fakeHooks()],
    ]);
    const githubToken = vi.fn(async () => Promise.reject(new Error('GitHub refused an installation token for ordago-app/business: 422')));
    const notes = await ensurePushHooks({
      store: { orgsWithRecord: async () => ORGS },
      secret: SECRET,
      publicUrl: ENGINE,
      forgejo: { webhooks: (repo) => forgejo.get(repo)! },
      githubToken,
    });
    expect(githubToken).toHaveBeenCalledWith(7, 'ordago-app/business', 'hooks');
    expect(notes).toEqual(['ordago: push hook not set: GitHub refused an installation token for ordago-app/business: 422', 'pepe: push hook made', 'ana: push hook made']);
    expect(forgejo.get('records/org-pepe')!.hooks[0]!.url).toBe(pushHookUrl(ENGINE, 'forgejo', SECRET));
  });

  it('on GitHub, through the hooks API with the installation token', async () => {
    const calls: Array<{ method: string; url: string; body: unknown }> = [];
    const f = (async (u: string, init: RequestInit) => {
      calls.push({ method: init.method ?? 'GET', url: u, body: init.body ? JSON.parse(init.body as string) : undefined });
      return new Response(init.method === 'GET' ? '[]' : '{}', { status: init.method === 'POST' ? 201 : 200 });
    }) as typeof fetch;
    const notes = await ensurePushHooks({
      store: { orgsWithRecord: async () => [ordago] },
      secret: SECRET,
      publicUrl: ENGINE,
      forgejo: null,
      githubToken: async () => ({ token: 'ghs_x', expiresAt: '' }),
      fetch: f,
    });
    expect(notes).toEqual(['ordago: push hook made']);
    expect(calls[1]).toEqual({
      method: 'POST',
      url: 'https://api.github.com/repos/ordago-app/business/hooks',
      body: { name: 'web', active: true, events: ['push'], config: { url: pushHookUrl(ENGINE, 'github', SECRET), content_type: 'json', secret: SECRET, insecure_ssl: '0' } },
    });
  });
});
