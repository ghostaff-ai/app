// Trade Republic's tools (docs/plans/ongoing/personal-finance.md, Task 11): the portfolio, the cash and the movements,
// read through the client (tradeRepublic.ts) with the session the connection keeps in the vault (brokers.ts). Only
// reading: nothing here can place an order or move money.
//
// Each read takes the stored cookies through `fresh` first and writes the jar back when it changed, `@deviceId` and
// `@sessionAt` with it, unless someone stored another session meanwhile (a new login); reads at once share one
// `fresh`. A session that is over (TrSessionGone) turns the connection failing (markSessionGone); any
// other failure, Trade Republic down or its answers changed, is said as a passing one and leaves the row as it is.
// What is read is kept in this process (FinanceCache): the portfolio and the cash 15 minutes, the movements an hour,
// under the row's version, so a new login never reads what the old one kept.

import { type Broker, type BrokerDeps, markSessionGone, readTrSecret, type TrSecret, TR_PROVIDER_ID, writeTrSecret } from './brokers';
import { cents, clockOf, fitted, madridDay, maskIbans, MAX_MONTHS_BACK, money, monthsBack, validDay } from './finance';
import { log, nameOnly } from './log';
import { type TrCookies, type TrPosition, TrSessionGone, type TrTransaction } from './tradeRepublic';
import { type AgentTools, NO_TOOLS, step, ToolError, type ToolSpec, WORKING } from './tools';

const MINUTE = 60_000;
const PORTFOLIO_MS = 15 * MINUTE;
const CASH_MS = 15 * MINUTE;
const MOVEMENTS_MS = 60 * MINUTE;

const SESSION_GONE = 'Trade Republic pide aprobar el acceso otra vez: en Conexiones, «Volver a conectar» y apruébalo en su app.';
const NOT_CONNECTED = 'Trade Republic no está bien conectado: vuelve a conectarlo en Conexiones.';
const DOWN = 'Trade Republic no ha contestado o ha fallado. Prueba otra vez en un momento.';
/** Every output while the connection is failing: nothing of Trade Republic is in the figures. */
const NOT_IN_FIGURES = 'Trade Republic pide aprobar el acceso otra vez: no está en estas cifras.';

const SPECS: ToolSpec[] = [
  {
    name: 'tr_cartera',
    description:
      'Lee la cartera de Trade Republic: por posición, cantidad, precio medio de compra, precio ahora, valor y ganancia (en euros y en %); ' +
      'al final, el total de lo invertido, el valor y la ganancia en EUR. Una posición sin precio ahora mismo se dice y queda fuera del total. Solo lee: nunca compra, vende ni mueve dinero.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'tr_efectivo',
    description: 'Lee el efectivo de la cuenta de Trade Republic, en cada moneda. Cada importe va en su moneda: nunca sumes monedas distintas. Solo lee: nunca mueve dinero.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'tr_movimientos',
    description:
      'Lee los movimientos de Trade Republic desde un día, del más antiguo al más reciente: fecha, importe con signo (negativo, sale dinero) y moneda, qué es y su detalle; ' +
      'al final, lo que entró y salió en cada moneda. Solo lee: nunca mueve dinero.',
    input_schema: {
      type: 'object',
      properties: { desde: { type: 'string', description: `Primer día, AAAA-MM-DD; como mucho ${MAX_MONTHS_BACK} meses atrás.` } },
      required: ['desde'],
    },
  },
];

const STEPS: Record<string, string> = { tr_cartera: 'Mirando tu cartera', tr_efectivo: 'Mirando tu efectivo', tr_movimientos: 'Mirando tus movimientos de Trade Republic' };

/**
 * The Trade Republic tools of an organisation that has it connected. All three only read; `providerOf` is
 * `traderepublic`, an explicit-grant connector, so only an agent an owner gave it gets them (tools.ts, restrictTo).
 * While the connection is failing nothing is read, and every tool says Trade Republic is not in the figures, so the
 * agent never answers as if it had nothing there.
 */
export async function tradeRepublicTools(deps: BrokerDeps, orgId: string): Promise<AgentTools> {
  const broker = await deps.store.broker(orgId);
  if (!broker) return NO_TOOLS;
  const failing = broker.status !== 'ok';
  const known = new Set(SPECS.map((s) => s.name));
  return {
    specs: SPECS,
    accounts: [
      failing
        ? 'Trade Republic: pide aprobar el acceso otra vez en Conexiones; no se puede leer (herramientas tr_*)'
        : 'Trade Republic: cartera, efectivo y movimientos, solo leer (herramientas tr_*)',
    ],
    accountProviders: [TR_PROVIDER_ID],
    providerOf: (name) => (known.has(name) ? TR_PROVIDER_ID : undefined),
    stepFor: (name) => step(STEPS[name] ?? WORKING.text, 'money'),
    writes: (name) => !known.has(name),
    actionFor: (name) => STEPS[name] ?? name,
    editableFor: () => [],
    async run(name, input) {
      if (!known.has(name)) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      if (failing) return { content: NOT_IN_FIGURES, isError: true };
      try {
        if (name === 'tr_cartera') return { content: portfolioText(await portfolio(deps, orgId, broker)), isError: false };
        if (name === 'tr_efectivo') return { content: cashText(await cash(deps, orgId, broker)), isError: false };
        const desde = desdeOf(deps, (input as Record<string, unknown>).desde);
        return { content: movementsText(await movements(deps, orgId, broker, desde), desde), isError: false };
      } catch (e) {
        if (e instanceof ToolError) return { content: e.message, isError: true };
        log.error('engine.traderepublic.tool.failed', { tool: name, error: nameOnly(e) });
        return { content: DOWN, isError: true };
      }
    },
  };
}

// ---- Reading ----

/** The sessions being made live in this process, per broker deps and organisation: reads at once share one. */
const liveNow = new WeakMap<BrokerDeps, Map<string, Promise<TrCookies>>>();

/** `read` with the connection's live cookies (liveCookies), shared with any read of the organisation already making them live. */
async function withSession<T>(deps: BrokerDeps, orgId: string, broker: Broker, read: (cookies: TrCookies) => Promise<T>): Promise<T> {
  let inFlight = liveNow.get(deps);
  if (!inFlight) liveNow.set(deps, (inFlight = new Map()));
  const key = `${orgId}/${broker.version}`;
  let live = inFlight.get(key);
  if (!live) {
    live = liveCookies(deps, orgId, broker).finally(() => inFlight.delete(key));
    inFlight.set(key, live);
  }
  const cookies = await live;
  try {
    return await read(cookies);
  } catch (e) {
    // The read itself can find the session over (no claims to name the account by).
    if (e instanceof TrSessionGone) {
      await markSessionGone(deps, orgId, broker);
      throw new ToolError(SESSION_GONE);
    }
    throw e;
  }
}

const sameJar = (a: TrCookies, b: TrCookies) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/**
 * The stored cookies, refreshed when they need it and written back when they changed, unless the vault holds another
 * session by then (a new login, or another instance's refresh: either is as good). A session that is over turns the
 * connection failing and says so; anything else is thrown on as it is.
 */
async function liveCookies(deps: BrokerDeps, orgId: string, broker: Broker): Promise<TrCookies> {
  const secret = await readTrSecret(deps.vault, orgId);
  if (!secret) {
    // A row with nothing behind it: as good as disconnected, and «approve again» would find nothing to log in with.
    await deps.store.setBrokerStatus(orgId, broker.id, broker.version, 'failing').catch((e: unknown) => log.error('engine.traderepublic.status.failed', { error: nameOnly(e) }));
    throw new ToolError(NOT_CONNECTED);
  }
  let cookies: TrCookies;
  try {
    cookies = await deps.tr.fresh(secret.cookies);
  } catch (e) {
    if (e instanceof TrSessionGone) {
      await markSessionGone(deps, orgId, broker);
      throw new ToolError(SESSION_GONE);
    }
    throw e;
  }
  if (cookies !== secret.cookies) await writeBack(deps, orgId, secret, cookies);
  return cookies;
}

/** Not written when it fails: the stored `tr_refresh` still works, so the next read refreshes again. */
async function writeBack(deps: BrokerDeps, orgId: string, read: TrSecret, cookies: TrCookies): Promise<void> {
  try {
    const now = await readTrSecret(deps.vault, orgId);
    if (!now || !sameJar(now.cookies, read.cookies)) return;
    await writeTrSecret(deps.vault, orgId, { ...read, cookies });
  } catch (e) {
    log.error('engine.traderepublic.cookies.write.failed', { error: nameOnly(e) });
  }
}

const keyOf = (orgId: string, broker: Broker, what: string) => `${TR_PROVIDER_ID}/${orgId}/${broker.version}/${what}`;

async function kept<T>(deps: BrokerDeps, key: string, ms: number, read: () => Promise<T>): Promise<T> {
  const now = clockOf(deps)().getTime();
  const hit = deps.cache.get<T>(key, now);
  if (hit !== undefined) return hit;
  const value = await read();
  deps.cache.set(key, value, now + ms, now);
  return value;
}

const portfolio = (deps: BrokerDeps, orgId: string, broker: Broker) =>
  kept(deps, keyOf(orgId, broker, 'portfolio'), PORTFOLIO_MS, () => withSession(deps, orgId, broker, (c) => deps.tr.portfolio(c)));

const cash = (deps: BrokerDeps, orgId: string, broker: Broker) =>
  kept(deps, keyOf(orgId, broker, 'cash'), CASH_MS, () => withSession(deps, orgId, broker, (c) => deps.tr.cash(c)));

/** The movements on or after `desde`: what was read since that day or an earlier one serves, else they are read again. */
async function movements(deps: BrokerDeps, orgId: string, broker: Broker, desde: string): Promise<TrTransaction[]> {
  const now = clockOf(deps)().getTime();
  const key = keyOf(orgId, broker, 'movements');
  const hit = deps.cache.get<{ since: string; items: TrTransaction[] }>(key, now);
  if (hit && hit.since <= desde) return hit.items.filter((t) => t.date >= desde);
  const items = await withSession(deps, orgId, broker, (c) => deps.tr.transactions(c, desde));
  deps.cache.set(key, { since: desde, items }, now + MOVEMENTS_MS, now);
  return items;
}

// ---- Saying it ----

const amount = (n: number, max = 6) => n.toLocaleString('es-ES', { maximumFractionDigits: max, useGrouping: false });
const price = (n: number, currency: string) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false })} ${currency}`;
/** «+24,22 %», «-3,10 %». */
const percent = (gain: number, invested: number) => {
  const p = (gain / invested) * 100;
  return `${p > 0 ? '+' : p < 0 ? '-' : ''}${Math.abs(p).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })} %`;
};

function portfolioText(positions: TrPosition[]): string {
  if (!positions.length) return 'No tienes posiciones en Trade Republic.';
  const sorted = [...positions].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const body: string[] = [];
  const total = { invested: 0, value: 0 };
  let unpriced = 0;
  for (const p of sorted) {
    const what = `${p.name === p.isin ? p.isin : `${p.name} (${p.isin})`}: ${amount(p.shares)} ${p.kind === 'crypto' ? 'unidades' : 'acciones'} · precio medio ${price(p.averagePrice, p.currency)}`;
    if (p.price === null || p.value === null) {
      unpriced += 1;
      body.push(`- ${what} · sin precio ahora mismo: fuera del total`);
      continue;
    }
    const invested = cents(p.shares * p.averagePrice);
    const value = cents(p.value);
    const gain = value - invested;
    body.push(
      `- ${what} · precio ${price(p.price, p.currency)} · valor ${money(value, p.currency)} · ganancia ${money(gain, p.currency, true)}${invested ? ` (${percent(gain, invested)})` : ''}`,
    );
    total.invested += invested;
    total.value += value;
  }
  const gain = total.value - total.invested;
  const tail: string[] = [];
  // Every position is in euros (tradeRepublic.ts): one total.
  if (unpriced < sorted.length) {
    tail.push(`Total en EUR: invertido ${money(total.invested, 'EUR')} · valor ${money(total.value, 'EUR')} · ganancia ${money(gain, 'EUR', true)}${total.invested ? ` (${percent(gain, total.invested)})` : ''}`);
  }
  if (unpriced) tail.push(unpriced === 1 ? '1 posición sin precio ahora mismo no cuenta en el total.' : `${unpriced} posiciones sin precio ahora mismo no cuentan en el total.`);
  const head = [`Tu cartera en Trade Republic (${sorted.length} ${sorted.length === 1 ? 'posición' : 'posiciones'}):`];
  return fitted(head, body, tail, (n) => `…y ${n} posiciones más que no caben aquí.`);
}

function cashText(cash: { amount: number; currency: string }[]): string {
  if (!cash.length) return 'No tienes efectivo en Trade Republic.';
  return ['Efectivo en Trade Republic:', ...cash.map((c) => `- ${money(cents(c.amount), c.currency || 'moneda desconocida')}`)].join('\n');
}

function desdeOf(deps: BrokerDeps, raw: unknown): string {
  const desde = typeof raw === 'string' ? raw.trim() : '';
  if (!validDay(desde)) throw new ToolError('`desde` tiene que ser una fecha AAAA-MM-DD.');
  const today = madridDay(clockOf(deps)());
  if (desde > today) throw new ToolError('`desde` no puede ser después de hoy.');
  const earliest = monthsBack(today, MAX_MONTHS_BACK);
  if (desde < earliest) throw new ToolError(`Solo puedo leer hasta ${MAX_MONTHS_BACK} meses atrás: desde el ${earliest}.`);
  return desde;
}

/** A movement that did not happen: said, and left out of the totals. */
const CANCELED = new Set(['CANCELED', 'CANCELLED']);
const STATUS_WORDS: Record<string, string> = { CANCELED: 'cancelado', CANCELLED: 'cancelado', PENDING: 'pendiente' };

function movementLine(t: TrTransaction): string {
  const parts = [t.date, money(cents(t.amount), t.currency, true)];
  if (t.title.trim()) parts.push(maskIbans(t.title.trim()));
  if (t.subtitle?.trim()) parts.push(maskIbans(t.subtitle.trim()));
  if (t.status && t.status !== 'EXECUTED') parts.push(STATUS_WORDS[t.status] ?? t.status.toLowerCase());
  return parts.join(' · ');
}

function movementsText(items: TrTransaction[], desde: string): string {
  if (!items.length) return `No hay movimientos de Trade Republic desde el ${desde}.`;
  // The client gives them newest first; they are said oldest first, as every other provider's.
  const sorted = items
    .map((t, i) => ({ t, i }))
    .sort((a, b) => a.t.date.localeCompare(b.t.date) || b.i - a.i)
    .map(({ t }) => t);
  const totals = new Map<string, { in: number; out: number }>();
  for (const t of sorted) {
    if (CANCELED.has(t.status)) continue;
    const s = totals.get(t.currency) ?? { in: 0, out: 0 };
    if (t.amount > 0) s.in += cents(t.amount);
    else s.out += cents(t.amount);
    totals.set(t.currency, s);
  }
  const totalLines = [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([c, s]) => `En ${c}: entradas ${money(s.in, c, true)}, salidas ${money(s.out, c, true)}.`);
  return fitted(
    [`Movimientos de Trade Republic desde el ${desde} (${sorted.length}):`],
    sorted.map(movementLine),
    totalLines,
    (n) => `…y ${n} movimientos más que no caben aquí: pide desde un día más reciente.`,
  );
}
