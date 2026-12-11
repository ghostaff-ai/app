// MyInvestor read from its operation mails (myInvestorTools.ts): the routes through createApp with in-memory stores, and
// the tools over the fixture subjects with the mailbox and the prices faked. Reading a real mailbox is mail.live.test.ts;
// the store against Postgres, myInvestor.db.test.ts.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { disconnectAccount } from '../src/accounts';
import { createApp } from '../src/app';
import { FinanceCache } from '../src/finance';
import type { FundPrices } from '../src/fundPrices';
import { MailboxRefused } from '../src/mail';
import type { Mailbox, SenderMail } from '../src/mailboxes';
import { type MailSource, type MailSourceRecord, type MyInvestorDeps, myInvestorTools } from '../src/myInvestorTools';
import { NO_TOOLS, restrictTo, TOOL_OUTPUT_LIMIT } from '../src/tools';
import { MemoryVault } from '../src/vault';

const ORG = '10000000-0000-0000-0000-000000000001';
const NOW = new Date('2026-12-11T10:00:00Z');
const HOUR = 3600_000;
const SENDER = 'notificaciones@myinvestor.es';

const SUBJECTS = readFileSync(new URL('./fixtures/finance/mi-subjects.txt', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim());

const mailbox = (id: string, address: string, status: 'ok' | 'failing' = 'ok'): Mailbox => ({
  id,
  address,
  status,
  version: `v-${id}`,
  settings: { host: 'imap.gmail.com', port: 993, user: address, provider: 'gmail' },
});

const TODAY_PRICES: Record<string, { price: number; date: string }> = {
  'MSCI WORLD INDEX P ACC EUR': { price: 14.5, date: '2026-12-10' },
  'VANGUARD US 500 STOCK EUR INV': { price: 380, date: '2026-12-10' },
  'MSCI EMERGING MKT IDX P AC USD': { price: 13.5, date: '2026-12-10' },
};

interface Setup {
  preview?: boolean;
  mailboxes?: Mailbox[];
  /** What each mailbox holds from the sender, or how it fails. */
  mail?: Record<string, string[] | Error>;
  prices?: 'today' | 'failing';
  source?: MailSource | null;
}

function setup(opts: Setup = {}) {
  const clock = { now: NOW.getTime() };
  const now = () => new Date(clock.now);
  const mailboxes = opts.mailboxes ?? [mailbox('m1', 'ana@gmail.com'), mailbox('m2', 'ana@empresa.example')];
  const held = opts.mail ?? { m1: SUBJECTS.slice(8), m2: SUBJECTS };
  const reads: { orgId: string; mailboxId: string; sender: string; since: string }[] = [];
  const statuses: { id: string; version: string; status: string }[] = [];
  const saved: MailSourceRecord[] = [];
  const removed: string[] = [];
  let source: MailSource | null = opts.source === undefined ? null : opts.source;
  const priceAsks: string[] = [];
  const mail: SenderMail = {
    async subjects(orgId, m, sender, since) {
      reads.push({ orgId, mailboxId: m.id, sender, since });
      const h = held[m.id];
      if (h instanceof Error) throw h;
      return h ?? [];
    },
  };
  const prices: FundPrices = {
    async price(fund, currency) {
      priceAsks.push(`${fund}/${currency}`);
      if (opts.prices === 'failing') return null;
      return TODAY_PRICES[fund] ?? null;
    },
  };
  const deps: MyInvestorDeps = {
    store: {
      membership: async (_org, user) => (user === 'ana' ? { role: 'owner', displayName: 'Ana' } : user === 'bea' ? { role: 'member', displayName: 'Bea' } : null),
      inPreview: async () => opts.preview ?? true,
      source: async (orgId) => (orgId === ORG ? source : null),
      saveSource: async (r) => {
        saved.push(r);
        source = { id: source?.id ?? 's1', mailboxId: r.mailboxId, status: 'ok', version: r.at };
        return source.id;
      },
      removeSource: async (orgId) => {
        removed.push(orgId);
        source = null;
      },
    },
    mailboxes: {
      mailboxes: async (orgId) => (orgId === ORG ? mailboxes : []),
      setMailboxStatus: async (_org, id, version, status) => {
        statuses.push({ id, version, status });
        const m = mailboxes.find((x) => x.id === id && x.version === version);
        if (m) m.status = status;
      },
    },
    mail,
    prices,
    cache: new FinanceCache(),
    now,
  };
  const app = createApp({
    store: {} as never,
    vault: new MemoryVault(),
    checks: {} as never,
    userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
    chat: { chat: {} as never, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
    accounts: {} as never,
    actions: {} as never,
    myInvestor: deps,
  });
  const call = async (user: string, method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, headers: { Authorization: `Bearer token-${user}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  return { deps, call, reads, statuses, saved, removed, clock, priceAsks, mailboxes, source: () => source };
}

const CONNECTED: MailSource = { id: 's1', mailboxId: 'm2', status: 'ok', version: '2026-12-10T09:00:00.000Z' };
const run = async (s: ReturnType<typeof setup>, name: string, input: unknown = {}) => (await myInvestorTools(s.deps, ORG)).run(name, input);

describe('connecting MyInvestor', () => {
  it('refuses a body too big to be one before reading it', async () => {
    const s = setup();
    expect(await s.call('ana', 'POST', '/connections/mail-sources/myinvestor', { orgId: ORG, pad: 'x'.repeat(17 * 1024) })).toMatchObject({ status: 413, json: { error: 'too_big' } });
    expect(s.reads).toEqual([]);
  });

  it('is for owners of an organisation in its preview only', async () => {
    const out = setup({ preview: false });
    expect(await out.call('ana', 'POST', '/connections/mail-sources/myinvestor', { orgId: ORG })).toMatchObject({ status: 403, json: { error: 'not_in_preview' } });
    const s = setup();
    expect(await s.call('bea', 'POST', '/connections/mail-sources/myinvestor', { orgId: ORG })).toMatchObject({ status: 403, json: { error: 'not_owner' } });
    expect(await s.call('ana', 'POST', '/connections/mail-sources/myinvestor', { orgId: 'nope' })).toMatchObject({ status: 400 });
    expect(await s.call('ana', 'POST', '/connections/mail-sources/correo', { orgId: ORG })).toMatchObject({ status: 404, json: { error: 'not_found' } });
    expect(out.reads).toEqual([]);
    expect(s.reads).toEqual([]);
  });

  it('keeps the working mailbox with the most mail from MyInvestor, and nothing secret', async () => {
    const s = setup({ mailboxes: [mailbox('m1', 'ana@gmail.com'), mailbox('m2', 'ana@empresa.example'), mailbox('m3', 'vieja@example.com', 'failing')] });
    const res = await s.call('ana', 'POST', '/connections/mail-sources/myinvestor', { orgId: ORG });
    expect(res).toEqual({ status: 201, json: { id: 's1', mailboxId: 'm2' } });
    expect(s.reads.map((r) => r.mailboxId).sort()).toEqual(['m1', 'm2']);
    expect(s.reads.every((r) => r.orgId === ORG && r.sender === SENDER && r.since === '2015-01-01')).toBe(true);
    expect(s.saved).toEqual([{ orgId: ORG, provider: 'myinvestor', mailboxId: 'm2', connectedBy: 'ana', connectedByName: 'Ana', at: NOW.toISOString() }]);
  });

  it('refuses with no_mail when no mailbox has mail from MyInvestor', async () => {
    const s = setup({ mail: { m1: [], m2: [] } });
    expect(await s.call('ana', 'POST', '/connections/mail-sources/myinvestor', { orgId: ORG })).toEqual({
      status: 409,
      json: { error: 'no_mail', message: 'No encontramos correos de MyInvestor en tus buzones conectados.' },
    });
    const none = setup({ mailboxes: [] });
    expect(await none.call('ana', 'POST', '/connections/mail-sources/myinvestor', { orgId: ORG })).toMatchObject({ status: 409, json: { error: 'no_mail' } });
    expect(s.saved).toEqual([]);
    expect(none.saved).toEqual([]);
  });

  it('a mailbox that refuses its password turns failing and is passed over; one that cannot be reached is not mistaken for no mail', async () => {
    const s = setup({ mail: { m1: new MailboxRefused('auth'), m2: SUBJECTS } });
    expect(await s.call('ana', 'POST', '/connections/mail-sources/myinvestor', { orgId: ORG })).toMatchObject({ status: 201, json: { mailboxId: 'm2' } });
    expect(s.statuses).toEqual([{ id: 'm1', version: 'v-m1', status: 'failing' }]);

    const down = setup({ mail: { m1: [], m2: new MailboxRefused('unreachable') } });
    expect(await down.call('ana', 'POST', '/connections/mail-sources/myinvestor', { orgId: ORG })).toMatchObject({ status: 502, json: { error: 'mail_unavailable' } });
    expect(down.statuses).toEqual([]);
    expect(down.saved).toEqual([]);
  });

  it('is removed by an owner, even out of the preview, and never through the signed-in accounts’ route', async () => {
    const s = setup({ preview: false, source: CONNECTED });
    expect((await s.call('bea', 'DELETE', `/connections/mail-sources/myinvestor?org=${ORG}`)).status).toBe(403);
    expect(await s.call('ana', 'DELETE', `/connections/mail-sources/myinvestor?org=${ORG}`)).toEqual({ status: 200, json: { ok: true } });
    expect(s.removed).toEqual([ORG]);
    expect((await s.call('ana', 'DELETE', `/connections/mail-sources/myinvestor?org=${ORG}`)).status).toBe(404);
    await expect(disconnectAccount({} as never, 'ana', ORG, 'myinvestor')).rejects.toMatchObject({ status: 400 });
  });

  it('answers 503 where it is off', async () => {
    const app = createApp({
      store: {} as never,
      vault: new MemoryVault(),
      checks: {} as never,
      userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
      chat: { chat: {} as never, writerFor: async () => async () => {}, toolsFor: async () => NO_TOOLS },
      accounts: {} as never,
      actions: {} as never,
    });
    const res = await app.request('/connections/mail-sources/myinvestor', { method: 'POST', headers: { Authorization: 'Bearer token-ana', 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId: ORG }) });
    expect(res.status).toBe(503);
  });
});

describe('the MyInvestor tools', () => {
  it('belong to `myinvestor`, only read, and an agent with every account does not get them', async () => {
    const s = setup({ source: CONNECTED });
    const tools = await myInvestorTools(s.deps, ORG);
    expect(tools.specs.map((t) => t.name)).toEqual(['myinvestor_cartera', 'myinvestor_movimientos']);
    expect(tools.specs.every((t) => !tools.writes(t.name))).toBe(true);
    expect(tools.providerOf?.('myinvestor_cartera')).toBe('myinvestor');
    expect(tools.accountProviders).toEqual(['myinvestor']);
    expect(restrictTo(tools, null).specs).toEqual([]);
    expect((await restrictTo(tools, null).run('myinvestor_cartera', {})).isError).toBe(true);
    expect(restrictTo(tools, ['myinvestor']).specs).toHaveLength(2);
  });

  it('none without MyInvestor connected, or with it failing', async () => {
    expect(await myInvestorTools(setup().deps, ORG)).toBe(NO_TOOLS);
    expect(await myInvestorTools(setup({ source: { ...CONNECTED, status: 'failing' } }).deps, ORG)).toBe(NO_TOOLS);
  });

  it('myinvestor_cartera values each fund at today’s price, with its gain and the totals per currency', async () => {
    const s = setup({ source: CONNECTED });
    const out = await run(s, 'myinvestor_cartera');
    expect(out.isError).toBe(false);
    expect(out.content.split('\n')).toEqual([
      'Tus fondos en MyInvestor, según sus correos de operaciones (3):',
      '- MSCI EMERGING MKT IDX P AC USD: 7,5 participaciones · invertido 99,99 USD · valor 101,25 USD (valor a 10 de diciembre) · ganancia +1,26 USD',
      '- MSCI WORLD INDEX P ACC EUR: 21,029 participaciones · invertido 299,99 EUR · valor 304,92 EUR (valor a 10 de diciembre) · ganancia +4,93 EUR',
      '- VANGUARD US 500 STOCK EUR INV: 4,2 participaciones · invertido 1584,53 EUR · valor 1596,00 EUR (valor a 10 de diciembre) · ganancia +11,47 EUR',
      'Total en EUR: invertido 1884,52 EUR · valor 1900,92 EUR · ganancia +16,40 EUR',
      'Total en USD: invertido 99,99 USD · valor 101,25 USD · ganancia +1,26 USD',
      // The fixture's Pictet starts with a redemption: its purchase is not in the mails, so it is no position.
      'Historial incompleto: falta la compra de PICTET CHINA INDEX R ACC EUR en tus correos.',
    ]);
    expect(s.reads).toEqual([{ orgId: ORG, mailboxId: 'm2', sender: SENDER, since: '2015-01-01' }]);
  });

  it('myinvestor_cartera without today’s prices values each fund at its last operation’s price, and says so', async () => {
    const s = setup({ source: CONNECTED, prices: 'failing' });
    const out = await run(s, 'myinvestor_cartera');
    expect(out.content).toContain(
      '- MSCI WORLD INDEX P ACC EUR: 21,029 participaciones · invertido 299,99 EUR · valor 300,08 EUR (precio de la última compra, del 8 de diciembre) · ganancia +0,09 EUR',
    );
    expect(out.content).toContain('Total en EUR: invertido 1884,52 EUR · valor 1884,61 EUR · ganancia +0,09 EUR');
  });

  it('a fund without today’s price is not asked again for ten minutes, so a hung source never stalls every call', async () => {
    const s = setup({ source: CONNECTED, prices: 'failing' });
    await run(s, 'myinvestor_cartera');
    expect(s.priceAsks).toHaveLength(3);
    s.clock.now += 9 * 60_000;
    await run(s, 'myinvestor_cartera');
    expect(s.priceAsks).toHaveLength(3);
    s.clock.now += 2 * 60_000;
    await run(s, 'myinvestor_cartera');
    expect(s.priceAsks).toHaveLength(6);
  });

  it('an operation mail it cannot understand is counted and said, never guessed', async () => {
    const broken = [
      '** MYINVESTOR **CONFIRMACIÓN DE OPERACIÓN DE VALORES : XXXXXX6832 # 08/12/2026 # SUSCRIPCION # MSCI WORLD INDEX P ACC EUR # TIT: muchas # PRE: 14.27 # 299.99 EUR',
      '** MYINVESTOR **CONFIRMACION DE OPERACION DE VALORES : XXXXXX6832 # 31/02/2026 # TRASPASO # OTRO FONDO # TIT: 1 # PRE: 1 # 1 EUR',
    ];
    const s = setup({ source: CONNECTED, mail: { m2: [...SUBJECTS, ...broken] } });
    const cartera = await run(s, 'myinvestor_cartera');
    expect(cartera.content.split('\n').at(-1)).toBe('2 correos de operación no se entendieron: lo de arriba puede no estar completo.');
    expect(cartera.content).not.toContain('muchas');
    const moves = await run(s, 'myinvestor_movimientos', { desde: '2026-01-01' });
    expect(moves.content.split('\n').at(-1)).toBe('2 correos de operación no se entendieron: lo de arriba puede no estar completo.');
    const one = setup({ source: CONNECTED, mail: { m2: [...SUBJECTS, broken[0]!] } });
    expect((await run(one, 'myinvestor_cartera')).content.split('\n').at(-1)).toBe('1 correo de operación no se entendió: lo de arriba puede no estar completo.');
    // A newsletter is no operation: never counted.
    expect((await run(setup({ source: CONNECTED }), 'myinvestor_cartera')).content).not.toContain('no se entend');
  });

  it('myinvestor_cartera says a sale when the last operation of a fund was one, and drops a fund sold whole', async () => {
    const op = (date: string, kind: string, fund: string, units: string, price: string, amount: string) =>
      `** MYINVESTOR **CONFIRMACIÓN DE OPERACIÓN DE VALORES : XXXXXX6832 # ${date} # ${kind} # ${fund} # TIT: ${units} # PRE: ${price} # ${amount} EUR`;
    const s = setup({
      source: CONNECTED,
      prices: 'failing',
      mail: {
        m2: [
          op('01/10/2026', 'SUSCRIPCION', 'FONDO A', '10', '10.00', '100.00'),
          op('02/10/2026', 'SUSCRIPCION', 'FONDO B', '5', '20.00', '100.00'),
          op('15/11/2026', 'REEMBOLSO', 'FONDO A', '4', '12.50', '50.00'),
          op('16/11/2026', 'REEMBOLSO', 'FONDO B', '5', '22.00', '110.00'),
        ],
      },
    });
    const out = await run(s, 'myinvestor_cartera');
    expect(out.content.split('\n')).toEqual([
      'Tus fondos en MyInvestor, según sus correos de operaciones (1):',
      '- FONDO A: 6 participaciones · invertido 60,00 EUR · valor 75,00 EUR (precio de la última venta, del 15 de noviembre) · ganancia +15,00 EUR',
      'Total en EUR: invertido 60,00 EUR · valor 75,00 EUR · ganancia +15,00 EUR',
    ]);
  });

  it('myinvestor_cartera with no fund in the mails says so', async () => {
    const s = setup({ source: CONNECTED, mail: { m2: SUBJECTS.slice(4) } });
    expect(await run(s, 'myinvestor_cartera')).toEqual({ content: 'No tienes fondos en MyInvestor según sus correos de operaciones.', isError: false });
  });

  it('myinvestor_movimientos lists operations, transfers and interest since a day, by date, with totals per kind', async () => {
    const s = setup({ source: CONNECTED });
    const out = await run(s, 'myinvestor_movimientos', { desde: '2026-11-01' });
    expect(out.isError).toBe(false);
    expect(out.content.split('\n')).toEqual([
      'Movimientos de MyInvestor desde el 2026-11-01 (7):',
      '2026-11-09 · venta · PICTET CHINA INDEX R ACC EUR · 3,70522 participaciones a 129,78 EUR · 480,86 EUR',
      '2026-11-29 · transferencia recibida · +1000,00 EUR',
      '2026-11-30 · intereses · +0,36 EUR',
      '2026-12-03 · compra · MSCI EMERGING MKT IDX P AC USD · 7,5 participaciones a 13,332 USD · 99,99 USD',
      '2026-12-04 · transferencia enviada · -300,00 EUR',
      '2026-12-05 · compra · VANGUARD US 500 STOCK EUR INV · 4,2 participaciones a 377,27 EUR · 1584,53 EUR',
      '2026-12-08 · compra · MSCI WORLD INDEX P ACC EUR · 21,029 participaciones a 14,27 EUR · 299,99 EUR',
      'Compras: 1884,52 EUR; 99,99 USD.',
      'Ventas: 480,86 EUR.',
      'Transferencias recibidas: 1000,00 EUR.',
      'Transferencias enviadas: 300,00 EUR.',
      'Intereses: 0,36 EUR.',
    ]);
    expect(await run(s, 'myinvestor_movimientos', { desde: '2026-12-10' })).toEqual({ content: 'No hay movimientos de MyInvestor desde el 2026-12-10.', isError: false });
  });

  it('myinvestor_movimientos refuses a day that is not one, or is after today', async () => {
    const s = setup({ source: CONNECTED });
    for (const input of [{}, { desde: '1/11/2026' }, { desde: '2026-02-30' }, { desde: 20261101 }]) {
      expect(await run(s, 'myinvestor_movimientos', input)).toEqual({ content: '`desde` tiene que ser una fecha AAAA-MM-DD.', isError: true });
    }
    expect(await run(s, 'myinvestor_movimientos', { desde: '2026-12-12' })).toEqual({ content: '`desde` no puede ser después de hoy.', isError: true });
    expect(s.reads).toEqual([]);
  });

  it('a read too long to show whole keeps its totals, and says how many movements it left out', async () => {
    const many = Array.from(
      { length: 400 },
      (_, i) => `** MYINVESTOR **CONFIRMACIÓN DE OPERACIÓN DE VALORES : XXXXXX6832 # ${String(1 + (i % 28)).padStart(2, '0')}/10/2026 # SUSCRIPCION # FONDO CON UN NOMBRE BASTANTE LARGO ${i} # TIT: 1 # PRE: 1.00 # 1.00 EUR`,
    );
    const s = setup({ source: CONNECTED, mail: { m2: many } });
    const out = await run(s, 'myinvestor_movimientos', { desde: '2026-10-01' });
    expect(out.content.length).toBeLessThanOrEqual(TOOL_OUTPUT_LIMIT);
    expect(out.content.split('\n').at(-1)).toBe('Compras: 400,00 EUR.');
    const shown = out.content.split('\n').filter((l) => l.startsWith('2026-10-')).length;
    expect(shown).toBeGreaterThan(0);
    expect(out.content).toContain(`…y ${400 - shown} movimientos más que no caben aquí: pide desde un día más reciente.`);
  });

  it('reads the mailbox and the prices once an hour, and never shows an account number, an address or a subject', async () => {
    const s = setup({ source: CONNECTED });
    const outputs = [await run(s, 'myinvestor_cartera'), await run(s, 'myinvestor_movimientos', { desde: '2026-01-01' }), await run(s, 'myinvestor_cartera')];
    expect(s.reads).toHaveLength(1);
    expect(s.priceAsks).toHaveLength(3);
    s.clock.now += HOUR;
    await run(s, 'myinvestor_cartera');
    expect(s.reads).toHaveLength(2);
    expect(s.priceAsks).toHaveLength(6);
    for (const o of outputs) {
      expect(o.content).not.toMatch(/XXXXXX|683[12]|@|MYINVESTOR \*\*|CONFIRMACI/);
    }
  });

  it('a mailbox gone, failing or refusing its password: the tools say to reconnect it', async () => {
    const MAIL_GONE = { content: 'No puedo leer tu correo: reconéctalo en Conexiones.', isError: true };
    const gone = setup({ source: { ...CONNECTED, mailboxId: 'm9' } });
    expect(await run(gone, 'myinvestor_cartera')).toEqual(MAIL_GONE);
    const failing = setup({ source: CONNECTED, mailboxes: [mailbox('m2', 'ana@empresa.example', 'failing')] });
    expect(await run(failing, 'myinvestor_movimientos', { desde: '2026-11-01' })).toEqual(MAIL_GONE);
    expect(failing.reads).toEqual([]);
    const refused = setup({ source: CONNECTED, mail: { m2: new MailboxRefused('auth') } });
    expect(await run(refused, 'myinvestor_cartera')).toEqual(MAIL_GONE);
    expect(refused.statuses).toEqual([{ id: 'm2', version: 'v-m2', status: 'failing' }]);
    const down = setup({ source: CONNECTED, mail: { m2: new MailboxRefused('unreachable') } });
    expect(await run(down, 'myinvestor_cartera')).toEqual({ content: 'No he podido leer tu correo ahora mismo. Prueba otra vez en un momento.', isError: true });
    expect(down.statuses).toEqual([]);
  });
});
