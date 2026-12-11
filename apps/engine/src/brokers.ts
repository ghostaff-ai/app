// Brokers signed in with the person's own login (docs/plans/ongoing/personal-finance.md, Task 11): Trade Republic,
// the catalogue's only `login` connector. This file is the connection; its tools are tradeRepublicTools.ts, its
// client tradeRepublic.ts. Only reading: nothing here can place an order or move money.
//
// The connection is a `traderepublic` row of the organisation (`method` `login`, `hint` «Trade Republic», no
// settings), one per organisation. Connecting it is an owner's act, only for an organisation in the card's preview:
//
// 1. The app sends the phone and the PIN: the engine starts Trade Republic's web login, which asks the person to
//    approve it in the Trade Republic app, and keeps the login in this process for ten minutes, bound to the person
//    and the organisation (PendingLogins): one per organisation, a new start replaces the one before.
// 2. The app confirms every few seconds; each confirm checks Trade Republic once. Once approved, the phone, the PIN,
//    the device id and the session's cookies go to the vault (vault.ts, loginSecretName) and the row is saved.
//
// Trade Republic's session lasts about a day from the login, and refreshing it does not extend it. When it is over
// (TrSessionGone), the row turns `failing` and whoever connected it gets one push a day (markSessionGone); the card's
// «Volver a conectar» calls `relogin`, which starts a login with what the vault keeps, so the person only approves.
// The engine never starts a login by itself: that would ask the phone for an approval nobody requested.
//
// The phone, the PIN, the device id, the cookies, their claims and the securities account number never reach the
// database, the app, a log or the model.

import { randomBytes, randomUUID } from 'node:crypto';
import { type Connector, CONNECTORS } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type Membership, previewAllowed, Refusal, requireOwner } from './connections';
import { type FinanceCache, madridDay } from './finance';
import { log, nameOnly } from './log';
import type { NoticeOutbox } from './notify';
import type { TradeRepublic, TrCookies } from './tradeRepublic';
import { loginSecretName, type Vault } from './vault';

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
}

export interface BrokerDeps {
  store: BrokerStore;
  vault: Vault;
  tr: TrApi;
  pending: PendingLogins;
  notices: NoticeOutbox;
  cache: FinanceCache;
  now?: () => Date;
  /** A new device's id, for a first login (tests fix it). */
  newDeviceId?: () => string;
}

const MINUTE = 60_000;
/** How long a started login may be confirmed: Trade Republic's own approval ends in about two minutes. */
export const PENDING_TTL_MS = 10 * MINUTE;

/** How long one HTTP call to Trade Republic may take (the login, a check, a refresh). */
export const TR_CALL_TIMEOUT_MS = 30_000;

export const clockOf = (deps: { now?: () => Date }) => deps.now ?? (() => new Date());

// ---- Logins in progress ----

interface PendingLogin {
  id: string;
  orgId: string;
  userId: string;
  phone: string;
  pin: string;
  deviceId: string;
  processId: string;
  /** The login's own cookies, the device id among them: the checks go with them. */
  cookies: TrCookies;
  at: number;
  /** A check is out now: a second confirm meanwhile answers `waiting` instead of asking again. */
  checking: boolean;
}

/** The logins waiting for the person's approval, in this engine process: one per organisation, ten minutes each. */
export class PendingLogins {
  private readonly byId = new Map<string, PendingLogin>();

  /** Keeps `p` under a new id, dropping the organisation's login before it and every one past its time. */
  start(p: Omit<PendingLogin, 'id' | 'checking'>): string {
    for (const [id, q] of this.byId) if (q.orgId === p.orgId || p.at - q.at > PENDING_TTL_MS) this.byId.delete(id);
    const id = randomBytes(24).toString('base64url');
    this.byId.set(id, { ...p, id, checking: false });
    return id;
  }

  get(id: string): PendingLogin | undefined {
    return this.byId.get(id);
  }

  drop(id: string): void {
    this.byId.delete(id);
  }

  dropOrg(orgId: string): void {
    for (const [id, q] of this.byId) if (q.orgId === orgId) this.byId.delete(id);
  }
}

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
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Refusal(400, 'bad_phone', 'El teléfono tiene que llevar el prefijo del país, como +34 600 000 000.');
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
  const pendingId = deps.pending.start({ orgId, userId, ...login, processId: started.processId, cookies: started.cookies, at: clockOf(deps)().getTime() });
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
  if (typeof input.pendingId !== 'string' || input.pendingId.length > 128) throw new Refusal(400, 'bad_request', 'pendingId is required');
  const p = deps.pending.get(input.pendingId);
  if (!p) throw new Refusal(404, 'not_found', 'no such login in progress');
  // Only the person who started may confirm, in the organisation it was started for.
  if (p.userId !== userId || p.orgId !== orgId) throw new Refusal(403, 'not_yours', 'this login was started by someone else');
  const now = clockOf(deps)();
  if (now.getTime() - p.at > PENDING_TTL_MS) {
    deps.pending.drop(p.id);
    return { result: 'expired' };
  }
  await requirePreview(deps.store, orgId);
  if (p.checking) return { result: 'waiting' };

  p.checking = true;
  try {
    let polled: Awaited<ReturnType<TrApi['pollLogin']>>;
    try {
      polled = await deps.tr.pollLogin(p.processId, p.cookies);
    } catch (e) {
      // Left waiting: the app's next confirm checks again.
      log.warn('engine.traderepublic.login.check.failed', { error: nameOnly(e) });
      throw new Refusal(502, 'provider_unavailable', 'Trade Republic did not answer');
    }
    if (polled === 'waiting') return { result: 'waiting' };
    if (polled === 'expired') {
      deps.pending.drop(p.id);
      return { result: 'expired' };
    }
    await writeTrSecret(deps.vault, orgId, { phone: p.phone, pin: p.pin, deviceId: p.deviceId, cookies: polled.cookies });
    await deps.store.saveBroker({ orgId, connectedBy: userId, connectedByName: owner.displayName, at: now.toISOString() });
    deps.pending.drop(p.id);
    deps.cache.forget(`${TR_PROVIDER_ID}/${orgId}/`);
    log.info('engine.traderepublic.connect.succeeded', {});
    return { result: 'ok' };
  } finally {
    p.checking = false;
  }
}

/** DELETE /connections/logins/:provider: the secret, then the row. */
export async function disconnectLogin(deps: BrokerDeps, userId: string, provider: unknown, orgId: unknown): Promise<void> {
  requireLoginProvider(provider);
  // No preview check: taking it away must always be possible.
  await requireOwner(deps.store, orgId, userId);
  const org = orgId as string;
  const broker = await deps.store.broker(org);
  const name = loginSecretName(org, TR_PROVIDER_ID);
  if (!broker && !(await deps.vault.get(name))) throw new Refusal(404, 'not_found', 'Trade Republic is not connected');
  // The secret goes first: if that fails, the row stays and the owner can retry.
  await deps.vault.remove(name);
  if (broker) await deps.store.removeBroker(org);
  deps.pending.dropOrg(org);
  deps.cache.forget(`${TR_PROVIDER_ID}/${org}/`);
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

/** The BrokerStore over Supabase with the service role. */
export function supabaseBrokerStore(admin: SupabaseClient): BrokerStore {
  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  const rows = () => admin.from('connections');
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
  };
}
