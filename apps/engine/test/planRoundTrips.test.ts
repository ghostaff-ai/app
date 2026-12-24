import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { forgejoRepo } from '../src/forgejo';
import { gitBlobSha } from '../src/memory';
import { type PersonAuthor, updateTask } from '../src/plan';
import { githubRepo, type RecordRepo } from '../src/recordSync';
import { supabaseRecordStore } from '../src/recordStore';

// How many calls one change to the plan waits for in a row, on each host: the wait a person feels when they move a
// task. Through the real clients and the real store over a fake network, so a call added back fails here.

const ORG = '10000000-0000-0000-0000-000000000001';
const ANA: PersonAuthor = { orgId: ORG, userId: 'u-ana', name: 'Ana', mayGive: async () => true };
const UNO = 'plan/tareas/uno.yaml';
const OTRA = 'plan/tareas/otra.yaml';
const task = (title: string) => `titulo: ${title}\nestado: por-hacer\n`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** A network that answers together everything asked at the same time: `rounds` counts the calls in a row. */
function network(answer: (method: string, url: URL, body: any) => Response) {
  const net = { rounds: 0, calls: [] as string[] };
  let waiting: Array<() => void> = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    net.calls.push(`${method} ${url.pathname}`);
    if (!waiting.length) {
      setTimeout(() => {
        net.rounds++;
        const now = waiting;
        waiting = [];
        for (const go of now) go();
      }, 10);
    }
    await new Promise<void>((go) => waiting.push(go));
    return answer(method, url, init?.body ? JSON.parse(String(init.body)) : undefined);
  }) as typeof fetch;
  return { net, f };
}

/** One record on either host, and the plan's tables. `during` runs as a call is answered, for someone else's write. */
function world(host: 'github' | 'forgejo', during: (call: string, w: { files: Record<string, string>; push: () => void }) => void = () => {}) {
  const files: Record<string, string> = { [UNO]: task('Uno'), [OTRA]: task('Otra') };
  let head = 0;
  const at = new Map<string, Record<string, string>>([['h0', { ...files }]]);
  const push = () => void at.set(`h${++head}`, { ...files });
  const blobs = new Map<string, string>();
  const rows = new Map<string, any>(Object.entries(files).map(([p, c]) => [p, { record_id: p.slice(12, -5), sha: gitBlobSha(c), title: 'before', agent_id: null, person_id: null, source_repo: null }]));
  let pending: { tree: Record<string, string>; parent: string } | null = null;

  const onHost = (method: string, path: string, url: URL, body: any): Response => {
    if (method === 'GET') {
      if (path === '') return json({ default_branch: 'main' });
      if (path === '/git/ref/heads/main') return json({ object: { sha: `h${head}` } });
      if (path === '/branches/main') return json({ commit: { id: `h${head}` } });
      if (path.startsWith('/git/commits/')) return json({ tree: { sha: path.slice(13) } });
      if (path.startsWith('/git/blobs/')) return json({ encoding: 'base64', content: Buffer.from(blobs.get(path.slice(11))!).toString('base64') });
      const tree = at.get(path.startsWith('/git/trees/') ? path.slice(16) : url.searchParams.get('ref')!)!;
      for (const c of Object.values(tree)) blobs.set(gitBlobSha(c), c);
      if (path === '/contents') return json([{ name: 'plan', type: 'dir', sha: `plan-${url.searchParams.get('ref')}` }]);
      if (path.startsWith('/git/trees/plan-')) return json({ truncated: false, tree: Object.entries(tree).map(([p, c]) => ({ path: p.slice(5), type: 'blob', sha: gitBlobSha(c) })) });
      const file = tree[path.slice('/contents/'.length)];
      return file === undefined ? json({}, 404) : json({ type: 'file', name: 'x', sha: gitBlobSha(file) });
    }
    if (path === '/git/trees') {
      pending = { tree: Object.fromEntries(body.tree.map((e: any) => [e.path, e.content])), parent: body.base_tree };
      return json({ sha: 'tree' });
    }
    if (path === '/git/commits') return json({ sha: `h${head + 1}` });
    if (path === '/git/refs/heads/main') {
      if (pending!.parent !== `h${head}`) return json({}, 422);
      Object.assign(files, pending!.tree);
      push();
      return json({});
    }
    if (path === '/contents') {
      for (const op of body.files) {
        if (op.sha !== gitBlobSha(files[op.path]!)) return json({}, 409);
        files[op.path] = Buffer.from(op.content, 'base64').toString();
      }
      push();
      return json({ commit: { sha: `h${head}` } }, 201);
    }
    return json({ message: `unexpected ${method} ${path}` }, 500);
  };
  const onDb = (method: string, table: string, body: any): Response => {
    if (method === 'GET') return json(table === 'plan_tasks' ? [...rows.values()] : []);
    if (method !== 'POST') return json({ message: `unexpected ${method} ${table}` }, 500);
    for (const r of body) rows.set(`plan/tareas/${r.record_id}.yaml`, r);
    return new Response(null, { status: 201 });
  };

  const { net, f } = network((method, url, body) => {
    const db = url.hostname === 'db.test';
    const path = db ? url.pathname.replace('/rest/v1/', '') : url.pathname.replace(/^(\/api\/v1)?\/repos\/o\/r/, '');
    during(`${method} ${path}`, { files, push });
    return db ? onDb(method, path, body) : onHost(method, path, url, body);
  });
  const repo: RecordRepo = host === 'github' ? githubRepo('o/r', 'tok', f) : forgejoRepo({ url: 'http://forgejo.test', adminToken: 't', adminUser: 'ghostaff' }, 'o/r', f);
  const store = supabaseRecordStore(createClient('http://db.test', 'key', { global: { fetch: f }, auth: { persistSession: false } }));
  return { net, repo, deps: { store }, files, title: (p: string) => rows.get(p)?.title };
}

describe('a change to the plan, in calls one after another', () => {
  // The head and who is there; the file; the commit; the plan as committed beside its rows; who is there; the rows; the head again.
  for (const [host, rounds] of [['github', 13], ['forgejo', 11]] as const) {
    it(`waits for ${rounds} on ${host}, and downloads nothing it has just written`, async () => {
      const w = world(host);
      await updateTask(w.deps, w.repo, ANA, 'uno', { title: 'Dos' });
      expect(w.title(UNO)).toBe('Dos');
      expect(w.net.calls.filter((c) => c.includes('/git/blobs/'))).toHaveLength(1);
      expect(w.net.calls.filter((c) => /\/repos\/o\/r$/.test(c))).toHaveLength(1);
      expect(w.net.rounds).toBe(rounds);
    });

    it(`ends on the newest plan on ${host} when someone writes between the commit and its projection`, async () => {
      let once = true;
      const w = world(host, (call, r) => {
        // Beside this write's rows being saved: it read the plan before.
        if (call !== 'POST plan_tasks' || !once) return;
        once = false;
        r.files[UNO] = task('Tres');
        r.files[OTRA] = task('Otra de alguien');
        r.push();
      });
      await updateTask(w.deps, w.repo, ANA, 'uno', { title: 'Dos' });
      expect(once).toBe(false);
      expect(w.title(UNO)).toBe('Tres');
      expect(w.title(OTRA)).toBe('Otra de alguien');
    });
  }

  it('projects what landed under it on forgejo, where a commit may land over a newer head', async () => {
    const w = world('forgejo', (call, r) => {
      if (call !== 'POST /contents') return;
      r.files[OTRA] = task('Otra de alguien');
      r.push();
    });
    await updateTask(w.deps, w.repo, ANA, 'uno', { title: 'Dos' });
    expect([w.title(UNO), w.title(OTRA)]).toEqual(['Dos', 'Otra de alguien']);
    // Its own text is known; the other's is downloaded.
    expect(w.net.calls.filter((c) => c.includes('/git/blobs/'))).toHaveLength(2);
    expect(w.net.calls.filter((c) => c.endsWith('/branches/main'))).toHaveLength(2);
  });

  it('refuses the change, and nothing else breaks, when the agents can’t be read', async () => {
    const w = world('github');
    const store = { ...w.deps.store, agents: async () => Promise.reject(new Error('db down')) };
    await expect(updateTask({ store }, w.repo, ANA, 'uno', { title: 'Dos' })).rejects.toThrow('db down');
    // The record fails first: the agents' own failure is nobody's to handle.
    const gone = { ...w.repo, head: async () => Promise.reject(new Error('host down')) } as RecordRepo;
    await expect(updateTask({ store }, gone, ANA, 'uno', { title: 'Dos' })).rejects.toThrow('host down');
    expect(w.files[UNO]).toBe(task('Uno'));
  });
});
