// MyInvestor, read from the operation mails it sends (docs/plans/ongoing/personal-finance.md, Task 8): its web API is
// closed, but every fund operation, transfer and interest payment comes to the person's mailbox with everything in the
// subject (myInvestorMail.ts). Only reading: nothing here can move money.
//
// The connection is a `myinvestor` row of the organisation (`method` `mail`, `hint` «MyInvestor») whose `settings`
// name the `correo` mailbox its mails are read from, `{ mailboxId }`; it has no secret of its own, the mailbox's
// password stays the mailbox's (mailboxes.ts). Connecting it is an owner's act, only for an organisation in the
// card's preview: the engine looks through the organisation's working mailboxes and keeps the one with the most mail
// from MyInvestor's sender (the catalogue's `sender`).
//
// The tools rebuild the positions from the mails, each time from the whole history (since 2015: MyInvestor started
// in 2016), kept in this process for an hour; a fund is valued at today's price where there is one (fundPrices.ts),
// else at its last operation's price, said with its date. No account number, address or subject reaches the model.

import { type Connector, CONNECTORS, type MailSourceConnector } from '@ghostaff/shared';
import { type Db, rowAs } from '@ghostaff/shared/services';
import { type Membership, previewAllowed, Refusal, requireOwner } from './connections';
import { cents, clockOf, dayOf, type FinanceCache, fitted, madridDay, money, validDay } from './finance';
import type { FundPrices } from './fundPrices';
import { log, nameOnly } from './log';
import { MailboxRefused } from './mail';
import type { Mailbox, MailboxStore, SenderMail } from './mailboxes';
import { incompleteFunds, isOperationSubject, type MiOperation, parseMiSubject, positionsFrom } from './myInvestorMail';
import { type AgentTools, NO_TOOLS, step, ToolError, type ToolSpec, WORKING } from './tools';

export const MYINVESTOR_PROVIDER_ID = 'myinvestor';

/** The organisation's MyInvestor connection, as the tools need it. */
export interface MailSource {
  id: string;
  /** The `correo` mailbox its mails are read from; null when the row names none. */
  mailboxId: string | null;
  status: 'ok' | 'failing';
  /** The row's updated_at: connected again, what was read before is not used. */
  version: string;
}

export interface MailSourceRecord {
  orgId: string;
  provider: typeof MYINVESTOR_PROVIDER_ID;
  mailboxId: string;
  connectedBy: string;
  connectedByName: string;
  at: string;
}

/** The database as MyInvestor needs it (service role). */
export interface MailSourceStore {
  membership(orgId: string, userId: string): Promise<Membership | null>;
  /** Whether the organisation sees the `myinvestor` card (its preview list). */
  inPreview(orgId: string): Promise<boolean>;
  source(orgId: string): Promise<MailSource | null>;
  /** Inserts the connection, or points the organisation's one at the new mailbox (back to `ok`). Returns its id. */
  saveSource(row: MailSourceRecord): Promise<string>;
  removeSource(orgId: string): Promise<void>;
}

export interface MyInvestorDeps {
  store: MailSourceStore;
  /** The organisation's mailboxes (mailboxes.ts): which one, and whether it still works. */
  mailboxes: Pick<MailboxStore, 'mailboxes' | 'setMailboxStatus'>;
  mail: SenderMail;
  prices: FundPrices;
  cache: FinanceCache;
  now?: () => Date;
}

const HOUR = 3_600_000;
/** How long the mails read and a fund's price are kept. */
const KEPT_MS = HOUR;
/** How long a fund without today's price waits before it is asked again: a hung source never stalls every call. */
const NO_PRICE_MS = 10 * 60_000;
/** Every mail: MyInvestor started in 2016. */
const HISTORY_SINCE = '2015-01-01';

// ---- Connecting ----

/** The catalogue's sender of a provider read from its mails; only MyInvestor is one today. */
function senderOf(provider: unknown): string {
  const c = (CONNECTORS as readonly Connector[]).find((x): x is MailSourceConnector => x.id === provider && x.kind === 'mail');
  if (!c || c.id !== MYINVESTOR_PROVIDER_ID) throw new Refusal(404, 'not_found', 'no such mail source');
  return c.sender;
}

/** Marks a mailbox that refused its password failing, as its own tools do (mailboxes.ts). */
async function refused(deps: MyInvestorDeps, orgId: string, mailbox: Mailbox): Promise<void> {
  await deps.mailboxes.setMailboxStatus(orgId, mailbox.id, mailbox.version, 'failing').catch((e: unknown) => log.error('engine.myinvestor.mailStatus.failed', { error: nameOnly(e) }));
}

/** POST /connections/mail-sources/:provider: keeps the working mailbox with the most mail from the provider's sender. */
export async function connectMailSource(deps: MyInvestorDeps, userId: string, provider: unknown, body: unknown): Promise<{ id: string; mailboxId: string }> {
  const sender = senderOf(provider);
  const input = (body ?? {}) as { orgId?: unknown };
  const owner = await requireOwner(deps.store, input.orgId, userId);
  const orgId = input.orgId as string;
  if (!(await deps.store.inPreview(orgId))) throw new Refusal(403, 'not_in_preview', 'MyInvestor is not open to this organisation yet');

  const mailboxes = (await deps.mailboxes.mailboxes(orgId)).filter((m) => m.status === 'ok');
  const counted = await Promise.all(
    mailboxes.map(async (mailbox) => {
      try {
        return { mailbox, mails: (await deps.mail.subjects(orgId, mailbox, sender, HISTORY_SINCE)).length, failed: false };
      } catch (e) {
        if (e instanceof MailboxRefused && e.reason === 'auth') await refused(deps, orgId, mailbox);
        log.warn('engine.myinvestor.connect.mailbox.failed', { error: nameOnly(e) });
        return { mailbox, mails: 0, failed: true };
      }
    }),
  );
  // The first of the most: the mailboxes come in the order they were connected.
  const best = counted.reduce<(typeof counted)[number] | null>((a, c) => (c.mails > (a?.mails ?? 0) ? c : a), null);
  if (!best) {
    // A mailbox that could not be read may hold them: «no mail» would send the person looking for nothing.
    if (counted.some((c) => c.failed)) throw new Refusal(502, 'mail_unavailable', 'No hemos podido leer tus buzones. Prueba otra vez en un momento.');
    throw new Refusal(409, 'no_mail', 'No encontramos correos de MyInvestor en tus buzones conectados.');
  }
  const id = await deps.store.saveSource({
    orgId,
    provider: MYINVESTOR_PROVIDER_ID,
    mailboxId: best.mailbox.id,
    connectedBy: userId,
    connectedByName: owner.displayName,
    at: clockOf(deps)().toISOString(),
  });
  deps.cache.forget(`${MYINVESTOR_PROVIDER_ID}/${orgId}/`);
  log.info('engine.myinvestor.connect.succeeded', { mails: best.mails, mailboxes: mailboxes.length });
  return { id, mailboxId: best.mailbox.id };
}

/** DELETE /connections/mail-sources/:provider: only the row; the mailbox stays as it is. */
export async function disconnectMailSource(deps: MyInvestorDeps, userId: string, provider: unknown, orgId: unknown): Promise<void> {
  senderOf(provider);
  // No preview check: taking it away must always be possible.
  await requireOwner(deps.store, orgId, userId);
  if (!(await deps.store.source(orgId as string))) throw new Refusal(404, 'not_found', 'MyInvestor is not connected');
  await endMailSource(deps, orgId as string);
}

/** Takes the mail source away, whoever asks: an owner (above), or because who connected it left (connectionExits.ts). Gone already is fine. */
export async function endMailSource(deps: Pick<MyInvestorDeps, 'store' | 'cache'>, orgId: string): Promise<void> {
  await deps.store.removeSource(orgId);
  deps.cache.forget(`${MYINVESTOR_PROVIDER_ID}/${orgId}/`);
}

// ---- The tools ----

const MAIL_GONE = 'No puedo leer tu correo: reconéctalo en Conexiones.';
const MAIL_DOWN = 'No he podido leer tu correo ahora mismo. Prueba otra vez en un momento.';

const SPECS: ToolSpec[] = [
  {
    name: 'myinvestor_cartera',
    description:
      'Lee los fondos de MyInvestor, sacados de sus correos de operaciones: por fondo, participaciones, lo invertido, su valor (al precio de hoy, o al de su última operación si no lo hay, con su fecha) y la ganancia; ' +
      'al final, los totales de cada moneda. Cada importe va en su moneda: nunca sumes monedas distintas. Solo lee: nunca mueve dinero.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'myinvestor_movimientos',
    description:
      'Lee los movimientos de MyInvestor desde un día, sacados de sus correos: compras y ventas de fondos, transferencias recibidas y enviadas e intereses, del más antiguo al más reciente; ' +
      'al final, el total de cada tipo en cada moneda. Solo lee: nunca mueve dinero.',
    input_schema: {
      type: 'object',
      properties: { desde: { type: 'string', description: 'Primer día, AAAA-MM-DD.' } },
      required: ['desde'],
    },
  },
];

const STEPS: Record<string, string> = { myinvestor_cartera: 'Mirando tus fondos', myinvestor_movimientos: 'Mirando tus movimientos de MyInvestor' };

/**
 * The MyInvestor tools of an organisation that has it connected and working. Both only read; `providerOf` is
 * `myinvestor`, an explicit-grant connector, so only an agent an owner gave it gets them (tools.ts, restrictTo).
 */
export async function myInvestorTools(deps: MyInvestorDeps, orgId: string): Promise<AgentTools> {
  const source = await deps.store.source(orgId);
  if (!source || source.status !== 'ok') return NO_TOOLS;
  const known = new Set(SPECS.map((s) => s.name));
  return {
    specs: SPECS,
    accounts: ['MyInvestor: fondos y movimientos sacados de sus correos de operaciones, solo leer (herramientas myinvestor_*)'],
    accountProviders: [MYINVESTOR_PROVIDER_ID],
    providerOf: (name) => (known.has(name) ? MYINVESTOR_PROVIDER_ID : undefined),
    stepFor: (name) => step(STEPS[name] ?? WORKING.text, 'money'),
    writes: (name) => !known.has(name),
    actionFor: (name) => STEPS[name] ?? name,
    editableFor: () => [],
    async run(name, input) {
      if (!known.has(name)) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      try {
        if (name === 'myinvestor_cartera') return { content: await portfolioTool(deps, await operations(deps, orgId, source)), isError: false };
        const desde = desdeOf(deps, (input as Record<string, unknown>).desde);
        return { content: movementsTool(await operations(deps, orgId, source), desde), isError: false };
      } catch (e) {
        if (e instanceof ToolError) return { content: e.message, isError: true };
        log.error('engine.myinvestor.tool.failed', { tool: name, error: nameOnly(e) });
        return { content: MAIL_DOWN, isError: true };
      }
    },
  };
}

/** What the mails said: the operations understood, and how many operation mails were not (never guessed). */
interface Read {
  ops: MiOperation[];
  unread: number;
}

/** Said under what the tools show when operation mails were not understood: what is shown may lack them. */
const unreadNote = (n: number) =>
  n === 1 ? '1 correo de operación no se entendió: lo de arriba puede no estar completo.' : `${n} correos de operación no se entendieron: lo de arriba puede no estar completo.`;

/** The operations in the source's mailbox, the whole history, read at most once an hour. */
async function operations(deps: MyInvestorDeps, orgId: string, source: MailSource): Promise<Read> {
  const mailbox = (await deps.mailboxes.mailboxes(orgId)).find((m) => m.id === source.mailboxId);
  if (!mailbox || mailbox.status !== 'ok') throw new ToolError(MAIL_GONE);
  const now = clockOf(deps)().getTime();
  const key = `${MYINVESTOR_PROVIDER_ID}/${orgId}/${source.version}/${mailbox.id}/${mailbox.version}`;
  const kept = deps.cache.get<Read>(key, now);
  if (kept) return kept;
  let subjects: string[];
  try {
    subjects = await deps.mail.subjects(orgId, mailbox, senderOf(MYINVESTOR_PROVIDER_ID), HISTORY_SINCE);
  } catch (e) {
    if (e instanceof MailboxRefused && e.reason === 'auth') {
      await refused(deps, orgId, mailbox);
      throw new ToolError(MAIL_GONE);
    }
    log.warn('engine.myinvestor.read.failed', { error: nameOnly(e) });
    throw new ToolError(MAIL_DOWN);
  }
  const read: Read = { ops: [], unread: 0 };
  for (const subject of subjects) {
    const op = parseMiSubject(subject);
    if (op) read.ops.push(op);
    else if (isOperationSubject(subject)) read.unread += 1;
  }
  if (read.unread) log.warn('engine.myinvestor.mail.unread', { mails: read.unread });
  deps.cache.set(key, read, now + KEPT_MS, now);
  return read;
}

/** Today's price of a fund, kept for an hour when there is one, and its absence for ten minutes. */
async function todaysPrice(deps: MyInvestorDeps, fund: string, currency: string): Promise<{ price: number; date: string } | null> {
  const now = clockOf(deps)().getTime();
  const key = `fund-price/${currency}/${fund}`;
  const kept = deps.cache.get<{ price: { price: number; date: string } | null }>(key, now);
  if (kept) return kept.price;
  const got = await deps.prices.price(fund, currency);
  deps.cache.set(key, { price: got }, now + (got ? KEPT_MS : NO_PRICE_MS), now);
  return got;
}

const NO_FUNDS = 'No tienes fondos en MyInvestor según sus correos de operaciones.';
const units = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 6, useGrouping: false });
const price = (n: number, currency: string) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 6, useGrouping: false })} ${currency}`;

async function portfolioTool(deps: MyInvestorDeps, { ops, unread }: Read): Promise<string> {
  const incomplete = incompleteFunds(ops);
  const unreadLines = unread ? [unreadNote(unread)] : [];
  const positions = positionsFrom(ops.filter((o) => !('fund' in o) || !incomplete.has(o.fund))).sort((a, b) => a.fund.localeCompare(b.fund, 'es'));
  const missing = [...incomplete].sort((a, b) => a.localeCompare(b, 'es')).map((fund) => `Historial incompleto: falta la compra de ${fund} en tus correos.`);
  if (!positions.length && !missing.length) return [NO_FUNDS, ...unreadLines].join('\n');

  const priced = await Promise.all(positions.map(async (p) => ({ p, today: await todaysPrice(deps, p.fund, p.currency) })));
  const body: string[] = [];
  const totals = new Map<string, { invested: number; value: number }>();
  for (const { p, today } of priced) {
    const invested = cents(p.invested);
    const value = cents(p.units * (today?.price ?? p.lastPrice));
    const when = today ? `valor a ${dayOf(today.date)}` : `precio de la última ${p.lastKind === 'suscripcion' ? 'compra' : 'venta'}, del ${dayOf(p.lastPriceDate)}`;
    body.push(
      `- ${p.fund}: ${units(p.units)} participaciones · invertido ${money(invested, p.currency)} · valor ${money(value, p.currency)} (${when}) · ganancia ${money(value - invested, p.currency, true)}`,
    );
    const t = totals.get(p.currency) ?? { invested: 0, value: 0 };
    t.invested += invested;
    t.value += value;
    totals.set(p.currency, t);
  }
  const totalLines = [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([c, t]) => `Total en ${c}: invertido ${money(t.invested, c)} · valor ${money(t.value, c)} · ganancia ${money(t.value - t.invested, c, true)}`);
  const head = [positions.length ? `Tus fondos en MyInvestor, según sus correos de operaciones (${positions.length}):` : NO_FUNDS];
  return fitted(head, body, [...totalLines, ...missing, ...unreadLines], (n) => `…y ${n} fondos más que no caben aquí.`);
}

function desdeOf(deps: MyInvestorDeps, raw: unknown): string {
  const desde = typeof raw === 'string' ? raw.trim() : '';
  if (!validDay(desde)) throw new ToolError('`desde` tiene que ser una fecha AAAA-MM-DD.');
  if (desde > madridDay(clockOf(deps)())) throw new ToolError('`desde` no puede ser después de hoy.');
  return desde;
}

/** Each kind of movement in the order the totals are said, with its words. */
const KINDS: { kind: MiOperation['kind']; line: string; total: string }[] = [
  { kind: 'suscripcion', line: 'compra', total: 'Compras' },
  { kind: 'reembolso', line: 'venta', total: 'Ventas' },
  { kind: 'transferencia_entrada', line: 'transferencia recibida', total: 'Transferencias recibidas' },
  { kind: 'transferencia_salida', line: 'transferencia enviada', total: 'Transferencias enviadas' },
  { kind: 'intereses', line: 'intereses', total: 'Intereses' },
];
const wordsOf = (kind: MiOperation['kind']) => KINDS.find((k) => k.kind === kind)!;

function movementLine(op: MiOperation): string {
  const what = wordsOf(op.kind).line;
  if (op.kind === 'suscripcion' || op.kind === 'reembolso') {
    return `${op.date} · ${what} · ${op.fund} · ${units(op.units)} participaciones a ${price(op.price, op.currency)} · ${money(cents(op.amount), op.currency)}`;
  }
  return `${op.date} · ${what} · ${money(op.kind === 'transferencia_salida' ? -cents(op.amount) : cents(op.amount), op.currency, true)}`;
}

function movementsTool({ ops, unread }: Read, desde: string): string {
  const unreadLines = unread ? [unreadNote(unread)] : [];
  const since = ops
    .map((op, i) => ({ op, i }))
    .filter(({ op }) => op.date >= desde)
    .sort((a, b) => a.op.date.localeCompare(b.op.date) || a.i - b.i)
    .map(({ op }) => op);
  if (!since.length) return [`No hay movimientos de MyInvestor desde el ${desde}.`, ...unreadLines].join('\n');
  const totals = KINDS.flatMap(({ kind, total }) => {
    const byCurrency = new Map<string, number>();
    for (const op of since) if (op.kind === kind) byCurrency.set(op.currency, (byCurrency.get(op.currency) ?? 0) + cents(op.amount));
    if (!byCurrency.size) return [];
    return [`${total}: ${[...byCurrency].sort(([a], [b]) => a.localeCompare(b)).map(([c, n]) => money(n, c)).join('; ')}.`];
  });
  return fitted(
    [`Movimientos de MyInvestor desde el ${desde} (${since.length}):`],
    since.map(movementLine),
    [...totals, ...unreadLines],
    (n) => `…y ${n} movimientos más que no caben aquí: pide desde un día más reciente.`,
  );
}

// ---- The store ----

interface SourceRow {
  id: string;
  settings: { mailboxId?: unknown } | null;
  status: 'ok' | 'failing';
  updated_at: string;
}

/** The MailSourceStore over Supabase with the service role. */
export function supabaseMailSourceStore(admin: Db): MailSourceStore {
  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  const rows = () => admin.from('connections');
  return {
    async membership(orgId, userId) {
      const r = rowAs<{ role: Membership['role']; display_name: string }>()(
        check(await admin.from('memberships').select('role, display_name').eq('org_id', orgId).eq('user_id', userId).maybeSingle()),
      );
      return r ? { role: r.role, displayName: r.display_name } : null;
    },
    inPreview: (orgId) => previewAllowed(admin, orgId, MYINVESTOR_PROVIDER_ID),
    async source(orgId) {
      const r = rowAs<SourceRow>()(
        check(await rows().select('id, settings, status, updated_at').eq('org_id', orgId).eq('kind', 'account').eq('provider', MYINVESTOR_PROVIDER_ID).maybeSingle()),
      );
      if (!r) return null;
      return { id: r.id, mailboxId: typeof r.settings?.mailboxId === 'string' ? r.settings.mailboxId : null, status: r.status, version: r.updated_at };
    },
    async saveSource(s) {
      const row = check(
        await rows()
          .upsert(
            {
              org_id: s.orgId,
              kind: 'account',
              provider: s.provider,
              method: 'mail',
              hint: 'MyInvestor',
              settings: { mailboxId: s.mailboxId },
              status: 'ok',
              checked_at: s.at,
              connected_by: s.connectedBy,
              connected_by_name: s.connectedByName,
              updated_at: s.at,
            },
            { onConflict: 'org_id,account_key' },
          )
          .select('id')
          .single(),
      );
      if (!row) throw new Error('MyInvestor was not saved');
      return row.id;
    },
    async removeSource(orgId) {
      check(await rows().delete().eq('org_id', orgId).eq('kind', 'account').eq('provider', MYINVESTOR_PROVIDER_ID));
    },
  };
}
