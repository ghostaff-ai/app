// Brokers signed in with the person's own login (docs/plans/ongoing/personal-finance.md, Task 11): Trade Republic,
// the catalogue's only `login` connector. This file is the connection; its tools are tradeRepublicTools.ts, its
// client tradeRepublic.ts. Only reading: nothing here can place an order or move money.
//
// The connection is a `traderepublic` row of the organisation (`method` `login`, `hint` «Trade Republic», no
// settings), one per organisation. Connecting it is an owner's act, only for an organisation in the card's preview:
//
// 1. The app sends the phone and the PIN: the engine starts Trade Republic's web login, which asks the person to
//    approve it in the Trade Republic app. The login waits ten minutes at most, as a row of `connection_attempts`
//    (who, which organisation, when: migration 20261211200000_login_attempts.sql) and its secret half in the vault
//    (pendingLoginSecretName), so whichever engine instance the app's next call reaches can confirm it. One per
//    organisation: a new start replaces the one before.
// 2. The app confirms every few seconds; each confirm checks Trade Republic once, holding the login meanwhile so a
//    second confirm answers «waiting» instead of asking again. Once approved, the login is taken (used once, and not
//    at all if a disconnect or a new start took it first), the phone, the PIN, the device id and the session's
//    cookies go to the vault (loginSecretName) and the row is saved. A login nobody confirmed is swept by the tick.
//
// Trade Republic's session lasts about a day from the login, and refreshing it does not extend it. When it is over
// (TrSessionGone), the row turns `failing` and whoever connected it gets one push a day (markSessionGone); the card's
// «Volver a conectar» calls `relogin`, which starts a login with what the vault keeps, so the person only approves.
// The engine never starts a login by itself: that would ask the phone for an approval nobody requested.
//
// The phone, the PIN, the device id, the cookies, their claims and the securities account number never reach the
// database, the app, a log or the model.

import { randomBytes, randomUUID } from 'node:crypto';
import { type Connector, CONNECTORS, isLoginPhone } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ConnectionSecretOrphans } from './connectionSecretOrphans';
import { type Membership, previewAllowed, Refusal, requireOwner } from './connections';
import { clockOf, type FinanceCache, madridDay } from './finance';
import { log, nameOnly } from './log';
import type { NoticeOutbox } from './notify';
import type { TradeRepublic, TrCookies } from './tradeRepublic';
import { loginSecretName, pendingLoginSecretName, type Vault } from './vault';

export const TR_PROVIDER_ID = 'traderepublic';

/** Trade Republic as the connection and its tools need it (tradeRepublic.ts). */
export type TrApi = Pick<TradeRepublic, 'startLogin' | 'pollLogin' | 'fresh' | 'portfolio' | 'cash' | 'transactions'>;

/** What the vault keeps: the cookies whole, `@deviceId` and `@sessionAt` included (tradeRepublic.ts). */
export interface TrSecret {
  phone: string;
  pin: string;
  deviceId: string;
  cookies: TrCookies;
}

export interface Broker {
  id: string;
  status: 'ok' | 'failing';
  /** The row's updated_at: a read with an older session never marks the renewed one failing. */
  version: string;
  connectedBy: string | null;
  /** The organisation's name: the push's title. */
  orgName: string;
}

export interface BrokerRecord {
  orgId: string;
  connectedBy: string;
  connectedByName: string;
  at: string;
}

/** A login waiting for the person's approval: what the database keeps of it. */
export interface PendingLogin {
  /** Its pending id, `connection_attempts.state`. */
  id: string;
  orgId: string;
  userId: string;
  /** ISO. */
  createdAt: string;
}

/** The database as the broker needs it (service role). */
export interface BrokerStore {
  membership(orgId: string, userId: string): Promise<Membership | null>;
  /** Whether the organisation sees the `traderepublic` card (its preview list). */
  inPreview(orgId: string): Promise<boolean>;
  broker(orgId: string): Promise<Broker | null>;
  /** Inserts the connection, or renews the organisation's one (back to `ok`, a new version). Returns its id. */
  saveBroker(row: BrokerRecord): Promise<string>;
  /** Only while the row is still at `version`; true when it changed it. */
  setBrokerStatus(orgId: string, id: string, version: string, status: 'ok' | 'failing'): Promise<boolean>;
  removeBroker(orgId: string): Promise<void>;
  /** The organisation's owners' user ids. */
  owners(orgId: string): Promise<string[]>;

  /** Keeps the login `id`, deleting the organisation's login before it, whose ids it returns. */
  startPending(p: { id: string; orgId: string; userId: string; at: string }): Promise<string[]>;
  pending(id: string): Promise<PendingLogin | null>;
  /** Holds the login for a check until `until`, unless a check holds it past `now`; true when held now. */
  holdPending(id: string, now: string, until: string): Promise<boolean>;
  releasePending(id: string): Promise<void>;
  /** Deletes the login; true when it was still there (a login is used once). */
  takePending(id: string): Promise<boolean>;
  /** Deletes the organisation's logins, returning their ids. */
  dropPendings(orgId: string): Promise<string[]>;
  /** The logins of every organisation started before `before` (ISO). */
  stalePendings(before: string): Promise<{ id: string; orgId: string }[]>;
}

export interface BrokerDeps {
  store: BrokerStore;
  vault: Vault;
  tr: TrApi;
  notices: NoticeOutbox;
  cache: FinanceCache;
  /** Each secret is queued before it is written, so one whose row never comes is swept (connectionSecretOrphans.ts). */
  secrets: Pick<ConnectionSecretOrphans, 'queue'>;
  now?: () => Date;
  /** A new device's id, for a first login (tests fix it). */
  newDeviceId?: () => string;
}

const MINUTE = 60_000;
/** How long a started login may be confirmed: Trade Republic's own approval ends in about two minutes. */
export const PENDING_TTL_MS = 10 * MINUTE;

/** How long one HTTP call to Trade Republic may take (the login, a check, a refresh). */
export const TR_CALL_TIMEOUT_MS = 30_000;

/** How long a confirm holds its login while it checks: past one call's limit, so only a dead instance's hold runs out. */
const CHECK_HOLD_MS = TR_CALL_TIMEOUT_MS + 15_000;

// ---- The vault ----

function secretOf(raw: string): TrSecret | null {
  try {
    const s = JSON.parse(raw) as Partial<TrSecret>;
    return typeof s.phone === 'string' && typeof s.pin === 'string' && typeof s.deviceId === 'string' && s.cookies && typeof s.cookies === 'object'
      ? (s as TrSecret)
      : null;
  } catch {
    return null;
  }
}

export async function readTrSecret(vault: Pick<Vault, 'get'>, orgId: string): Promise<TrSecret | null> {
  const raw = await vault.get(loginSecretName(orgId, TR_PROVIDER_ID));
  return raw ? secretOf(raw) : null;
}

export async function writeTrSecret(vault: Pick<Vault, 'put'>, orgId: string, secret: TrSecret): Promise<void> {
  await vault.put(loginSecretName(orgId, TR_PROVIDER_ID), JSON.stringify(secret), { org_id: orgId, provider: TR_PROVIDER_ID, kind: 'login' });
}

/** A login's secret half, while it waits for the approval. */
interface PendingSecret extends TrSecret {
  processId: string;
}

async function readPendingSecret(vault: Pick<Vault, 'get'>, orgId: string, id: string): Promise<PendingSecret | null> {
  const raw = await vault.get(pendingLoginSecretName(orgId, id));
  if (!raw) return null;
  const s = secretOf(raw) as PendingSecret | null;
  return s && typeof s.processId === 'string' ? s : null;
}

/** The secret halves of logins whose rows are gone already; a failure is logged (nothing can find them again). */
async function forgetPendingSecrets(vault: Pick<Vault, 'remove'>, orgId: string, ids: string[]): Promise<void> {
  for (const id of ids) {
    await vault.remove(pendingLoginSecretName(orgId, id)).catch((e: unknown) => log.error('engine.traderepublic.pending.remove.failed', { error: nameOnly(e) }));
  }
}

/** A login over: its secret half, then its row (left alone if that fails, for the tick's sweep to find it again). */
async function endPending(deps: BrokerDeps, orgId: string, id: string): Promise<void> {
  await deps.vault.remove(pendingLoginSecretName(orgId, id));
  await deps.store.takePending(id);
}

// ---- Connecting ----

/** The catalogue's login connector named `provider`; only Trade Republic is one today. */
function requireLoginProvider(provider: unknown): void {
  const c = (CONNECTORS as readonly Connector[]).find((x) => x.id === provider && x.kind === 'login');
  if (!c || c.id !== TR_PROVIDER_ID) throw new Refusal(404, 'not_found', 'no such login');
}

async function requirePreview(store: BrokerStore, orgId: string): Promise<void> {
  if (!(await store.inPreview(orgId))) throw new Refusal(403, 'not_in_preview', 'Trade Republic is not open to this organisation yet');
}

/** A phone as Trade Republic takes it: `+`, the country's code and the number, without spaces. */
function phoneOf(raw: unknown): string {
  const phone = typeof raw === 'string' ? raw.replace(/[\s().-]/g, '') : '';
  if (!isLoginPhone(phone)) throw new Refusal(400, 'bad_phone', 'El teléfono tiene que llevar el prefijo del país, como +34 600 000 000.');
  return phone;
}

function pinOf(raw: unknown): string {
  if (typeof raw !== 'string' || !/^\d{4}$/.test(raw)) throw new Refusal(400, 'bad_pin', 'El PIN de Trade Republic son cuatro cifras.');
  return raw;
}

async function startLogin(deps: BrokerDeps, orgId: string, userId: string, login: { phone: string; pin: string; deviceId: string }): Promise<{ pendingId: string }> {
  let started: { processId: string; cookies: TrCookies };
  try {
    started = await deps.tr.startLogin(login);
  } catch (e) {
    // A wrong phone or PIN and Trade Republic not answering look alike from here: both are said the same.
    log.warn('engine.traderepublic.login.start.failed', { error: nameOnly(e) });
    throw new Refusal(502, 'login_failed', 'Trade Republic no ha aceptado el acceso. Revisa el teléfono y el PIN y prueba otra vez.');
  }
  const pendingId = randomBytes(32).toString('base64url');
  // The secret half first: a confirm that finds the row finds it too. Queued before it is written: if the row
  // never comes (the process dies, the database fails), the tick removes it.
  const secret: PendingSecret = { ...login, processId: started.processId, cookies: started.cookies };
  await deps.secrets.queue({ orgId, kind: 'login-pending', key: pendingId });
  await deps.vault.put(pendingLoginSecretName(orgId, pendingId), JSON.stringify(secret), { org_id: orgId, provider: TR_PROVIDER_ID, kind: 'login-pending' });
  let replaced: string[];
  try {
    replaced = await deps.store.startPending({ id: pendingId, orgId, userId, at: clockOf(deps)().toISOString() });
  } catch (e) {
    await forgetPendingSecrets(deps.vault, orgId, [pendingId]);
    throw e;
  }
  await forgetPendingSecrets(deps.vault, orgId, replaced);
  return { pendingId };
}

/** POST /connections/logins/:provider: starts the login with the phone and PIN; the person approves it in the app. */
export async function connectLogin(deps: BrokerDeps, userId: string, provider: unknown, body: unknown): Promise<{ pendingId: string }> {
  requireLoginProvider(provider);
  const input = (body ?? {}) as { orgId?: unknown; phone?: unknown; pin?: unknown };
  await requireOwner(deps.store, input.orgId, userId);
  const orgId = input.orgId as string;
  await requirePreview(deps.store, orgId);
  const phone = phoneOf(input.phone);
  const pin = pinOf(input.pin);
  // The device Trade Republic already knows, when there is one: it sees the same device log in again.
  const deviceId = (await readTrSecret(deps.vault, orgId))?.deviceId ?? (deps.newDeviceId ?? randomUUID)();
  return startLogin(deps, orgId, userId, { phone, pin, deviceId });
}

/** POST /connections/logins/:provider/relogin: the same login again with what the vault keeps, nothing to type. */
export async function reloginLogin(deps: BrokerDeps, userId: string, provider: unknown, body: unknown): Promise<{ pendingId: string }> {
  requireLoginProvider(provider);
  const input = (body ?? {}) as { orgId?: unknown };
  await requireOwner(deps.store, input.orgId, userId);
  const orgId = input.orgId as string;
  await requirePreview(deps.store, orgId);
  const secret = await readTrSecret(deps.vault, orgId);
  if (!secret) throw new Refusal(404, 'not_found', 'Trade Republic is not connected');
  return startLogin(deps, orgId, userId, { phone: secret.phone, pin: secret.pin, deviceId: secret.deviceId });
}

/** POST /connections/logins/:provider/confirm: one check of the login; approved, it is kept and the row saved. */
export async function confirmLogin(deps: BrokerDeps, userId: string, provider: unknown, body: unknown): Promise<{ result: 'ok' | 'waiting' | 'expired' }> {
  requireLoginProvider(provider);
  const input = (body ?? {}) as { orgId?: unknown; pendingId?: unknown };
  const owner = await requireOwner(deps.store, input.orgId, userId);
  const orgId = input.orgId as string;
  // Before anything else, an expired login included: out of the preview, the answer is always the same.
  await requirePreview(deps.store, orgId);
  if (typeof input.pendingId !== 'string' || !input.pendingId || input.pendingId.length > 128) throw new Refusal(400, 'bad_request', 'pendingId is required');
  const id = input.pendingId;
  const p = await deps.store.pending(id);
  if (!p) throw new Refusal(404, 'not_found', 'no such login in progress');
  // Only the person who started may confirm, in the organisation it was started for.
  if (p.userId !== userId || p.orgId !== orgId) throw new Refusal(403, 'not_yours', 'this login was started by someone else');
  const now = clockOf(deps)();
  if (now.getTime() - Date.parse(p.createdAt) > PENDING_TTL_MS) {
    await endPending(deps, orgId, id);
    return { result: 'expired' };
  }
  if (!(await deps.store.holdPending(id, now.toISOString(), new Date(now.getTime() + CHECK_HOLD_MS).toISOString()))) return { result: 'waiting' };

  let ended = false;
  try {
    const secret = await readPendingSecret(deps.vault, orgId, id);
    if (!secret) {
      ended = true;
      await endPending(deps, orgId, id);
      return { result: 'expired' };
    }
    let polled: Awaited<ReturnType<TrApi['pollLogin']>>;
    try {
      polled = await deps.tr.pollLogin(secret.processId, secret.cookies);
    } catch (e) {
      // Left waiting: the app's next confirm checks again.
      log.warn('engine.traderepublic.login.check.failed', { error: nameOnly(e) });
      throw new Refusal(502, 'provider_unavailable', 'Trade Republic did not answer');
    }
    if (polled === 'waiting') return { result: 'waiting' };
    ended = true;
    if (polled === 'expired') {
      await endPending(deps, orgId, id);
      return { result: 'expired' };
    }
    // Queued before it is written: if the row then fails to be written, the tick removes the login nothing leads to.
    await deps.secrets.queue({ orgId, kind: 'login', key: TR_PROVIDER_ID });
    // Taken before anything is written: a disconnect or a new start meanwhile took it first, and wins.
    const taken = await deps.store.takePending(id);
    try {
      if (!taken) return { result: 'expired' };
      await writeTrSecret(deps.vault, orgId, { phone: secret.phone, pin: secret.pin, deviceId: secret.deviceId, cookies: polled.cookies });
      await deps.store.saveBroker({ orgId, connectedBy: userId, connectedByName: owner.displayName, at: now.toISOString() });
    } finally {
      await forgetPendingSecrets(deps.vault, orgId, [id]);
    }
    deps.cache.forget(`${TR_PROVIDER_ID}/${orgId}/`);
    log.info('engine.traderepublic.connect.succeeded', {});
    return { result: 'ok' };
  } finally {
    if (!ended) await deps.store.releasePending(id).catch((e: unknown) => log.error('engine.traderepublic.pending.release.failed', { error: nameOnly(e) }));
  }
}

/**
 * The tick's step: the logins nobody confirmed in ten minutes, of every organisation, are removed, their secret
 * half first (if that fails, the row stays for the next tick, and the others still go). Returns how many.
 */
export async function sweepPendingLogins(deps: Pick<BrokerDeps, 'store' | 'vault' | 'now'>): Promise<number> {
  const before = new Date(clockOf(deps)().getTime() - PENDING_TTL_MS).toISOString();
  let swept = 0;
  for (const p of await deps.store.stalePendings(before)) {
    try {
      await deps.vault.remove(pendingLoginSecretName(p.orgId, p.id));
      if (await deps.store.takePending(p.id)) swept += 1;
    } catch (e) {
      // This one waits for the next tick; the rest still go.
      log.error('engine.traderepublic.pending.sweep.failed', { error: nameOnly(e) });
    }
  }
  return swept;
}

/** DELETE /connections/logins/:provider: the logins in progress, then the secret, then the row. */
export async function disconnectLogin(deps: BrokerDeps, userId: string, provider: unknown, orgId: unknown): Promise<void> {
  requireLoginProvider(provider);
  // No preview check: taking it away must always be possible.
  await requireOwner(deps.store, orgId, userId);
  if (!(await endLogin(deps, orgId as string))) throw new Refusal(404, 'not_found', 'Trade Republic is not connected');
}

/** Takes the login away, whoever asks: an owner (above), or because who connected it left (connectionExits.ts). False when there was none. */
export async function endLogin(deps: Pick<BrokerDeps, 'store' | 'vault' | 'cache'>, org: string, { pendings = true } = {}): Promise<boolean> {
  // First, so a login approved meanwhile cannot bring it back: its confirm finds it taken (confirmLogin). Whoever left
  // took theirs with them (end_membership): another owner's under way is left alone.
  const dropped = pendings ? await deps.store.dropPendings(org) : [];
  await forgetPendingSecrets(deps.vault, org, dropped);
  const broker = await deps.store.broker(org);
  const name = loginSecretName(org, TR_PROVIDER_ID);
  if (!broker && !(await deps.vault.get(name))) return dropped.length > 0;
  // The secret goes first: if that fails, the row stays and the owner can retry.
  await deps.vault.remove(name);
  if (broker) await deps.store.removeBroker(org);
  deps.cache.forget(`${TR_PROVIDER_ID}/${org}/`);
  return true;
}

// ---- The session gone ----

/**
 * Trade Republic's session is over (TrSessionGone): the row turns failing, unless it was connected again meanwhile,
 * and whoever connected it (every owner, if they no longer are one) gets one push a day that opens the card, where
 * «Volver a conectar» starts the login again. Nothing here starts a login.
 */
export async function markSessionGone(deps: BrokerDeps, orgId: string, broker: Broker): Promise<void> {
  deps.cache.forget(`${TR_PROVIDER_ID}/${orgId}/`);
  let turned = false;
  try {
    turned = await deps.store.setBrokerStatus(orgId, broker.id, broker.version, 'failing');
  } catch (e) {
    log.error('engine.traderepublic.status.failed', { error: nameOnly(e) });
  }
  log.warn('engine.traderepublic.read.refused', { orgId, reason: 'session gone' });
  if (!turned) return;
  try {
    const owners = await deps.store.owners(orgId);
    const to = broker.connectedBy && owners.includes(broker.connectedBy) ? [broker.connectedBy] : owners;
    const day = madridDay(clockOf(deps)());
    for (const userId of to) {
      await deps.notices.queueNotice({
        userId,
        orgId,
        title: broker.orgName,
        body: 'Trade Republic pide aprobar el acceso otra vez.',
        route: `/empresa/conexiones/${TR_PROVIDER_ID}`,
        key: `tr-relogin:${broker.id}:${day}`,
      });
    }
  } catch (e) {
    log.error('engine.traderepublic.notice.failed', { error: nameOnly(e) });
  }
}

// ---- The store ----

interface BrokerRow {
  id: string;
  status: 'ok' | 'failing';
  updated_at: string;
  connected_by: string | null;
  organizations: { name: string } | null;
}

interface LoginAttemptRow {
  state: string;
  org_id: string;
  user_id: string;
  created_at: string;
}

const UNIQUE_VIOLATION = '23505';

/** The BrokerStore over Supabase with the service role. */
export function supabaseBrokerStore(admin: SupabaseClient): BrokerStore {
  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  const rows = () => admin.from('connections');
  const attempts = () => admin.from('connection_attempts');
  return {
    async membership(orgId, userId) {
      const r = check(await admin.from('memberships').select('role, display_name').eq('org_id', orgId).eq('user_id', userId).maybeSingle());
      return r ? { role: r.role, displayName: r.display_name } : null;
    },
    inPreview: (orgId) => previewAllowed(admin, orgId, TR_PROVIDER_ID),
    async broker(orgId) {
      const r = check(
        await rows()
          .select('id, status, updated_at, connected_by, organizations(name)')
          .eq('org_id', orgId)
          .eq('kind', 'account')
          .eq('provider', TR_PROVIDER_ID)
          .maybeSingle<BrokerRow>(),
      );
      if (!r) return null;
      return { id: r.id, status: r.status, version: r.updated_at, connectedBy: r.connected_by, orgName: r.organizations?.name ?? 'Ghostaff' };
    },
    async saveBroker(b) {
      const row = check(
        await rows()
          .upsert(
            {
              org_id: b.orgId,
              kind: 'account',
              provider: TR_PROVIDER_ID,
              method: 'login',
              hint: 'Trade Republic',
              settings: {},
              status: 'ok',
              checked_at: b.at,
              connected_by: b.connectedBy,
              connected_by_name: b.connectedByName,
              updated_at: b.at,
            },
            { onConflict: 'org_id,account_key' },
          )
          .select('id')
          .single<{ id: string }>(),
      );
      if (!row) throw new Error('Trade Republic was not saved');
      return row.id;
    },
    async setBrokerStatus(orgId, id, version, status) {
      const changed = check(
        await rows()
          .update({ status, checked_at: new Date().toISOString() })
          .eq('org_id', orgId)
          .eq('id', id)
          .eq('provider', TR_PROVIDER_ID)
          .eq('updated_at', version)
          .select('id')
          .returns<{ id: string }[]>(),
      );
      return (changed ?? []).length > 0;
    },
    async removeBroker(orgId) {
      check(await rows().delete().eq('org_id', orgId).eq('kind', 'account').eq('provider', TR_PROVIDER_ID));
    },
    async owners(orgId) {
      const r = check(await admin.from('memberships').select('user_id').eq('org_id', orgId).eq('role', 'owner').returns<{ user_id: string }[]>()) ?? [];
      return r.map((x) => x.user_id);
    },
    async startPending(p) {
      const replaced: string[] = [];
      // Two starts at once: the index lets one in, and the other deletes it in turn (a new start replaces the one before).
      for (let tries = 0; tries < 3; tries++) {
        const gone = check(await attempts().delete().eq('org_id', p.orgId).eq('provider', TR_PROVIDER_ID).select('state').returns<{ state: string }[]>()) ?? [];
        replaced.push(...gone.map((r) => r.state));
        const { error } = await attempts().insert({
          state: p.id,
          org_id: p.orgId,
          user_id: p.userId,
          provider: TR_PROVIDER_ID,
          // An OAuth attempt's columns, which a login has no use for.
          code_verifier: randomBytes(32).toString('base64url'),
          return_to: `/empresa/conexiones/${TR_PROVIDER_ID}`,
          created_at: p.at,
        });
        if (!error) return replaced;
        if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error;
      }
      throw new Error('Trade Republic login could not be started: other starts keep replacing it');
    },
    async pending(id) {
      const r = check(await attempts().select('state, org_id, user_id, created_at').eq('state', id).eq('provider', TR_PROVIDER_ID).maybeSingle<LoginAttemptRow>());
      return r ? { id: r.state, orgId: r.org_id, userId: r.user_id, createdAt: new Date(r.created_at).toISOString() } : null;
    },
    async holdPending(id, now, until) {
      const held =
        check(
          await attempts()
            .update({ checking_until: until })
            .eq('state', id)
            .eq('provider', TR_PROVIDER_ID)
            .or(`checking_until.is.null,checking_until.lt.${now}`)
            .select('state')
            .returns<{ state: string }[]>(),
        ) ?? [];
      return held.length > 0;
    },
    async releasePending(id) {
      check(await attempts().update({ checking_until: null }).eq('state', id).eq('provider', TR_PROVIDER_ID));
    },
    async takePending(id) {
      const gone = check(await attempts().delete().eq('state', id).eq('provider', TR_PROVIDER_ID).select('state').returns<{ state: string }[]>()) ?? [];
      return gone.length > 0;
    },
    async dropPendings(orgId) {
      const gone = check(await attempts().delete().eq('org_id', orgId).eq('provider', TR_PROVIDER_ID).select('state').returns<{ state: string }[]>()) ?? [];
      return gone.map((r) => r.state);
    },
    async stalePendings(before) {
      const rows = check(await attempts().select('state, org_id').eq('provider', TR_PROVIDER_ID).lt('created_at', before).returns<{ state: string; org_id: string }[]>()) ?? [];
      return rows.map((r) => ({ id: r.state, orgId: r.org_id }));
    },
  };
}
