import { createVerify, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EbBadAnswer, EbBankError, EbConsentGone, EbRateLimited, EnableBanking, ebJwt } from '../src/enableBanking';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/finance/${n}.json`, import.meta.url), 'utf8'));
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const app = { appId: 'app-123', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
const NOW = new Date('2026-12-11T10:00:00Z');

type Call = { url: string; method: string; body: string; auth: string };
function fakeFetch(answers: Array<{ status?: number; json?: unknown }>) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const h = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: String(url), method: init.method ?? 'GET', body: String(init.body ?? ''), auth: h.Authorization ?? '' });
    const a = answers.shift() ?? { json: {} };
    return new Response(a.status === 204 ? null : JSON.stringify(a.json ?? {}), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const client = (answers: Array<{ status?: number; json?: unknown }>) => {
  const { f, calls } = fakeFetch(answers);
  return { eb: new EnableBanking(app, f, () => NOW), calls };
};

describe('ebJwt', () => {
  it('is RS256 with kid, claims for one hour, signature checks with the public key', () => {
    const jwt = ebJwt(app, NOW);
    const [h = '', c = '', s = ''] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'RS256', kid: 'app-123' });
    const iat = Math.floor(NOW.getTime() / 1000);
    expect(JSON.parse(Buffer.from(c, 'base64url').toString())).toEqual({
      iss: 'enablebanking.com',
      aud: 'api.enablebanking.com',
      iat,
      exp: iat + 3600,
    });
    expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);
  });
});

describe('EnableBanking', () => {
  it('lists banks with the bearer token', async () => {
    const { eb, calls } = client([{ json: fx('eb-banks') }]);
    expect(await eb.banks('ES')).toEqual([
      { name: 'Banco Ejemplo', country: 'ES', maxConsentSeconds: 15552000 },
      { name: 'Neobanco Ficticio', country: 'ES', maxConsentSeconds: 7776000 },
    ]);
    expect((calls[0] as Call).url).toBe('https://api.enablebanking.com/aspsps?country=ES&psu_type=personal');
    expect((calls[0] as Call).auth).toBe(`Bearer ${ebJwt(app, NOW)}`);
  });

  it('startAuth posts the consent request and returns the url', async () => {
    const { eb, calls } = client([{ json: { url: 'https://auth.enablebanking.com/x', authorization_id: 'a' } }]);
    const r = await eb.startAuth({ bank: 'Banco Ejemplo', state: 's1', redirectUrl: 'https://e/cb', validUntil: new Date('2027-06-01T00:00:00Z') });
    expect(r).toEqual({ url: 'https://auth.enablebanking.com/x' });
    expect((calls[0] as Call).method).toBe('POST');
    expect((calls[0] as Call).url).toBe('https://api.enablebanking.com/auth');
    expect(JSON.parse((calls[0] as Call).body)).toEqual({
      access: { valid_until: '2027-06-01T00:00:00.000Z' },
      aspsp: { name: 'Banco Ejemplo', country: 'ES' },
      state: 's1',
      redirect_url: 'https://e/cb',
      psu_type: 'personal',
    });
  });

  it('createSession keeps only the last four of the IBAN and the account kind', async () => {
    const { eb, calls } = client([{ json: fx('eb-session') }]);
    const s = await eb.createSession('code-1');
    expect(JSON.parse((calls[0] as Call).body)).toEqual({ code: 'code-1' });
    expect(s).toEqual({
      sessionId: 'sess-0001',
      bank: 'Banco Ejemplo',
      validUntil: '2027-06-09T10:00:00Z',
      accounts: [
        { uid: 'uid-cc', currency: 'EUR', ibanLast4: '5678', kind: 'current' },
        { uid: 'uid-sv', currency: 'EUR', ibanLast4: null, kind: 'savings' },
      ],
    });
    expect(JSON.stringify(s)).not.toContain('ES0000');
  });

  it('createSession says no bank when the answer names none', async () => {
    const { aspsp: _aspsp, ...rest } = fx('eb-session');
    const { eb } = client([{ json: rest }]);
    expect((await eb.createSession('code-1')).bank).toBeNull();
  });

  it('session returns status and validity as the bank reports them', async () => {
    const { eb } = client([{ json: { status: 'AUTHORIZED', access: { valid_until: '2027-01-01T00:00:00Z' } } }]);
    expect(await eb.session('s')).toEqual({ status: 'AUTHORIZED', validUntil: '2027-01-01T00:00:00Z' });
    const gone = client([{ json: { status: 'EXPIRED', access: { valid_until: '2026-01-01T00:00:00Z' } } }]);
    expect((await gone.eb.session('s')).status).toBe('EXPIRED');
  });

  it('balances are numbers', async () => {
    const { eb, calls } = client([{ json: fx('eb-balances') }]);
    expect(await eb.balances('uid-cc')).toEqual([
      { type: 'CLBD', amount: 1234.56, currency: 'EUR', date: '2026-12-10' },
      { type: 'ITAV', amount: -20, currency: 'EUR', date: '2026-12-10T09:30:00Z' },
    ]);
    expect((calls[0] as Call).url).toBe('https://api.enablebanking.com/accounts/uid-cc/balances');
  });

  it('transactions follow continuation_key, sign the amount and pick the counterparty', async () => {
    const { eb, calls } = client([{ json: fx('eb-transactions-1') }, { json: fx('eb-transactions-2') }]);
    const r = await eb.transactions('uid-cc', '2026-12-01', '2026-12-10', 5);
    expect(r.cut).toBe(false);
    expect(calls).toHaveLength(2);
    expect((calls[0] as Call).url).toBe('https://api.enablebanking.com/accounts/uid-cc/transactions?date_from=2026-12-01&date_to=2026-12-10');
    expect((calls[1] as Call).url).toContain('continuation_key=k2');
    expect(r.items).toEqual([
      { amount: -12.5, currency: 'EUR', date: '2026-12-01', counterparty: 'Supermercado Ficticio', concept: 'COMPRA TARJETA 0000', mcc: '5411', status: 'BOOK' },
      { amount: 1500, currency: 'EUR', date: '2026-12-03', counterparty: 'Empresa Inventada SL', concept: 'NOMINA', mcc: null, status: 'BOOK' },
      { amount: -3, currency: 'EUR', date: '2026-12-04', counterparty: null, concept: '', mcc: null, status: 'PDNG' },
    ]);
  });

  it('stops at maxPages with cut: true', async () => {
    const { eb, calls } = client([{ json: fx('eb-transactions-1') }, { json: fx('eb-transactions-2') }]);
    const r = await eb.transactions('uid-cc', '2026-12-01', '2026-12-10', 1);
    expect(calls).toHaveLength(1);
    expect(r.cut).toBe(true);
    expect(r.items).toHaveLength(1);
  });

  it('endSession deletes', async () => {
    const { eb, calls } = client([{ status: 200 }]);
    await eb.endSession('s9');
    expect((calls[0] as Call)).toMatchObject({ method: 'DELETE', url: 'https://api.enablebanking.com/sessions/s9' });
  });

  it('a 2xx that does not parse, or lacks what was asked, throws instead of reading as nothing', async () => {
    const raw = (body: string) => new EnableBanking(app, (async () => new Response(body, { status: 200 })) as unknown as typeof fetch, () => NOW);
    await expect(raw('<html>oops</html>').balances('u')).rejects.toBeInstanceOf(EbBadAnswer);
    await expect(raw('').transactions('u', '2026-12-01', '2026-12-10', 3)).rejects.toBeInstanceOf(EbBadAnswer);
    await expect(raw('{}').transactions('u', '2026-12-01', '2026-12-10', 3)).rejects.toBeInstanceOf(EbBadAnswer);
    await expect(raw('{}').balances('u')).rejects.toBeInstanceOf(EbBadAnswer);
    await expect(raw('{}').banks('ES')).rejects.toBeInstanceOf(EbBadAnswer);
    await expect(raw('null').banks('ES')).rejects.toBeInstanceOf(EbBadAnswer);
    // Ending a session may answer with nothing at all.
    await expect(raw('').endSession('s')).resolves.toBeUndefined();
  });

  it('an amount missing or not a number is NaN, a movement without a date has none, an unknown direction is never a credit', async () => {
    const tx = (over: Record<string, unknown>) => ({ transaction_amount: { currency: 'EUR', amount: '5.00' }, credit_debit_indicator: 'DBIT', booking_date: '2026-12-02', status: 'BOOK', ...over });
    const { eb } = client([
      {
        json: {
          transactions: [
            tx({ transaction_amount: { currency: 'EUR' } }),
            tx({ transaction_amount: { currency: 'EUR', amount: 'abc' } }),
            tx({ transaction_amount: { currency: 'EUR', amount: '' } }),
            tx({ booking_date: null }),
            tx({ credit_debit_indicator: 'SIDEWAYS', debtor: { name: 'Ana Titular Pérez' } }),
          ],
        },
      },
    ]);
    const { items } = await eb.transactions('u', '2026-12-01', '2026-12-10', 3);
    expect(items.slice(0, 3).map((t) => t.amount)).toEqual([NaN, NaN, NaN]);
    expect(items[3]!.date).toBeNull();
    expect(items[4]).toMatchObject({ amount: 5, unknownDirection: true, counterparty: null });
    expect(items[0]!.unknownDirection).toBeUndefined();
  });

  it('maps errors: 429, 401, ASPSP_ERROR', async () => {
    await expect(client([{ status: 429 }]).eb.balances('u')).rejects.toBeInstanceOf(EbRateLimited);
    await expect(client([{ status: 401, json: { code: 401 } }]).eb.balances('u')).rejects.toBeInstanceOf(EbConsentGone);
    await expect(
      client([{ status: 400, json: { code: 400, message: 'Error interacting with ASPSP', error: 'ASPSP_ERROR' } }]).eb.balances('u'),
    ).rejects.toBeInstanceOf(EbBankError);
    await expect(client([{ status: 400, json: { error: 'OTHER' } }]).eb.balances('u')).rejects.not.toBeInstanceOf(EbBankError);
  });
});
