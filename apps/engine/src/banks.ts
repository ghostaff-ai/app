// An organisation's banks, read over PSD2 through Enable Banking (docs/plans/ongoing/personal-finance.md), and the
// two tools its agents get with them. Only reading: nothing here can move money.
//
// Each bank is a connection of the `banco` card: `hint` the bank's name as Enable Banking names it, `settings` when
// the consent ends and each account's label («cuenta EUR ···1234», «hucha EUR 2»), currency and last four digits, never
// its name at the bank, which is its holder's (the person's full name); `status` `failing` once the consent is
// gone. An organisation may have several banks, one row each. Connecting one is an owner's act, and only for an
// organisation in the card's preview (`organizations.preview_connectors`):
//
// 1. The app asks to start with the bank's name: the engine asks Enable Banking for the bank's sign-in with the
//    longest consent the bank gives, and keeps a one-time `state` as accounts.ts does (connection_attempts).
// 2. The bank sends the browser to the accounts' callback (`/connections/oauth/banco/callback`), which passes the
//    code on to the app (accounts.ts, returnFromProvider) unchanged.
// 3. The app finishes it, signed in, as the person who started: the code becomes a session. Which bank it is comes
//    from the session itself (`aspsp.name`), so nothing but the state is kept between 1 and 3.
//
// The session's id and each account's uid go to the vault (vault.ts, bankSecretName) and never reach the database,
// the app, a log or the model; neither does an IBAN, cut to its last four digits on arrival (enableBanking.ts) and
// masked in a movement's text. What the tools read is kept in this process for a while (BankCache), because a bank
// allows about four unattended reads a day per account.

import type { AccountConnectResult } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type AccountStore, allowedReturn, ATTEMPT_TTL_MS, callbackUrl, isLocalEngine, NotConfigured, randomToken } from './accounts';
import { type Membership, previewAllowed, Refusal, requireOwner } from './connections';
import { type EbBalance, EbBankError, type EbBank, EbConsentGone, EbRateLimited, type EbTransaction, type EnableBanking } from './enableBanking';
import { log, nameOnly } from './log';
import type { NoticeOutbox } from './notify';
import { type AgentTools, clip, NO_TOOLS, TOOL_OUTPUT_LIMIT, ToolError, type ToolSpec } from './tools';
import { bankSecretName, type Vault } from './vault';

export const BANK_PROVIDER_ID = 'banco';

/** What the app and the database may know of an account: never its uid nor its IBAN. */
export interface BankAccount {
  /** «cuenta EUR ···1234», «hucha USD ···9876», or «hucha EUR 2» without an IBAN (numbered within its bank). */
  label: string;
  currency: string;
  ibanLast4: string | null;
  kind: 'current' | 'savings';
}

/** What the vault keeps for a bank. */
interface BankSecret {
  sessionId: string;
  accounts: (BankAccount & { uid: string })[];
  validUntil: string;
}

export interface Bank {
  id: string;
  /** As Enable Banking names it: «CaixaBank», «Revolut». */
  name: string;
  status: 'ok' | 'failing';
  /** The row's updated_at: a read with an older session never marks the renewed one failing. */
  version: string;
  /** When the consent ends, ISO. */
  validUntil: string;
  accounts: BankAccount[];
  connectedBy: string | null;
}

export interface BankRecord {
  orgId: string;
  name: string;
  validUntil: string;
  accounts: BankAccount[];
  connectedBy: string;
  connectedByName: string;
  at: string;
}

export interface ExpiringBank {
  id: string;
  orgId: string;
  orgName: string;
  bank: string;
  validUntil: string;
  version: string;
  connectedBy: string | null;
}

/** The database as banks need it (service role). */
export interface BankStore {
  membership(orgId: string, userId: string): Promise<Membership | null>;
  /** Whether the organisation sees the `banco` card (its preview list). */
  inPreview(orgId: string): Promise<boolean>;
  banks(orgId: string): Promise<Bank[]>;
  /** Inserts the bank, or renews the organisation's row for it (back to `ok`). Returns its id. */
  saveBank(row: BankRecord): Promise<string>;
  /** Only while the bank is still at `version`: connected again since, it keeps its new state. */
  setBankStatus(orgId: string, id: string, version: string, status: 'ok' | 'failing'): Promise<void>;
  removeBank(orgId: string, id: string): Promise<void>;
  /** Every working bank, across organisations, whose consent ends before `before` (ISO). */
  expiring(before: string): Promise<ExpiringBank[]>;
  /** The organisation's owners' user ids. */
  owners(orgId: string): Promise<string[]>;
}

/** Enable Banking as the banks need it. */
export type BankApi = Pick<EnableBanking, 'banks' | 'startAuth' | 'createSession' | 'session' | 'balances' | 'transactions' | 'endSession'>;

export interface BankDeps {
  store: BankStore;
  /** The sign-ins in progress, shared with every other account (accounts.ts). */
  attempts: Pick<AccountStore, 'createAttempt' | 'takeAttempt'>;
  vault: Vault;
  /** Enable Banking as our app there; throws NotConfigured until the app is in the vault (apps.ts). */
  client(): Promise<BankApi>;
  /** The engine's public URL: the bank sends the browser back to it. */
  publicUrl: string;
  /** Web origins the app may ask to go back to, besides its own scheme. */
  returnOrigins: string[];
  cache: BankCache;
  now?: () => Date;
}

// ---- What is kept between reads ----

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const BALANCES_MS = HOUR;
const CURRENT_MONTH_MS = HOUR;
const CLOSED_MONTH_MS = 24 * HOUR;
const BANK_LIST_MS = 6 * HOUR;
/** How long one call to Enable Banking may take: a bank can be slow, never this slow. */
export const BANK_CALL_TIMEOUT_MS = 30_000;
/** Pages of movements one account may take in one read (about 20 movements a page). */
export const MAX_PAGES = 30;
/** Accounts of one bank read at once. */
const AT_ONCE = 4;

/** What the tools read, in this engine process: an account's balances, a month of its movements, the list of banks. */
export class BankCache {
  private readonly entries = new Map<string, { until: number; value: unknown }>();

  get<T>(key: string, now: number): T | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (e.until <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return e.value as T;
  }

  set(key: string, value: unknown, until: number, now: number): void {
    if (this.entries.size > 5000) for (const [k, e] of this.entries) if (e.until <= now) this.entries.delete(k);
    this.entries.set(key, { until, value });
  }

  forget(prefix: string): void {
    for (const k of this.entries.keys()) if (k.startsWith(prefix)) this.entries.delete(k);
  }
}

// ---- Connecting ----

async function requirePreview(store: BankStore, orgId: string): Promise<void> {
  if (!(await store.inPreview(orgId))) throw new Refusal(403, 'not_in_preview', 'banks are not open to this organisation yet');
}

async function clientOrRefuse(deps: BankDeps): Promise<BankApi> {
  try {
    return await deps.client();
  } catch (e) {
    if (e instanceof NotConfigured) throw new Refusal(503, 'provider_not_configured', 'banco is not configured on this engine');
    throw e;
  }
}

async function offered(deps: BankDeps, api: BankApi): Promise<EbBank[]> {
  const now = clockOf(deps)().getTime();
  const kept = deps.cache.get<EbBank[]>('aspsps:ES', now);
  if (kept) return kept;
  let banks: EbBank[];
  try {
    banks = await api.banks('ES');
  } catch (e) {
    log.error('engine.bank.list.failed', { error: nameOnly(e) });
    throw new Refusal(502, 'provider_unavailable', 'Enable Banking did not answer');
  }
  deps.cache.set('aspsps:ES', banks, now + BANK_LIST_MS, now);
  return banks;
}

/** GET /connections/banks/list: the names of the banks that may be connected, for the app's picker. */
export async function listBanks(deps: BankDeps, userId: string, orgId: unknown): Promise<{ banks: string[] }> {
  await requireOwner(deps.store, orgId, userId);
  await requirePreview(deps.store, orgId as string);
  const banks = await offered(deps, await clientOrRefuse(deps));
  return { banks: banks.map((b) => b.name).sort((a, b) => a.localeCompare(b, 'es')) };
}

/** POST /connections/banks/start: the bank's sign-in page, asking for the longest consent it gives. */
export async function startBankConnect(deps: BankDeps, userId: string, body: unknown): Promise<{ url: string }> {
  const input = (body ?? {}) as { orgId?: unknown; bank?: unknown; returnTo?: unknown };
  await requireOwner(deps.store, input.orgId, userId);
  const orgId = input.orgId as string;
  await requirePreview(deps.store, orgId);
  if (!allowedReturn(input.returnTo, deps.returnOrigins, isLocalEngine(deps.publicUrl))) throw new Refusal(400, 'bad_return', 'returnTo is not an address of the app');
  if (typeof input.bank !== 'string' || !input.bank.trim() || input.bank.length > 100) throw new Refusal(400, 'bad_bank', 'which bank?');
  const api = await clientOrRefuse(deps);
  const bank = (await offered(deps, api)).find((b) => b.name === input.bank);
  if (!bank) throw new Refusal(400, 'bad_bank', 'Enable Banking does not offer that bank');

  const state = randomToken();
  const validUntil = new Date(clockOf(deps)().getTime() + bank.maxConsentSeconds * 1000);
  let url: string;
  try {
    ({ url } = await api.startAuth({ bank: bank.name, state, redirectUrl: callbackUrl(deps.publicUrl, BANK_PROVIDER_ID), validUntil }));
  } catch (e) {
    log.error('engine.bank.connect.start.failed', { error: nameOnly(e) });
    throw new Refusal(502, 'provider_unavailable', 'the bank’s sign-in could not be started');
  }
  // The attempt's PKCE verifier has no use here (Enable Banking's code is bound to our app's key): a random one fills it.
  await deps.attempts.createAttempt({ state, orgId, userId, provider: BANK_PROVIDER_ID, codeVerifier: randomToken(), returnTo: input.returnTo });
  return { url };
}

/** POST /connections/banks/finish: the code becomes a session, kept in the vault; the row says only what the app shows. */
export async function finishBankConnect(deps: BankDeps, userId: string, body: unknown): Promise<{ result: AccountConnectResult }> {
  const input = (body ?? {}) as { state?: unknown; code?: unknown };
  if (typeof input.state !== 'string' || input.state.length > 128 || typeof input.code !== 'string' || !input.code || input.code.length > 2048) {
    throw new Refusal(400, 'bad_request', 'state and code are required');
  }
  const attempt = await deps.attempts.takeAttempt(input.state);
  if (!attempt || attempt.provider !== BANK_PROVIDER_ID) throw new Refusal(404, 'not_found', 'no such connect in progress');
  // Only the person who started may finish: the same refusal for anyone else, whoever they are.
  if (attempt.userId !== userId) throw new Refusal(403, 'not_yours', 'this connect was started by someone else');
  const now = clockOf(deps)();
  if (now.getTime() - Date.parse(attempt.createdAt) > ATTEMPT_TTL_MS) return { result: 'expired' };
  await requirePreview(deps.store, attempt.orgId);
  // Still an owner? They may have been removed while at the bank.
  const owner = await deps.store.membership(attempt.orgId, attempt.userId);
  if (!owner || owner.role !== 'owner') throw new Refusal(403, 'not_owner', 'only an owner manages connections');
  const api = await clientOrRefuse(deps);

  let sessionId: string | null = null;
  try {
    const session = await api.createSession(input.code);
    sessionId = session.sessionId;
    if (!session.bank || session.accounts.length === 0) {
      // Nothing to read (no account chosen at the bank): nothing is kept.
      await api.endSession(session.sessionId).catch(() => {});
      log.warn('engine.bank.connect.refused', { reason: session.bank ? 'no account' : 'no bank named' });
      return { result: 'missing_scopes' };
    }
    const validUntil = new Date(session.validUntil).toISOString();
    const name = bankSecretName(attempt.orgId, session.bank);
    const before = await deps.vault.get(name);
    const labels = accountLabels(session.accounts);
    const secret: BankSecret = { sessionId: session.sessionId, accounts: session.accounts.map((a, i) => ({ ...a, label: labels[i]! })), validUntil };
    await deps.vault.put(name, JSON.stringify(secret), { org_id: attempt.orgId, provider: BANK_PROVIDER_ID, kind: 'bank' });
    sessionId = null; // Kept now: a failure below leaves it for a retry, not ended.
    await deps.store.saveBank({
      orgId: attempt.orgId,
      name: session.bank,
      validUntil,
      accounts: secret.accounts.map(({ label, currency, ibanLast4, kind }) => ({ label, currency, ibanLast4, kind })),
      connectedBy: attempt.userId,
      connectedByName: owner.displayName,
      at: now.toISOString(),
    });
    // Renewed: the session it replaces is ended, so one bank never has two alive.
    const old = before ? secretOf(before)?.sessionId : undefined;
    if (old && old !== session.sessionId) await api.endSession(old).catch((e: unknown) => log.warn('engine.bank.session.end.failed', { error: nameOnly(e) }));
    log.info('engine.bank.connect.succeeded', { accounts: session.accounts.length });
    return { result: 'ok' };
  } catch (e) {
    if (sessionId) await api.endSession(sessionId).catch(() => {});
    log.error('engine.bank.connect.failed', { error: nameOnly(e) });
    return { result: 'failed' };
  }
}

/** DELETE /connections/banks/:id: the session ended at Enable Banking, then the secret, then the row. */
export async function disconnectBank(deps: BankDeps, userId: string, orgId: unknown, id: unknown): Promise<void> {
  // No preview check: taking a bank away must always be possible.
  await requireOwner(deps.store, orgId, userId);
  const bank = (await deps.store.banks(orgId as string)).find((b) => b.id === id);
  if (!bank) throw new Refusal(404, 'not_found', 'no such bank');
  const name = bankSecretName(orgId as string, bank.name);
  const raw = await deps.vault.get(name);
  const sessionId = raw ? secretOf(raw)?.sessionId : undefined;
  if (sessionId) {
    try {
      await (await deps.client()).endSession(sessionId);
    } catch (e) {
      // Ours to forget either way: Enable Banking ends it on its own at its date.
      log.warn('engine.bank.session.end.failed', { error: nameOnly(e) });
    }
  }
  // The secret goes first: if that fails, the row stays and the owner can retry.
  await deps.vault.remove(name);
  await deps.store.removeBank(orgId as string, bank.id);
  deps.cache.forget(`${orgId as string}/${bank.id}/`);
}

function secretOf(raw: string): BankSecret | null {
  try {
    const s = JSON.parse(raw) as Partial<BankSecret>;
    return typeof s.sessionId === 'string' && Array.isArray(s.accounts) && typeof s.validUntil === 'string' ? (s as BankSecret) : null;
  } catch {
    return null;
  }
}

const clockOf = (deps: { now?: () => Date }) => deps.now ?? (() => new Date());

// ---- The consent's expiry ----

/** How long before its end a consent is told to be renewed. */
const WARN_BEFORE_MS = 7 * 24 * HOUR;
/** Hours in Madrid a notice may go out: never in the night. */
const DAY_HOURS = { from: 9, to: 21 };

/** The working banks whose consent ends in seven days or less, and has not ended yet. */
export async function expiringBanks(store: Pick<BankStore, 'expiring'>, now: Date): Promise<ExpiringBank[]> {
  const rows = await store.expiring(new Date(now.getTime() + WARN_BEFORE_MS).toISOString());
  return rows.filter((b) => Date.parse(b.validUntil) > now.getTime());
}

/**
 * The tick's step: whoever connected each bank whose consent ends within seven days (every owner, if they no
 * longer are one) gets one push per expiry, by day in Madrid, that opens the bank in Conexiones; a bank whose
 * consent is over turns `failing`, so the app says to renew it before any agent finds out.
 */
export async function warnExpiringBanks(deps: { store: BankStore; notices: NoticeOutbox }, now: Date): Promise<{ warned: number; expired: number }> {
  const rows = await deps.store.expiring(new Date(now.getTime() + WARN_BEFORE_MS).toISOString());
  let warned = 0;
  let expired = 0;
  for (const b of rows) {
    if (Date.parse(b.validUntil) <= now.getTime()) {
      await deps.store.setBankStatus(b.orgId, b.id, b.version, 'failing');
      expired += 1;
    }
  }
  if (!byDay(now)) return { warned, expired };
  for (const b of rows) {
    if (Date.parse(b.validUntil) <= now.getTime()) continue;
    const owners = await deps.store.owners(b.orgId);
    const to = b.connectedBy && owners.includes(b.connectedBy) ? [b.connectedBy] : owners;
    for (const userId of to) {
      const queued = await deps.notices.queueNotice({
        userId,
        orgId: b.orgId,
        title: b.orgName,
        body: `Tu permiso con ${b.bank} caduca el ${dayOf(b.validUntil)}. Renuévalo para que Finanzas siga viendo tus movimientos.`,
        route: '/empresa/conexiones/banco',
        key: `bank-expiry:${b.id}:${b.validUntil.slice(0, 10)}`,
      });
      if (queued) warned += 1;
    }
  }
  return { warned, expired };
}

const madridHour = (d: Date) => Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Madrid' }).format(d));
const byDay = (d: Date) => {
  const h = madridHour(d);
  return h >= DAY_HOURS.from && h < DAY_HOURS.to;
};
/** «12 de marzo», in Madrid. */
const dayOf = (iso: string) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }).format(new Date(iso));
/** Today in Madrid, YYYY-MM-DD. */
const madridDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Madrid' }).format(d);

// ---- The tools ----

const CONSENT_GONE = (bank: string) => `El permiso con ${bank} ha caducado: hay que renovarlo en Conexiones.`;
const RATE_LIMITED = (bank: string) => `${bank} no deja más consultas automáticas hoy.`;
const UNAVAILABLE = 'Los bancos no están disponibles ahora mismo. Prueba más tarde.';

const SPECS: ToolSpec[] = [
  {
    name: 'banco_cuentas',
    description:
      'Lee el saldo de las cuentas de los bancos conectados: banco, cuenta, moneda y saldo, con su tipo y su fecha. ' +
      'Las huchas (cuentas de ahorro) vacías solo se cuentan. Cada importe va en su moneda: nunca sumes monedas distintas. Solo lee: nunca mueve dinero.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'banco_movimientos',
    description:
      'Lee los movimientos de las cuentas de los bancos conectados entre dos fechas, del más antiguo al más reciente: fecha, importe con signo (negativo, un gasto) y moneda, ' +
      'quién, concepto y código MCC del comercio si lo hay; al final, lo que entró y salió en cada moneda. Solo lee: nunca mueve dinero.',
    input_schema: {
      type: 'object',
      properties: {
        desde: { type: 'string', description: 'Primer día, AAAA-MM-DD.' },
        hasta: { type: 'string', description: 'Último día, AAAA-MM-DD: hoy si no se da.' },
        banco: { type: 'string', description: 'Solo este banco, por su nombre (si hay más de uno).' },
        cuenta: { type: 'string', description: 'Solo esta cuenta: su etiqueta, como «cuenta EUR ···1234» o «hucha EUR 2», o parte de ella (sus últimas cuatro cifras, su moneda).' },
      },
      required: ['desde'],
    },
  },
];

const STEPS: Record<string, string> = { banco_cuentas: 'Mirando tus saldos', banco_movimientos: 'Mirando tus movimientos' };

/** One bank's read in one tool call: what each account gave, and how the bank answered as a whole. */
interface BankRead<T> {
  bank: Bank;
  accounts: { account: BankAccount & { uid: string }; value?: T; failed?: true }[];
  gone?: true;
  limited?: true;
}

/**
 * The bank tools of an organisation's working banks. Both only read; `providerOf` is `banco`, an explicit-grant
 * connector, so only an agent an owner gave `banco` gets them (tools.ts, restrictTo).
 */
export async function bankTools(deps: BankDeps, orgId: string): Promise<AgentTools> {
  const banks = (await deps.store.banks(orgId)).filter((b) => b.status === 'ok');
  if (banks.length === 0) return NO_TOOLS;
  const known = new Set(SPECS.map((s) => s.name));
  return {
    specs: SPECS,
    accounts: banks.map((b) => `Banco ${b.name}: saldos y movimientos, solo leer (herramientas banco_*)`),
    accountProviders: banks.map(() => BANK_PROVIDER_ID),
    providerOf: (name) => (known.has(name) ? BANK_PROVIDER_ID : undefined),
    stepFor: (name) => STEPS[name] ?? 'Trabajando',
    writes: (name) => !known.has(name),
    actionFor: (name) => STEPS[name] ?? name,
    editableFor: () => [],
    async run(name, input) {
      if (!known.has(name)) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      try {
        return name === 'banco_cuentas' ? await balancesTool(deps, orgId, banks) : await movementsTool(deps, orgId, banks, input as Record<string, unknown>);
      } catch (e) {
        if (e instanceof ToolError) return { content: e.message, isError: true };
        if (e instanceof NotConfigured) return { content: UNAVAILABLE, isError: true };
        log.error('engine.bank.tool.failed', { tool: name, error: nameOnly(e) });
        return { content: 'El banco no ha contestado o ha fallado. Prueba otra vez en un momento.', isError: true };
      }
    },
  };
}

/**
 * Reads `accounts` of one bank with `readOne`, which takes `live()` only when it has to ask Enable Banking: the
 * session is checked once, then, and only then. A consent gone turns the bank failing; a bank that limits reads
 * stays as it is; one account the bank fails on is left out alone.
 */
async function readBank<T>(
  deps: BankDeps,
  orgId: string,
  bank: Bank,
  only: (a: BankAccount) => boolean,
  readOne: (live: () => Promise<BankApi>, account: BankAccount & { uid: string }) => Promise<T>,
): Promise<BankRead<T>> {
  const now = clockOf(deps)().getTime();
  const raw = await deps.vault.get(bankSecretName(orgId, bank.name));
  const secret = raw ? secretOf(raw) : null;
  const gone = async (): Promise<BankRead<T>> => {
    await deps.store.setBankStatus(orgId, bank.id, bank.version, 'failing').catch((e: unknown) => log.error('engine.bank.status.failed', { error: nameOnly(e) }));
    deps.cache.forget(`${orgId}/${bank.id}/`);
    log.warn('engine.bank.read.refused', { orgId, reason: 'consent gone' });
    return { bank, accounts: [], gone: true };
  };
  // No session where it should be, or its date is past: as good as revoked, the owner renews it.
  if (!secret || Date.parse(secret.validUntil) <= now) return gone();

  let checked: Promise<BankApi> | null = null;
  const live = () =>
    (checked ??= (async () => {
      const api = await deps.client();
      const s = await api.session(secret.sessionId);
      if (s.status !== 'AUTHORIZED') throw new EbConsentGone();
      return api;
    })());

  const wanted = secret.accounts.filter(only);
  const out: BankRead<T> = { bank, accounts: wanted.map((account) => ({ account })) };
  let next = 0;
  const worker = async () => {
    while (next < wanted.length) {
      const slot = out.accounts[next++]!;
      try {
        slot.value = await readOne(live, slot.account);
      } catch (e) {
        if (e instanceof EbConsentGone) out.gone = true;
        else if (e instanceof EbRateLimited) out.limited = true;
        else if (e instanceof NotConfigured) throw e;
        else {
          if (!(e instanceof EbBankError)) log.error('engine.bank.account.failed', { error: nameOnly(e) });
          slot.failed = true;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, wanted.length) }, worker));
  if (out.gone) return gone();
  return out;
}

/**
 * Each account's label, in the session's order: kind, currency and the IBAN's last four digits, or a number within
 * the bank for one without an IBAN (Revolut's savings spaces). Never the account's name at the bank: it is the holder's.
 */
export function accountLabels(accounts: readonly Pick<BankAccount, 'currency' | 'ibanLast4' | 'kind'>[]): string[] {
  const numbered = new Map<string, number>();
  return accounts.map((a) => {
    const what = a.kind === 'savings' ? 'hucha' : 'cuenta';
    if (a.ibanLast4) return `${what} ${a.currency} ···${a.ibanLast4}`;
    const n = (numbered.get(what) ?? 0) + 1;
    numbered.set(what, n);
    return `${what} ${a.currency} ${n}`;
  });
}

const accountWords = (a: BankAccount) => a.label;

/**
 * `head` and `tail` whole (a read's totals and its notes: an account that could not be read, a consent gone), and as
 * many `body` lines between them as fit in what the model reads back, with `leftOut` saying how many did not.
 */
function fitted(head: string[], body: string[], tail: string[], leftOut: (n: number) => string): string {
  const whole = [...head, ...body, ...tail].join('\n');
  if (whole.length <= TOOL_OUTPUT_LIMIT) return whole;
  let used = [...head, ...tail].join('\n').length + leftOut(body.length).length + 2;
  const kept: string[] = [];
  for (const line of body) {
    if (used + line.length + 1 > TOOL_OUTPUT_LIMIT) break;
    kept.push(line);
    used += line.length + 1;
  }
  // Only notes too long on their own could still pass the limit: clip() is the last guard.
  return clip([...head, ...kept, leftOut(body.length - kept.length), ...tail].join('\n'));
}

const cents = (n: number) => Math.round(n * 100);
const money = (c: number, currency: string, signed = false) =>
  `${signed && c > 0 ? '+' : c < 0 ? '-' : ''}${(Math.abs(c) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

/** The balance a person calls «saldo», by preference: booked first, then available, then whatever the bank gives. */
const BALANCE_ORDER = ['ITBD', 'CLBD', 'ITAV', 'CLAV', 'XPCD', 'OPBD', 'FWAV'];
const BALANCE_WORDS: Record<string, string> = {
  ITBD: 'saldo contable',
  CLBD: 'saldo contable al cierre',
  ITAV: 'saldo disponible',
  CLAV: 'saldo disponible al cierre',
  XPCD: 'saldo previsto',
  OPBD: 'saldo de apertura',
  FWAV: 'saldo disponible a futuro',
};

function pickBalance(balances: EbBalance[]): EbBalance | null {
  const usable = balances.filter((b) => Number.isFinite(b.amount));
  for (const type of BALANCE_ORDER) {
    const b = usable.find((x) => x.type === type);
    if (b) return b;
  }
  return usable[0] ?? null;
}

async function balancesTool(deps: BankDeps, orgId: string, banks: Bank[]) {
  const now = clockOf(deps)().getTime();
  const reads = await Promise.all(
    banks.map((bank) =>
      readBank(deps, orgId, bank, () => true, async (live, account) => {
        const key = `${orgId}/${bank.id}/${bank.version}/${account.uid}/balances`;
        const kept = deps.cache.get<EbBalance[]>(key, now);
        if (kept) return kept;
        const balances = await (await live()).balances(account.uid);
        deps.cache.set(key, balances, now + BALANCES_MS, now);
        return balances;
      }),
    ),
  );
  const lines: string[] = [];
  const notes: string[] = [];
  let read = false;
  for (const r of reads) {
    if (r.gone) {
      notes.push(CONSENT_GONE(r.bank.name));
      continue;
    }
    const shown: string[] = [];
    let empty = 0;
    for (const { account, value, failed } of r.accounts) {
      if (failed) {
        notes.push(`No pude leer la ${accountWords(account)} de ${r.bank.name}.`);
        continue;
      }
      if (!value) continue; // Not read: the bank limited reads (said below).
      const b = pickBalance(value);
      if (!b) {
        notes.push(`${r.bank.name} no da el saldo de la ${accountWords(account)}.`);
        continue;
      }
      read = true;
      if (account.kind === 'savings' && cents(b.amount) === 0) {
        empty += 1;
        continue;
      }
      const words = BALANCE_WORDS[b.type] ?? `saldo ${b.type}`;
      shown.push(`- ${accountWords(account)}: ${money(cents(b.amount), b.currency)} (${words}${b.date ? `, ${b.date.slice(0, 10)}` : ''})`);
    }
    if (empty) shown.push(`- y ${empty} ${empty === 1 ? 'hucha vacía' : 'huchas vacías'}`);
    if (shown.length) lines.push(`${r.bank.name}:`, ...shown);
    if (r.limited) notes.push(RATE_LIMITED(r.bank.name));
  }
  const content = lines.length || notes.length ? fitted([], lines, notes, (n) => `…y ${n} líneas más que no caben aquí.`) : 'No hay cuentas en los bancos conectados.';
  return { content, isError: !read && notes.length > 0 };
}

/** How far back banco_movimientos reads. */
export const MAX_MONTHS_BACK = 24;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The day `months` months before `day` (YYYY-MM-DD). */
const monthsBack = (day: string, months: number) => {
  const [y, m, d] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))];
  return new Date(Date.UTC(y, m - 1 - months, d)).toISOString().slice(0, 10);
};
const validDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** The months from `from` to `to`, as YYYY-MM. */
function monthsOf(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  const end = to.slice(0, 7);
  for (;;) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    out.push(month);
    if (month >= end) return out;
    m += 1;
    if (m > 12) [y, m] = [y + 1, 1];
  }
}

const lastDayOf = (month: string) => {
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

/** Something in a movement's text that looks like an IBAN, cut to its last four. */
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){10,30}\b/g;
const masked = (s: string) => s.replace(IBAN, (m) => `···${m.replace(/ /g, '').slice(-4)}`);

interface Movements {
  items: EbTransaction[];
  cut: boolean;
}

async function movementsTool(deps: BankDeps, orgId: string, banks: Bank[], input: Record<string, unknown>) {
  const nowDate = clockOf(deps)();
  const now = nowDate.getTime();
  const today = madridDay(nowDate);
  const desde = typeof input.desde === 'string' ? input.desde.trim() : '';
  if (!validDay(desde)) throw new ToolError('`desde` tiene que ser una fecha AAAA-MM-DD.');
  // A bank allows a few unattended reads a day: a broad call must not spend them on years nobody asked for.
  const earliest = monthsBack(today, MAX_MONTHS_BACK);
  if (desde < earliest) throw new ToolError(`Solo puedo leer hasta ${MAX_MONTHS_BACK} meses atrás: desde el ${earliest}.`);
  const rawHasta = typeof input.hasta === 'string' && input.hasta.trim() ? input.hasta.trim() : today;
  if (!validDay(rawHasta)) throw new ToolError('`hasta` tiene que ser una fecha AAAA-MM-DD.');
  const hasta = rawHasta > today ? today : rawHasta;
  if (desde > hasta) throw new ToolError('`desde` tiene que ser anterior a `hasta`, y no después de hoy.');

  const bankName = typeof input.banco === 'string' ? input.banco.trim().toLowerCase() : '';
  const chosen = bankName ? banks.filter((b) => b.name.toLowerCase() === bankName) : banks;
  if (!chosen.length) throw new ToolError(`No hay ningún banco ${String(input.banco).trim()} conectado. Los conectados: ${banks.map((b) => b.name).join(', ')}.`);
  const accountName = typeof input.cuenta === 'string' ? input.cuenta.trim().toLowerCase() : '';
  const only = (a: BankAccount) => !accountName || a.label.toLowerCase().includes(accountName);
  // Only the banks with such an account are read: the others are not asked at all.
  const withAccount = chosen.filter((b) => b.accounts.some(only));
  if (!withAccount.length) {
    const names = chosen.flatMap((b) => b.accounts.map((a) => `${accountWords(a)} (${b.name})`));
    throw new ToolError(`No hay ninguna cuenta «${String(input.cuenta).trim()}». Las conectadas: ${names.join('; ')}.`);
  }

  const months = monthsOf(desde, hasta);
  const thisMonth = today.slice(0, 7);
  const reads = await Promise.all(
    withAccount.map((bank) =>
      readBank(deps, orgId, bank, only, async (live, account): Promise<Movements> => {
        const key = (month: string) => `${orgId}/${bank.id}/${bank.version}/${account.uid}/movements/${month}`;
        const kept = new Map(months.map((m) => [m, deps.cache.get<EbTransaction[]>(key(m), now)]));
        const missing = months.filter((m) => !kept.get(m));
        if (!missing.length) return { items: months.flatMap((m) => kept.get(m)!), cut: false };
        // The missing months in one request, whole and up to today: what is kept serves any later range in them.
        const [first, last] = [missing[0]!, missing.at(-1)!];
        const span = monthsOf(`${first}-01`, `${last}-01`);
        const to = lastDayOf(last) < today ? lastDayOf(last) : today;
        const got = await (await live()).transactions(account.uid, `${first}-01`, to, MAX_PAGES);
        const byMonth = new Map(span.map((m) => [m, got.items.filter((t) => t.date.startsWith(m))]));
        // A cut read is not the whole month: used once, never kept.
        if (!got.cut) for (const [m, items] of byMonth) deps.cache.set(key(m), items, now + (m < thisMonth ? CLOSED_MONTH_MS : CURRENT_MONTH_MS), now);
        return { items: months.flatMap((m) => byMonth.get(m) ?? kept.get(m) ?? []), cut: got.cut };
      }),
    ),
  );

  type Line = { date: string; text: string; amount: number; currency: string; where: string };
  const lines: Line[] = [];
  const notes: string[] = [];
  const sources = new Set<string>();
  let read = false;
  for (const r of reads) {
    if (r.gone) {
      notes.push(CONSENT_GONE(r.bank.name));
      continue;
    }
    for (const { account, value, failed } of r.accounts) {
      if (failed) {
        notes.push(`No pude leer la ${accountWords(account)} de ${r.bank.name}.`);
        continue;
      }
      if (!value) continue;
      read = true;
      const where = `${r.bank.name}, ${accountWords(account)}`;
      for (const t of value.items) {
        const day = t.date.slice(0, 10);
        if (!day || day < desde || day > hasta) continue;
        sources.add(where);
        lines.push({ date: day, amount: t.amount, currency: t.currency, where, text: movementText(t) });
      }
      if (value.cut) notes.push(`Hay más movimientos en la ${accountWords(account)} de ${r.bank.name} de los que he podido leer: pide un periodo más corto.`);
    }
    if (r.limited) notes.push(RATE_LIMITED(r.bank.name));
  }

  lines.sort((a, b) => a.date.localeCompare(b.date));
  const several = sources.size > 1;
  const head: string[] = [];
  const body: string[] = [];
  const totalLines: string[] = [];
  if (lines.length) {
    head.push(`Movimientos del ${desde} al ${hasta} (${lines.length}):`);
    for (const l of lines) body.push(several ? `${l.text} · ${l.where}` : l.text);
    const totals = new Map<string, { in: number; out: number }>();
    for (const l of lines) {
      if (!Number.isFinite(l.amount)) continue;
      const t = totals.get(l.currency) ?? { in: 0, out: 0 };
      if (l.amount > 0) t.in += cents(l.amount);
      else t.out += cents(l.amount);
      totals.set(l.currency, t);
    }
    for (const [currency, t] of [...totals].sort(([a], [b]) => a.localeCompare(b))) {
      totalLines.push(`En ${currency}: entradas ${money(t.in, currency, true)}, salidas ${money(t.out, currency, true)}.`);
    }
  } else if (read) {
    head.push(`No hay movimientos del ${desde} al ${hasta}.`);
  }
  const content = fitted(head, body, [...totalLines, ...notes], (n) => `…y ${n} movimientos más que no caben aquí: pide un periodo más corto o una sola cuenta.`);
  return { content, isError: !read && notes.length > 0 };
}

function movementText(t: EbTransaction): string {
  const parts = [t.date.slice(0, 10), Number.isFinite(t.amount) ? money(cents(t.amount), t.currency, true) : `importe desconocido ${t.currency}`];
  if (t.counterparty) parts.push(masked(t.counterparty));
  if (t.concept.trim()) parts.push(masked(t.concept.trim()));
  if (t.mcc) parts.push(`MCC ${t.mcc}`);
  if (t.status === 'PDNG') parts.push('pendiente');
  return parts.join(' · ');
}

// ---- The store ----

interface BankRow {
  id: string;
  hint: string;
  settings: { validUntil?: unknown; accounts?: unknown } | null;
  status: 'ok' | 'failing';
  updated_at: string;
  connected_by: string | null;
}

const accountsOf = (v: unknown): BankAccount[] =>
  Array.isArray(v)
    ? v.flatMap((a: Partial<BankAccount>) =>
        a && typeof a.label === 'string' && typeof a.currency === 'string'
          ? [{ label: a.label, currency: a.currency, ibanLast4: typeof a.ibanLast4 === 'string' ? a.ibanLast4 : null, kind: a.kind === 'savings' ? 'savings' : 'current' } as BankAccount]
          : [],
      )
    : [];

const bankFromRow = (r: BankRow): Bank => ({
  id: r.id,
  name: r.hint,
  status: r.status,
  version: r.updated_at,
  validUntil: typeof r.settings?.validUntil === 'string' ? r.settings.validUntil : '',
  accounts: accountsOf(r.settings?.accounts),
  connectedBy: r.connected_by,
});

/** The BankStore over Supabase with the service role. */
export function supabaseBankStore(admin: SupabaseClient): BankStore {
  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  const banks = () => admin.from('connections');
  const COLUMNS = 'id, hint, settings, status, updated_at, connected_by';
  return {
    async membership(orgId, userId) {
      const r = check(await admin.from('memberships').select('role, display_name').eq('org_id', orgId).eq('user_id', userId).maybeSingle());
      return r ? { role: r.role, displayName: r.display_name } : null;
    },
    inPreview: (orgId) => previewAllowed(admin, orgId, BANK_PROVIDER_ID),
    async banks(orgId) {
      const rows = check(await banks().select(COLUMNS).eq('org_id', orgId).eq('kind', 'account').eq('provider', BANK_PROVIDER_ID).order('created_at').returns<BankRow[]>()) ?? [];
      return rows.map(bankFromRow);
    },
    async saveBank(b) {
      const row = check(
        await banks()
          .upsert(
            {
              org_id: b.orgId,
              kind: 'account',
              provider: BANK_PROVIDER_ID,
              method: 'psd2',
              hint: b.name,
              settings: { validUntil: b.validUntil, accounts: b.accounts },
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
      if (!row) throw new Error('the bank was not saved');
      return row.id;
    },
    async setBankStatus(orgId, id, version, status) {
      check(await banks().update({ status, checked_at: new Date().toISOString() }).eq('org_id', orgId).eq('id', id).eq('provider', BANK_PROVIDER_ID).eq('updated_at', version));
    },
    async removeBank(orgId, id) {
      check(await banks().delete().eq('org_id', orgId).eq('id', id).eq('provider', BANK_PROVIDER_ID));
    },
    async expiring(before) {
      const rows =
        check(
          await banks()
            .select(`${COLUMNS}, org_id, organizations(name)`)
            .eq('kind', 'account')
            .eq('provider', BANK_PROVIDER_ID)
            .eq('status', 'ok')
            .lt('settings->>validUntil', before)
            .order('created_at')
            .returns<(BankRow & { org_id: string; organizations: { name: string } | null })[]>(),
        ) ?? [];
      return rows.flatMap((r) => {
        const b = bankFromRow(r);
        return b.validUntil ? [{ id: b.id, orgId: r.org_id, orgName: r.organizations?.name ?? 'Ghostaff', bank: b.name, validUntil: b.validUntil, version: b.version, connectedBy: b.connectedBy }] : [];
      });
    },
    async owners(orgId) {
      const rows = check(await admin.from('memberships').select('user_id').eq('org_id', orgId).eq('role', 'owner').returns<{ user_id: string }[]>()) ?? [];
      return rows.map((r) => r.user_id);
    },
  };
}
