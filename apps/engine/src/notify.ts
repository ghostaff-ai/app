// Push notifications, the engine's side: drain the outbox to the phones, once a
// day queue the one that says what waits and what was news, tell at once of a
// decision due within a day, and queue the engine's notices (something an owner
// has to do: a bank's consent to renew). Only names and counts leave in a payload
// (the agent's, the organisation's, a bank's), never message or card text.

import { AsyncLocalStorage } from 'node:async_hooks';
import { type Db, rowsAs } from '@ghostaff/shared/services';
import { apnsTransport, parseApnsSecret } from './push/apns';
import { fcmTransport } from './push/fcm';
import { byPlatform, type Device, type Outcome, type Push, type PushTransport } from './push/transport';
import { log } from './log';

export interface OutboxRow {
  id: string;
  userId: string;
  orgId: string | null;
  /** `clear` shows nothing: a chat read on one device takes its push off the person's others. */
  kind: 'reply' | 'daily' | 'notice' | 'clear';
  title: string;
  body: string;
  data: Record<string, string>;
  collapseId: string | null;
  attempts: number;
  /** Of a `clear`: the phone the chat was read on, which is not told. */
  fromDevice: string | null;
}

export interface Candidate {
  userId: string;
  timeZone: string;
  /** The hour the person chose for their summary (push_preferences.daily_hour, 9 by default). */
  dailyHour: number;
  orgId: string;
  orgName: string;
  waiting: number;
  /** Messages of the agents the person follows that told nobody (`informa`) and they haven't read since their last summary. */
  news: number;
  /** The agent of all of them, when they are one's (agent-pings.md: «Releaser: 12 novedades»). */
  newsAgent: string | null;
  newsAgentId: string | null;
}

export interface DailyRow {
  userId: string;
  localDay: string;
  orgId: string | null;
  title: string;
  body: string;
  data: Record<string, string>;
}

export interface OutboxStore {
  claim(max: number): Promise<OutboxRow[]>;
  devicesOf(userId: string): Promise<Device[]>;
  finish(id: string, outcome: 'sent' | 'no_device' | 'gave_up', error?: string): Promise<void>;
  /**
   * attempts + 1, and hold the claim from now: `claim_pushes` takes the row
   * again two minutes later, which is the wait before the retry.
   */
  retryLater(id: string, error: string): Promise<void>;
  forgetToken(token: string): Promise<void>;
  dailyCandidates(): Promise<Candidate[]>;
  /** Insert, skipping a person's day that already has its row. */
  queueDaily(rows: DailyRow[]): Promise<void>;
  /** Queues «Te necesita» for each open decision due within a day, once (queue_due_decisions); how many. */
  queueDue(): Promise<number>;
}

/**
 * Something one person has to do in an organisation, told once: `key` names it (`bank-expiry:<id>:<day>`), and the
 * outbox keeps one notice per person and key (migration 20261211100000_push_notices.sql). A tap opens `route`.
 */
export interface Notice {
  userId: string;
  orgId: string;
  title: string;
  body: string;
  route: string;
  /** At most 64 characters: it is also the push's collapse id. */
  key: string;
}

export interface NoticeOutbox {
  /** Queues it unless the person has it already or switched the organisation's pushes off; true when queued now. */
  queueNotice(n: Notice): Promise<boolean>;
}

/** Failures a row may take before it is closed as `gave_up`. */
export const MAX_ATTEMPTS = 5;

const DEFAULT_ZONE = 'Europe/Madrid';
/** How long after the person's hour the summary may still go out: a tick that was missed, or a slow one. */
const DAILY_WINDOW_HOURS = 3;
const UNIQUE_VIOLATION = '23505';
const DRAIN_SOON_MS = 500;
/** The longest a request waits for its pushes; what is still sending then goes on, or the reclaim and the tick retry it. */
const REQUEST_WAIT_MS = 3_000;

export interface DrainResult {
  sent: number;
  skipped: number;
  retried: number;
}

/** An error's message: an `Error`'s, or a Supabase error's (a plain object), never the whole object. */
function messageOf(e: unknown): string {
  if (typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string') return e.message;
  return String(e);
}

// Configuration -----------------------------------------------------------------

/**
 * The transport the environment configures: `APNS_AUTH_KEY` (the secret
 * `{ teamId, keyId, privateKey }`) for iPhones, `FIREBASE_PROJECT` for Android.
 * Neither: `null`, and push is off. Says once which half is off and why.
 */
export function pushFromEnv(env: NodeJS.ProcessEnv): PushTransport | null {
  const apnsSecret = env.APNS_AUTH_KEY?.trim();
  const firebaseProject = env.FIREBASE_PROJECT?.trim();
  if (!apnsSecret && !firebaseProject) {
    log.warn('engine.config.push.off', { reason: 'push off: no APNS_AUTH_KEY and no FIREBASE_PROJECT' });
    return null;
  }

  const apns = apnsSecret ? parseApnsSecret(apnsSecret) : null;
  if (!apnsSecret) log.warn('engine.config.push.ios.off', { reason: 'iOS push off: no APNS_AUTH_KEY' });
  else if (!apns) log.warn('engine.config.push.ios.off', { reason: 'iOS push off: APNS_AUTH_KEY is not JSON {teamId, keyId, privateKey}' });
  if (!firebaseProject) log.warn('engine.config.push.android.off', { reason: 'Android push off: no FIREBASE_PROJECT' });

  if (!apns && !firebaseProject) return null;
  return byPlatform(apns ? apnsTransport(apns) : null, firebaseProject ? fcmTransport(firebaseProject) : null);
}

// Drain -------------------------------------------------------------------------

export async function drainOutbox(store: OutboxStore, transport: PushTransport, opts: { max?: number } = {}): Promise<DrainResult> {
  const rows = await store.claim(opts.max ?? 100);
  const result: DrainResult = { sent: 0, skipped: 0, retried: 0 };

  for (const row of rows) {
    try {
      result[await drainRow(store, transport, row)] += 1;
    } catch (e) {
      // The row stays claimed, so the reclaim two minutes on retries it; counted, so that ends at
      // MAX_ATTEMPTS even when the store keeps failing on it. Its id only: never its text.
      const error = messageOf(e);
      log.error('engine.push.drain.row.failed', { pushId: row.id, error: e });
      await store.retryLater(row.id, error).catch((e2) => log.error('engine.push.retry.record.failed', { pushId: row.id, error: e2 }));
      result.retried += 1;
    }
  }
  return result;
}

async function drainRow(store: OutboxStore, transport: PushTransport, row: OutboxRow): Promise<keyof DrainResult> {
  // Failures counted by the store-failure path above can reach the cap without a verdict here.
  if (row.attempts >= MAX_ATTEMPTS) {
    await store.finish(row.id, 'gave_up', 'too many attempts');
    return 'skipped';
  }
  const clear = row.kind === 'clear';
  const devices = (await store.devicesOf(row.userId)).filter((d) => !clear || (d.clears && d.token !== row.fromDevice));
  if (devices.length === 0) {
    await store.finish(row.id, 'no_device');
    return 'skipped';
  }

  const push: Push = {
    title: row.title,
    body: row.body,
    // When it left, so that one the phone gets late never takes away a push newer than it.
    data: clear ? { ...row.data, sentAt: String(Date.now()) } : row.data,
    collapseId: row.collapseId,
    ...(clear ? { silent: true } : {}),
  };
  const outcomes = await Promise.all(
    devices.map(async (device) => {
      try {
        return { device, outcome: await transport.send(device, push), error: '' };
      } catch (e) {
        return { device, outcome: 'retry' as const, error: messageOf(e) };
      }
    }),
  );

  // The row's verdict first: a push that went out must be closed even if pruning a token then fails.
  const verdict = await closeRow(store, row, outcomes);
  for (const o of outcomes) {
    if (o.outcome !== 'dead') continue;
    // Best effort, and never the token in a log: the next push to it is `dead` again and retries this.
    await store.forgetToken(o.device.token).catch((e) => log.error('engine.push.device.forget.failed', { error: e }));
  }
  return verdict;
}

async function closeRow(
  store: OutboxStore,
  row: OutboxRow,
  outcomes: { outcome: Outcome; error: string }[],
): Promise<keyof DrainResult> {
  if (outcomes.some((o) => o.outcome === 'delivered')) {
    await store.finish(row.id, 'sent');
    return 'sent';
  }
  const error = outcomes.find((o) => o.error)?.error || 'no device accepted the push';
  if (row.attempts + 1 >= MAX_ATTEMPTS) {
    await store.finish(row.id, 'gave_up', error);
    return 'skipped';
  }
  await store.retryLater(row.id, error);
  return 'retried';
}

/** The drain after the engine's own writes of agent messages, and after a person's in General (see `drainSoon`). */
export interface PushDrain {
  /** After a write that queued pushes: a drain 500 ms on, and the request it happened in waits for it (3 s at most). */
  poke(): void;
  /** Fires a pending drain now and waits for every drain running. Never throws: a failure is logged. */
  settle(): Promise<void>;
  /** Handles a request: when it poked, waits for its pushes before answering, 3 s at most. */
  request<T>(handle: () => Promise<T>): Promise<T>;
}

/**
 * For the engine's writes: a drain 500 ms after the first write of a burst, so
 * one drain sends a burst's pushes. The timer is not pushed back by later
 * writes, so a busy engine still drains. A request that wrote waits for its
 * drain before answering, as Cloud Run gives an instance no CPU between
 * requests, but never past `waitMs`: a person is waiting on it, and a drain
 * held up by a provider is finished by the reclaim and the tick. A write outside
 * any request (work a request left running) has only the timer. Nothing here
 * throws: a failure is logged and the tick sends what was missed.
 */
export function drainSoon(
  store: OutboxStore,
  transport: PushTransport,
  { delayMs = DRAIN_SOON_MS, waitMs = REQUEST_WAIT_MS }: { delayMs?: number; waitMs?: number } = {},
): PushDrain {
  const requests = new AsyncLocalStorage<{ answering: boolean; poked: boolean }>();
  const running = new Set<Promise<void>>();
  let pending: ReturnType<typeof setTimeout> | null = null;

  const fire = () => {
    if (pending) clearTimeout(pending);
    pending = null;
    const drain = drainOutbox(store, transport).then(
      () => undefined,
      (e) => log.error('engine.push.drain.failed', { error: e }),
    );
    running.add(drain);
    void drain.finally(() => running.delete(drain));
  };

  const settle = async () => {
    if (pending) fire();
    await Promise.all(running);
  };

  return {
    poke() {
      const req = requests.getStore();
      if (req?.answering) req.poked = true;
      if (!pending) pending = setTimeout(fire, delayMs);
    },
    settle,
    async request(handle) {
      const req = { answering: true, poked: false };
      try {
        return await requests.run(req, handle);
      } finally {
        req.answering = false;
        if (req.poked) {
          let cap: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([settle(), new Promise<void>((r) => (cap = setTimeout(r, waitMs)))]);
          clearTimeout(cap);
        }
      }
    },
  };
}

/**
 * The tick's part: queue the daily pushes that are due and the decisions due within a day, then drain. `off`
 * without a transport, the outbox untouched. Never throws: a failure is logged, and a failing query does not
 * hold back the drain.
 */
export async function pushTick(store: OutboxStore, transport: PushTransport | null, now: Date = new Date()): Promise<DrainResult | 'off'> {
  if (!transport) return 'off';
  try {
    await store.queueDaily(planDaily(now, await store.dailyCandidates()));
  } catch (e) {
    log.error('engine.push.daily.queue.failed', { error: e });
  }
  try {
    const due = await store.queueDue();
    if (due > 0) log.info('engine.push.due.queue.ok', { decisions: due });
  } catch (e) {
    log.error('engine.push.due.queue.failed', { error: e });
  }
  try {
    return await drainOutbox(store, transport);
  } catch (e) {
    log.error('engine.push.drain.failed', { error: e });
    return { sent: 0, skipped: 0, retried: 0 };
  }
}

// Daily -------------------------------------------------------------------------

/** The person's local date (`YYYY-MM-DD`) and hour at `now`; an unknown zone reads as Madrid. */
function localClock(now: Date, timeZone: string): { day: string; hour: number } {
  const read = (zone: string) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)!.value;
    return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
  };
  try {
    return read(timeZone);
  } catch {
    return read(DEFAULT_ZONE);
  }
}

/**
 * One row per person at their summary's hour (three hours to go out, never past midnight: the next local
 * day would be a second summary), summing what waits across their organisations and the news nobody was told of.
 */
export function planDaily(now: Date, candidates: Candidate[]): DailyRow[] {
  const byPerson = new Map<string, Candidate[]>();
  for (const c of candidates) byPerson.set(c.userId, [...(byPerson.get(c.userId) ?? []), c]);

  const rows: DailyRow[] = [];
  for (const [userId, orgs] of byPerson) {
    const { timeZone, dailyHour } = orgs[0]!;
    const { day, hour } = localClock(now, timeZone);
    if (hour < dailyHour || hour >= Math.min(dailyHour + DAILY_WINDOW_HOURS, 24)) continue;

    const waiting = orgs.reduce((sum, o) => sum + o.waiting, 0);
    const news = orgs.reduce((sum, o) => sum + o.news, 0);
    const newsFrom = orgs.filter((o) => o.news > 0);
    const oneAgent = newsFrom.length === 1 && newsFrom[0]!.newsAgent ? newsFrom[0]! : null;
    // Where a tap goes: what waits first; news alone, the chat of its one agent, else Equipo.
    const route = waiting > 0 ? '/decisiones' : oneAgent?.newsAgentId ? `/chat/${oneAgent.newsAgentId}` : '/';
    const waitingText = waiting === 1 ? '1 decisión te espera' : `${waiting} decisiones te esperan`;
    const newsText = news === 1 ? '1 novedad' : `${news} novedades`;
    if (orgs.length === 1) {
      const org = orgs[0]!;
      const newsPart = oneAgent && waiting === 0 ? `${oneAgent.newsAgent}: ${newsText}` : newsText;
      rows.push({
        userId,
        localDay: day,
        orgId: org.orgId,
        title: org.orgName,
        body: [waiting > 0 ? waitingText : null, news > 0 ? newsPart : null].filter(Boolean).join(' · '),
        data: { kind: 'daily', orgId: org.orgId, route },
      });
    } else {
      const where = ` en ${orgs.length} organizaciones`;
      rows.push({
        userId,
        localDay: day,
        orgId: null,
        title: 'Ghostaff',
        body: waiting > 0 ? `${waitingText}${where}${news > 0 ? ` · ${newsText}` : ''}` : `${newsText}${where}`,
        // No organisation to switch to: what waits, or Equipo.
        data: { kind: 'daily', route: waiting > 0 ? '/decisiones' : '/' },
      });
    }
  }
  return rows;
}

// Supabase ----------------------------------------------------------------------

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

/** A `push_outbox` row as claim_pushes gives it. */
interface PushRow {
  id: string;
  user_id: string;
  org_id: string | null;
  kind: OutboxRow['kind'];
  title: string;
  body: string;
  data: Record<string, string>;
  collapse_id: string | null;
  attempts: number;
  from_device: string | null;
}

const toRow = (r: PushRow): OutboxRow => ({
  id: r.id,
  userId: r.user_id,
  orgId: r.org_id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  data: r.data ?? {},
  collapseId: r.collapse_id,
  attempts: r.attempts,
  fromDevice: r.from_device,
});

/** A row of daily_push_candidates; an engine newer than its database may find the news columns missing. */
interface CandidateRow {
  user_id: string;
  time_zone: string;
  daily_hour: number;
  org_id: string;
  org_name: string;
  waiting: number;
  news?: unknown;
  news_agent?: unknown;
  news_agent_id?: unknown;
}

interface DeviceRow {
  token: string;
  platform: Device['platform'];
  apns_environment: Device['apnsEnvironment'];
  bundle_id: string;
  clears: boolean;
}

/** The notices through `queue_notice`, which checks the person's switches and keeps one per key. */
export function supabaseNoticeOutbox(admin: Db): NoticeOutbox {
  return {
    async queueNotice(n) {
      const queued = check(
        await admin.rpc('queue_notice', {
          person: n.userId,
          target_org: n.orgId,
          push_title: n.title,
          push_body: n.body,
          push_data: { kind: 'notice', orgId: n.orgId, route: n.route },
          notice_key: n.key,
        }),
      );
      return queued === true;
    },
  };
}

export function supabaseOutboxStore(admin: Db): OutboxStore {
  return {
    async claim(max) {
      return rowsAs<PushRow>()(check(await admin.rpc('claim_pushes', { max_rows: max }))).map(toRow);
    },
    async devicesOf(userId) {
      const rows = rowsAs<DeviceRow>()(
        check(await admin.from('device_tokens').select('token, platform, apns_environment, bundle_id, clears').eq('user_id', userId)),
      );
      return rows.map((r) => ({
        token: r.token,
        platform: r.platform,
        apnsEnvironment: r.apns_environment,
        bundleId: r.bundle_id,
        clears: r.clears === true,
      }));
    },
    async finish(id, outcome, error) {
      check(
        await admin
          .from('push_outbox')
          .update({ outcome, sent_at: new Date().toISOString(), ...(error === undefined ? {} : { last_error: error }) })
          .eq('id', id),
      );
    },
    async retryLater(id, error) {
      // Nothing in SQL counts attempts. The row is ours (claimed), so read-then-write cannot race a second drain.
      // The claim is renewed, not released: claim_pushes skips the row for two minutes, the wait before a retry.
      const current = check(await admin.from('push_outbox').select('attempts').eq('id', id).single());
      if (!current) throw new Error('the push was not found'); // for the types: .single() with no row is already an error
      check(
        await admin
          .from('push_outbox')
          .update({ attempts: current.attempts + 1, claimed_at: new Date().toISOString(), last_error: error })
          .eq('id', id),
      );
    },
    async forgetToken(token) {
      check(await admin.from('device_tokens').delete().eq('token', token));
    },
    async dailyCandidates() {
      const rows = rowsAs<CandidateRow>()(check(await admin.rpc('daily_push_candidates')));
      return rows.map((r) => ({
        userId: r.user_id,
        timeZone: r.time_zone,
        dailyHour: r.daily_hour,
        orgId: r.org_id,
        orgName: r.org_name,
        waiting: r.waiting,
        // An engine newer than its database reads no news, never a crash.
        news: typeof r.news === 'number' ? r.news : 0,
        newsAgent: typeof r.news_agent === 'string' ? r.news_agent : null,
        newsAgentId: typeof r.news_agent_id === 'string' ? r.news_agent_id : null,
      }));
    },
    async queueDaily(rows) {
      // One insert each: the uniqueness is a partial index, which PostgREST's
      // on-conflict cannot target, and a duplicate must not sink the others.
      for (const r of rows) {
        const { error } = await admin.from('push_outbox').insert({
          user_id: r.userId,
          org_id: r.orgId,
          kind: 'daily',
          local_day: r.localDay,
          title: r.title,
          body: r.body,
          data: r.data,
          collapse_id: null,
        });
        if (error && error.code !== UNIQUE_VIOLATION) throw error;
      }
    },
    async queueDue() {
      return check(await admin.rpc('queue_due_decisions')) ?? 0;
    },
  };
}
