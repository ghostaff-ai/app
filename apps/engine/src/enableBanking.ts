// Enable Banking (PSD2 aggregator): the HTTP client only. Read-only: nothing
// here moves money. Credentials come from the vault (`appClient(vault, 'banco')`:
// client_id = application id, client_secret = PEM key). Never logs tokens,
// keys or IBANs; the IBAN is reduced to its last four digits on arrival.

import { createSign } from 'node:crypto';
import { log } from './log';

const BASE = 'https://api.enablebanking.com';
const JWT_SECONDS = 3600;

export interface EbApp {
  appId: string;
  privateKey: string;
}

export type EbSessionStatus = 'AUTHORIZED' | 'EXPIRED' | 'REVOKED' | string;

export interface EbBank {
  name: string;
  country: string;
  maxConsentSeconds: number;
}

export interface EbSession {
  sessionId: string;
  /** The bank the person authorised, as Enable Banking names it (`aspsp.name`); null if the answer names none. */
  bank: string | null;
  validUntil: string;
  /** No name: a PSD2 account's `name` is its holder's (the person's full name), never kept. */
  accounts: { uid: string; currency: string; ibanLast4: string | null; kind: 'current' | 'savings' }[];
}

export interface EbBalance {
  type: string;
  amount: number;
  currency: string;
  date: string;
}

export interface EbTransaction {
  /**
   * Signed: negative for a debit. NaN when the bank gave no number (said as «importe desconocido», out of the totals);
   * unsigned when the bank did not say which way it went (`unknownDirection`).
   */
  amount: number;
  /** Set when the bank's `credit_debit_indicator` is neither CRDT nor DBIT: never taken for a credit. */
  unknownDirection?: true;
  currency: string;
  /** Null when the bank gave no date at all. */
  date: string | null;
  counterparty: string | null;
  concept: string;
  mcc: string | null;
  status: string;
}

/** The person's consent is over (401) or was revoked/expired. */
export class EbConsentGone extends Error {
  constructor() {
    super('Enable Banking consent is gone');
    this.name = 'EbConsentGone';
  }
}

export class EbRateLimited extends Error {
  constructor() {
    super('Enable Banking rate limit');
    this.name = 'EbRateLimited';
  }
}

/** Enable Banking said yes (2xx) with something that is not what was asked: never read as «nothing». */
export class EbBadAnswer extends Error {
  constructor(what: string) {
    super(`Enable Banking answered without ${what}`);
    this.name = 'EbBadAnswer';
  }
}

/** The bank itself failed (ASPSP_ERROR): skip that account, the others may work. */
export class EbBankError extends Error {
  constructor() {
    super('The bank answered with an error');
    this.name = 'EbBankError';
  }
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function ebJwt(app: EbApp, now: Date): string {
  const iat = Math.floor(now.getTime() / 1000);
  const head = `${b64({ typ: 'JWT', alg: 'RS256', kid: app.appId })}.${b64({
    iss: 'enablebanking.com',
    aud: 'api.enablebanking.com',
    iat,
    exp: iat + JWT_SECONDS,
  })}`;
  const sig = createSign('RSA-SHA256').update(head).sign(app.privateKey).toString('base64url');
  return `${head}.${sig}`;
}

interface RawTx {
  transaction_amount?: { currency?: string; amount?: string };
  credit_debit_indicator?: string;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
  merchant_category_code?: string | null;
  remittance_information?: string[] | null;
  status?: string;
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
}

/** A number the bank wrote as text (or as a number); NaN for anything else, never 0. */
function amountOf(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string' || !raw.trim()) return NaN;
  return Number(raw);
}

function toTransaction(t: RawTx): EbTransaction {
  const debit = t.credit_debit_indicator === 'DBIT';
  const known = debit || t.credit_debit_indicator === 'CRDT';
  const abs = amountOf(t.transaction_amount?.amount);
  return {
    amount: debit ? -abs : abs,
    ...(known ? {} : { unknownDirection: true as const }),
    currency: t.transaction_amount?.currency ?? '',
    date: t.booking_date || t.value_date || t.transaction_date || null,
    // Which side is the other party depends on the direction: without it, neither (one of them is the holder).
    counterparty: known ? ((debit ? t.creditor?.name : t.debtor?.name) ?? null) : null,
    concept: (t.remittance_information ?? []).join(' '),
    mcc: t.merchant_category_code ?? null,
    status: t.status ?? '',
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `r[key]` when it is a list; else the answer is not one (EbBadAnswer). */
function listOf<T>(r: unknown, key: string): T[] {
  const v = isRecord(r) ? r[key] : undefined;
  if (!Array.isArray(v)) throw new EbBadAnswer(key);
  return v as T[];
}

export class EnableBanking {
  constructor(
    private readonly app: EbApp,
    private readonly f: typeof fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.f(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${ebJwt(this.app, this.now())}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (res.status === 429) throw new EbRateLimited();
    if (res.status === 401) throw new EbConsentGone();
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.status === 400 && err.error === 'ASPSP_ERROR') throw new EbBankError();
      throw new Error(`Enable Banking ${method} failed: ${res.status}`);
    }
    const text = await res.text();
    // Ending a session may answer with nothing; anything else that does not parse is not an answer.
    if (!text.trim() && method === 'DELETE') return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new EbBadAnswer('JSON');
    }
  }

  async banks(country: 'ES'): Promise<EbBank[]> {
    const r = await this.call<unknown>('GET', `/aspsps?country=${country}&psu_type=personal`);
    return listOf<{ name: string; country: string; maximum_consent_validity: number }>(r, 'aspsps').map((a) => ({
      name: a.name,
      country: a.country,
      maxConsentSeconds: a.maximum_consent_validity,
    }));
  }

  async startAuth(p: { bank: string; state: string; redirectUrl: string; validUntil: Date }): Promise<{ url: string }> {
    const r = await this.call<{ url: string }>('POST', '/auth', {
      access: { valid_until: p.validUntil.toISOString() },
      aspsp: { name: p.bank, country: 'ES' },
      state: p.state,
      redirect_url: p.redirectUrl,
      psu_type: 'personal',
    });
    return { url: r.url };
  }

  async createSession(code: string): Promise<EbSession> {
    const r = await this.call<{
      session_id: string;
      access: { valid_until: string };
      aspsp?: { name?: string | null } | null;
      accounts?: {
        uid: string;
        account_id?: { iban?: string } | null;
        currency: string;
        cash_account_type?: string;
      }[];
    }>('POST', '/sessions', { code });
    return {
      sessionId: r.session_id,
      bank: r.aspsp?.name ?? null,
      validUntil: r.access.valid_until,
      accounts: (r.accounts ?? []).map((a) => ({
        uid: a.uid,
        currency: a.currency,
        ibanLast4: a.account_id?.iban ? a.account_id.iban.slice(-4) : null,
        kind: a.cash_account_type === 'SVGS' ? 'savings' : 'current',
      })),
    };
  }

  async session(id: string): Promise<{ status: EbSessionStatus; validUntil: string }> {
    const r = await this.call<{ status: EbSessionStatus; access?: { valid_until?: string } }>('GET', `/sessions/${encodeURIComponent(id)}`);
    return { status: r.status, validUntil: r.access?.valid_until ?? '' };
  }

  async balances(accountUid: string): Promise<EbBalance[]> {
    const r = await this.call<unknown>('GET', `/accounts/${encodeURIComponent(accountUid)}/balances`);
    return listOf<{
      balance_amount?: { currency?: string; amount?: string };
      balance_type: string;
      reference_date?: string | null;
      last_change_date_time?: string | null;
    }>(r, 'balances').map((b) => ({
      type: b.balance_type,
      amount: amountOf(b.balance_amount?.amount),
      currency: b.balance_amount?.currency ?? '',
      date: b.reference_date ?? b.last_change_date_time ?? '',
    }));
  }

  /** Follows `continuation_key` for up to `maxPages` pages; `cut` when more remained. */
  async transactions(accountUid: string, from: string, to: string, maxPages: number): Promise<{ items: EbTransaction[]; cut: boolean }> {
    const items: EbTransaction[] = [];
    let key: string | null = null;
    let cut = true;
    for (let page = 0; page < maxPages; page++) {
      const q = new URLSearchParams({ date_from: from, date_to: to });
      if (key) q.set('continuation_key', key);
      const r = await this.call<unknown>('GET', `/accounts/${encodeURIComponent(accountUid)}/transactions?${q}`);
      items.push(...listOf<RawTx>(r, 'transactions').map(toTransaction));
      const next = (r as { continuation_key?: unknown }).continuation_key;
      key = typeof next === 'string' && next ? next : null;
      if (!key) {
        cut = false;
        break;
      }
    }
    const sideways = items.filter((t) => t.unknownDirection).length;
    if (sideways) log.warn('engine.bank.movement.direction.unknown', { movements: sideways });
    return { items, cut };
  }

  async endSession(id: string): Promise<void> {
    await this.call('DELETE', `/sessions/${encodeURIComponent(id)}`);
  }
}
