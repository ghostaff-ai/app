// Every push to a record is seen at once (docs/plans/ongoing/every-agent-answers-in-chat.md, decision 6): the
// record's host calls the engine on each push, and the engine syncs that organisation. The 5-minute tick stays
// only to catch up after a missed call.
//
// - The host's call (`POST /records/push/:host`) is checked against the environment's webhook secret: GitHub's
//   `X-Hub-Signature-256`, Forgejo's `X-Forgejo-Signature`, both an HMAC-SHA256 of the body. The pushed repo
//   names the organisation; a repo that is no organisation's record, or a push to another branch, is ignored.
// - It answers in milliseconds: the sync goes on a Cloud Tasks queue, which calls `POST /records/sync` with the
//   engine's own ID token. Cloud Run gives an instance CPU only while it serves a request, and a sync takes longer
//   than GitHub (10 s) or Forgejo (5 s) waits. A task is named by the organisation and the pushed commit, so a
//   delivery the host repeats syncs once.
// - A person's answer to a decision goes on the same queue (`POST /decisions/:id/answered`, answerGiven), for when it
//   can no longer be taken back. Whichever queued sync writes an answer into the record, the request goes on to wake
//   the agent that asked (decisionWakes.ts, runner.ts startAnswered); each answer is claimed once, so the tick doing
//   the same never wakes it twice.
// - Each environment's engine sets the hook on every record it syncs, on the tick (`ensurePushHooks`): on Forgejo
//   as the record store's admin, on GitHub through our App's installation (the «Webhooks» permission). Its URL
//   carries a fingerprint of the secret, so a new secret rewrites the hooks on the next tick; a host never shows a
//   hook's secret back.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { HAND_OVER_SECONDS } from '@ghostaff/shared/record';
import type { ForgejoAdmin } from './forgejo';
import type { CallerFromToken } from './googleCaller';
import { type FreshRepoToken, GITHUB_API, githubHeaders } from './githubApp';
import { log } from './log';
import type { RecordOrg, RecordSyncStore } from './recordSync';
import type { GoogleRequest } from './transcribe';

type Fetch = typeof fetch;

/** The hosts a record lives on, as their webhooks' routes name them. */
export type PushHost = 'github' | 'forgejo';
export const PUSH_HOSTS: readonly PushHost[] = ['github', 'forgejo'];
/** The host's name in `organizations.record_host`. */
const RECORD_HOST: Record<PushHost, RecordOrg['host']> = { github: 'github', forgejo: 'ghostaff' };

/** A push's body is small (GitHub details 20 commits at most); anything bigger is no push of ours. */
export const MAX_PUSH_BODY = 5 * 1024 * 1024;

/** The fingerprint of the secret in the hook's URL: enough to tell secrets apart, nothing to guess it from. */
const fingerprint = (secret: string) => createHash('sha256').update(`record-push:${secret}`).digest('hex').slice(0, 12);

/** Where this environment's engine is called on a push to a record on `host`. */
export const pushHookUrl = (publicUrl: string, host: PushHost, secret: string) =>
  `${publicUrl.replace(/\/+$/, '')}/records/push/${host}?v=${fingerprint(secret)}`;

/** The hook's URL without the fingerprint: how the engine knows its own hook among a repo's others. */
const pushHookBase = (publicUrl: string, host: PushHost) => `${publicUrl.replace(/\/+$/, '')}/records/push/${host}`;

/** Whether `body` was signed with `secret`, as the host's header says. */
export function signedBy(host: PushHost, secret: string, body: string, headers: (name: string) => string | undefined): boolean {
  const raw = host === 'github' ? headers('x-hub-signature-256')?.replace(/^sha256=/, '') : headers('x-forgejo-signature');
  if (!raw || !/^[0-9a-f]{64}$/i.test(raw)) return false;
  const want = createHmac('sha256', secret).update(body, 'utf8').digest();
  return timingSafeEqual(want, Buffer.from(raw, 'hex'));
}

/** Where the sync of a pushed organisation goes, to run in a request of its own. */
export interface SyncQueue {
  /** Queues one sync of the organisation for this pushed commit; a second call with the same commit adds nothing. */
  enqueue(orgId: string, commit: string): Promise<void>;
  /** Queues one sync of the organisation soon after `due`; answers given within a few seconds share it. */
  enqueueAt(orgId: string, due: Date): Promise<void>;
}

/** Answers due within the same stretch become one sync, at its end. */
const ANSWERS_TOGETHER_MS = 10_000;
/** The most Cloud Tasks waits for a request, as long as Cloud Run lets it run: a wake is a whole turn of the agent. */
const DISPATCH_DEADLINE = '900s';

/**
 * The Cloud Tasks queue (`projects/<p>/locations/<r>/queues/<q>`, scripts/deploy-engine.sh) that calls `POST /records/sync` as the engine's own service
 * account, the audience being the engine's public URL, as the scheduler's tick does.
 */
export function cloudTasksQueue(
  cfg: { queue: string; publicUrl: string; serviceAccount: string },
  request: GoogleRequest,
): SyncQueue {
  const queue = cfg.queue;
  if (!/^projects\/[^/]+\/locations\/[^/]+\/queues\/[^/]+$/.test(queue)) throw new Error(`not a Cloud Tasks queue: ${queue}`);
  const base = cfg.publicUrl.replace(/\/+$/, '');
  /** One task per organisation and `key`: a second one finds it there (409) and adds none. */
  const add = async (orgId: string, key: string, at?: Date) => {
    const name = `${queue}/tasks/sync-${createHash('sha256').update(`${orgId}:${key}`).digest('hex').slice(0, 40)}`;
    const res = await request(`https://cloudtasks.googleapis.com/v2/${queue}/tasks`, {
      task: {
        name,
        ...(at ? { scheduleTime: at.toISOString() } : {}),
        dispatchDeadline: DISPATCH_DEADLINE,
        httpRequest: {
          httpMethod: 'POST',
          url: `${base}/records/sync`,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify({ orgId }), 'utf8').toString('base64'),
          oidcToken: { serviceAccountEmail: cfg.serviceAccount, audience: base },
        },
      },
    });
    if (res.status === 409 || (res.status >= 200 && res.status < 300)) return;
    throw new Error(`Cloud Tasks refused the sync of ${orgId}: ${res.status}`);
  };
  return {
    // The host repeating a delivery names the same commit.
    enqueue: (orgId, commit) => add(orgId, commit),
    // At the end of the stretch `due` falls in, so every answer that shares the task is due by then.
    enqueueAt(orgId, due) {
      const at = new Date(Math.ceil(due.getTime() / ANSWERS_TOGETHER_MS) * ANSWERS_TOGETHER_MS);
      return add(orgId, `answers:${at.toISOString()}`, at);
    },
  };
}

/** Without a queue (a local engine, whose CPU is never taken away): the sync, in the host's request. */
export const inlineQueue = (sync: (orgId: string) => Promise<void>): SyncQueue => ({
  enqueue: (orgId) => sync(orgId),
  async enqueueAt(orgId, due) {
    setTimeout(() => {
      sync(orgId).catch((e: unknown) => log.error('engine.record.sync.inline.failed', { orgId, error: e }));
    }, Math.max(0, due.getTime() - Date.now()));
  },
});

/** The organisations a push may sync. */
export interface RecordPushStore {
  /** The organisations whose record is this repo on this host, the repo's name in any case. */
  orgsOfRecord(host: RecordOrg['host'], repo: string): Promise<RecordOrg[]>;
  orgWithRecord(orgId: string): Promise<RecordOrg | null>;
  /** The answer this person gave in the app to this decision, still to be written into the record; null when there is none. */
  givenAnswer(userId: string, decisionId: string): Promise<{ orgId: string; answeredAt: string } | null>;
}

export interface RecordPushDeps {
  /** The environment's webhook secret; null turns pushes off (the tick still syncs). */
  secret: string | null;
  store: RecordPushStore;
  /** Whether this engine reaches the organisation's record (recordSync.ts canReach). */
  reaches(org: RecordOrg): boolean;
  queue: SyncQueue;
  /** One organisation's sync, as the tick runs it; false when it failed, so the queue tries again. */
  sync(org: RecordOrg): Promise<boolean>;
  /** Wakes the agents of this organisation whose decisions' answers are in the record now. */
  wake(orgId: string): Promise<void>;
  /** Who may call `/records/sync`: the engine's own service account, as Cloud Tasks presents its ID token. */
  callers: { fromToken: CallerFromToken; audience: string; allowed: string[] };
}

export type PushAnswer = { status: 200 | 202 | 400 | 401 | 503; body: Record<string, unknown> };

/** A push from `host`, whose `body` is the raw request body: checked, mapped to its organisations and queued. */
export async function receivePush(deps: RecordPushDeps, host: PushHost, headers: (name: string) => string | undefined, body: string): Promise<PushAnswer> {
  if (!deps.secret) return { status: 503, body: { error: 'pushes are off' } };
  if (!signedBy(host, deps.secret, body, headers)) return { status: 401, body: { error: 'bad signature' } };
  // Forgejo also sends X-GitHub-Event, so one header serves both hosts.
  const event = headers(host === 'forgejo' ? 'x-forgejo-event' : 'x-github-event');
  if (event === 'ping') return { status: 200, body: { ok: true } };
  if (event !== 'push') return { status: 202, body: { ignored: `event ${event ?? 'none'}` } };
  let push: { ref?: unknown; after?: unknown; repository?: { full_name?: unknown; default_branch?: unknown } };
  try {
    push = JSON.parse(body);
  } catch {
    return { status: 400, body: { error: 'not JSON' } };
  }
  const repo = push.repository?.full_name;
  const branch = push.repository?.default_branch;
  const after = push.after;
  if (typeof repo !== 'string' || typeof branch !== 'string' || typeof push.ref !== 'string' || typeof after !== 'string') {
    return { status: 400, body: { error: 'not a push' } };
  }
  // The sync reads the default branch only: a push elsewhere (a person's branch) changes nothing it reads.
  if (push.ref !== `refs/heads/${branch}`) return { status: 202, body: { ignored: 'not the default branch' } };
  if (/^0+$/.test(after)) return { status: 202, body: { ignored: 'branch deleted' } };
  const orgs = (await deps.store.orgsOfRecord(RECORD_HOST[host], repo)).filter((o) => deps.reaches(o));
  if (!orgs.length) {
    log.info('engine.record.push.ignored', { host, repo, reason: 'no organisation has this record' });
    return { status: 202, body: { ignored: 'no organisation has this record' } };
  }
  try {
    for (const org of orgs) await deps.queue.enqueue(org.id, after);
  } catch (e) {
    log.error('engine.record.push.queue.failed', { host, repo, error: e });
    return { status: 503, body: { error: 'not queued' } };
  }
  log.info('engine.record.push.queued', { host, repo, commit: after, orgs: orgs.map((o) => o.slug) });
  return { status: 202, body: { queued: orgs.length } };
}

/**
 * A person has just answered a decision: a sync of its organisation for when the answer can no longer be taken back.
 * Taken back meanwhile, that sync finds nothing to write. `queued` is false when there is nothing of theirs to hand over.
 */
export async function answerGiven(deps: RecordPushDeps, userId: string, decisionId: string, now = new Date()): Promise<{ queued: boolean }> {
  const given = await deps.store.givenAnswer(userId, decisionId);
  if (!given) return { queued: false };
  const org = await deps.store.orgWithRecord(given.orgId);
  if (!org || !deps.reaches(org)) return { queued: false };
  const due = Math.max(now.getTime(), Date.parse(given.answeredAt) + HAND_OVER_SECONDS * 1000);
  await deps.queue.enqueueAt(org.id, new Date(due));
  log.info('engine.decision.answer.queued', { orgId: org.id, decisionId });
  return { queued: true };
}

/** The queue's call: that organisation synced, and the agents whose answers are in woken. 500 when the sync failed, so Cloud Tasks tries again. */
export async function syncPushed(deps: RecordPushDeps, body: unknown): Promise<{ status: 200 | 400 | 500; body: Record<string, unknown> }> {
  const orgId = (body as { orgId?: unknown } | null)?.orgId;
  if (typeof orgId !== 'string' || !orgId) return { status: 400, body: { error: 'orgId' } };
  const org = await deps.store.orgWithRecord(orgId);
  // Its record gone or out of reach since the push: nothing to sync, and nothing to try again.
  if (!org || !deps.reaches(org)) return { status: 200, body: { ignored: 'no record this engine reaches' } };
  if (!(await deps.sync(org))) return { status: 500, body: { ok: false } };
  // The sync is done: a wake that fails waits for the tick, never for the queue to sync again.
  await deps.wake(org.id).catch((e: unknown) => log.error('engine.record.sync.wake.failed', { orgId: org.id, error: e }));
  return { status: 200, body: { ok: true } };
}

/** A repo's webhooks as the engine needs them on either host. */
export interface HookApi {
  list(): Promise<{ id: number; url: string }[]>;
  create(url: string, secret: string): Promise<void>;
  update(id: number, url: string, secret: string): Promise<void>;
}

/**
 * The repo's push hook to this engine, at `url` with `secret`: made when missing, rewritten when its URL is not
 * this one (another secret), left alone otherwise. Hooks to other engines (another environment) are not touched.
 * Returns what it did.
 */
export async function ensureHook(api: HookApi, base: string, url: string, secret: string): Promise<'made' | 'updated' | 'there'> {
  const ours = (await api.list()).filter((h) => h.url === base || h.url.startsWith(`${base}?`));
  const exact = ours.find((h) => h.url === url);
  if (exact) return 'there';
  if (ours[0]) {
    await api.update(ours[0].id, url, secret);
    return 'updated';
  }
  await api.create(url, secret);
  return 'made';
}

/** The record's webhooks on GitHub, with an installation token that may manage them (the App's «Webhooks» permission). */
export function githubHooks(repo: string, token: string, f: Fetch = fetch): HookApi {
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await f(`${GITHUB_API}/repos/${repo}/hooks${path}`, {
      method,
      headers: { ...githubHeaders(token), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub ${res.status} on ${method} ${repo} hooks`);
    return (await res.json()) as T;
  };
  const config = (url: string, secret: string) => ({ url, content_type: 'json', secret, insecure_ssl: '0' });
  return {
    async list() {
      return (await call<Array<{ id: number; config?: { url?: string } }>>('GET', '?per_page=100')).map((h) => ({ id: h.id, url: h.config?.url ?? '' }));
    },
    async create(url, secret) {
      await call('POST', '', { name: 'web', active: true, events: ['push'], config: config(url, secret) });
    },
    async update(id, url, secret) {
      await call('PATCH', `/${id}`, { active: true, events: ['push'], config: config(url, secret) });
    },
  };
}

export interface PushHookDeps {
  store: Pick<RecordSyncStore, 'orgsWithRecord'>;
  secret: string;
  publicUrl: string;
  /** Our record store's admin; null when this environment has none. */
  forgejo: Pick<ForgejoAdmin, 'webhooks'> | null;
  /** GitHub installation tokens; null when the App is not configured. */
  githubToken: FreshRepoToken | null;
  fetch?: Fetch;
}

/**
 * The tick's step: every record this engine reaches has its push hook to it, newly made records included (the
 * records step runs first). One line per change or failure; a failure never stops the other organisations.
 */
export async function ensurePushHooks(deps: PushHookDeps): Promise<string[]> {
  const out: string[] = [];
  for (const org of await deps.store.orgsWithRecord()) {
    const host: PushHost = org.host === 'github' ? 'github' : 'forgejo';
    try {
      let api: HookApi;
      if (org.host === 'github') {
        if (!deps.githubToken) continue;
        api = githubHooks(org.repo, (await deps.githubToken(org.installation, org.repo, 'hooks')).token, deps.fetch);
      } else {
        if (!deps.forgejo) continue;
        api = deps.forgejo.webhooks(org.repo);
      }
      const did = await ensureHook(api, pushHookBase(deps.publicUrl, host), pushHookUrl(deps.publicUrl, host, deps.secret), deps.secret);
      if (did !== 'there') out.push(`${org.slug}: push hook ${did}`);
    } catch (e) {
      out.push(`${org.slug}: push hook not set: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}
