// MyInvestor has no usable API: its operation mails carry everything in the subject line. This
// module is pure: it turns one subject into an operation (or null for anything it does not know,
// never a guess) and folds the operations into positions. Reading the mailbox is somebody else's job.
//
// Each subject shape has its own number rule: in the valores lines `.` is the decimal separator;
// in the instant transfers `,` groups thousands and `.` is the decimal; in SEPA and interest lines
// `,` is the decimal.

export type MiOperation =
  | { date: string; kind: 'suscripcion' | 'reembolso'; fund: string; units: number; price: number; amount: number; currency: 'EUR' | 'USD' }
  | { date: string; kind: 'transferencia_entrada' | 'transferencia_salida' | 'intereses'; amount: number; currency: 'EUR' };

export interface MiPosition {
  fund: string;
  units: number;
  invested: number;
  currency: 'EUR' | 'USD';
  lastPrice: number;
  lastPriceDate: string;
  /** What the operation `lastPrice` comes from was: a purchase or a sale. */
  lastKind: 'suscripcion' | 'reembolso';
}

/** dd/mm/yyyy or dd-mm-yyyy to yyyy-mm-dd; null if it is not a real date. */
function isoDate(raw: string): string | null {
  const m = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(mo) - 1 || date.getUTCDate() !== Number(d)) return null;
  return `${y}-${mo}-${d}`;
}

/** `1,000.00` / `300.00`: `,` groups thousands, `.` is the decimal. */
function usAmount(raw: string): number | null {
  return /^(\d{1,3}(,\d{3})+|\d+)\.\d{2}$/.test(raw) ? Number(raw.replace(/,/g, '')) : null;
}

/** `100,00` / `1.000,00`: `,` is the decimal. */
function euAmount(raw: string): number | null {
  return /^(\d{1,3}(\.\d{3})+|\d+),\d{2}$/.test(raw) ? Number(raw.replace(/\./g, '').replace(',', '.')) : null;
}

/** Plain `.`-decimal number as in the valores lines. */
function plain(raw: string): number | null {
  return /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : null;
}

const VALORES =
  /^\*\* MYINVESTOR \*\*\s*CONFIRMACI[OÓ]N DE OPERACI[OÓ]N DE VALORES\s*:\s*\S+\s*#\s*([\d/]+)\s*#\s*(SUSCRIPCION|REEMBOLSO)\s*#\s*([^#]+?)\s*#\s*TIT:\s*(\S+)\s*#\s*PRE:\s*(\S+)\s*#\s*(\S+)\s+(EUR|USD)\s*$/i;

function parseValores(subject: string): MiOperation | null {
  const m = VALORES.exec(subject);
  if (!m) return null;
  const date = isoDate(m[1]!);
  const units = plain(m[4]!);
  const price = plain(m[5]!);
  const amount = plain(m[6]!);
  if (!date || units === null || price === null || amount === null) return null;
  return {
    date,
    kind: m[2]!.toUpperCase() === 'SUSCRIPCION' ? 'suscripcion' : 'reembolso',
    fund: m[3]!.toUpperCase(),
    units,
    price,
    amount,
    currency: m[7]!.toUpperCase() as 'EUR' | 'USD',
  };
}

type TransferKind = 'transferencia_entrada' | 'transferencia_salida' | 'intereses';

// header text (after the `** MYINVESTOR **` marker) -> kind and the number rule of that shape.
const TRANSFER_SHAPES: { header: RegExp; concept: RegExp; kind: TransferKind; amount: (raw: string) => number | null }[] = [
  { header: /^TRANSF INMEDIATA EMITIDA\b/i, concept: /^TRANSF INMEDIATA EMITIDA$/i, kind: 'transferencia_salida', amount: usAmount },
  { header: /^TRANSFERENCIA INMEDIATA\b/i, concept: /^TRANSFERENCIA INMEDIATA$/i, kind: 'transferencia_entrada', amount: usAmount },
  { header: /^TRANSFERENCIA SEPA\b/i, concept: /^TRANSFERENCIA SEPA$/i, kind: 'transferencia_entrada', amount: euAmount },
  { header: /^Comunicacion liquidacion cuenta corriente\b/i, concept: /^LIQUIDAC\. INTERESES$/i, kind: 'intereses', amount: euAmount },
];

function parseTransfer(subject: string): MiOperation | null {
  const m = /^\*\* MYINVESTOR \*\*\s*(.*)$/i.exec(subject);
  if (!m) return null;
  const parts = m[1]!.split('#').map((p) => p.trim());
  if (parts.length !== 4) return null;
  const [header, fecha, concept, amount] = parts as [string, string, string, string];
  const dateMatch = /^Fecha:\s*(.+)$/i.exec(fecha);
  const date = dateMatch ? isoDate(dateMatch[1]!) : null;
  if (!date) return null;
  const shape = TRANSFER_SHAPES.find((s) => s.header.test(header) && s.concept.test(concept));
  if (!shape) return null;
  const value = shape.amount(amount);
  if (value === null) return null;
  return { date, kind: shape.kind, amount: value, currency: 'EUR' };
}

/** A fund operation's mail by its first words, whether or not the rest is understood. */
const VALORES_MARKER = /^\*\* MYINVESTOR \*\*\s*CONFIRMACI[OÓ]N DE OPERACI[OÓ]N DE VALORES\b/i;

/** Whether a subject is a fund operation's mail (it says so in its first words), whatever its rest. */
export function isOperationSubject(subject: string): boolean {
  return VALORES_MARKER.test(subject.trim());
}

/** One mail subject to its operation; null for newsletters and any shape not known. */
export function parseMiSubject(subject: string): MiOperation | null {
  const s = subject.trim();
  if (!s.startsWith('** MYINVESTOR **')) return null;
  return parseValores(s) ?? parseTransfer(s);
}

const EPS = 1e-6;

/**
 * Positions per fund, average-cost method: a redemption removes units × average cost from
 * `invested`. A fund whose units reach zero is dropped. Price and currency come from the latest
 * operation of the fund. Transfers and interest are not positions.
 */
export function positionsFrom(ops: MiOperation[]): MiPosition[] {
  const sorted = ops
    .map((op, i) => ({ op, i }))
    .sort((a, b) => a.op.date.localeCompare(b.op.date) || a.i - b.i)
    .map((x) => x.op);
  const byFund = new Map<string, MiPosition>();
  for (const op of sorted) {
    if (op.kind !== 'suscripcion' && op.kind !== 'reembolso') continue;
    const p = byFund.get(op.fund) ?? { fund: op.fund, units: 0, invested: 0, currency: op.currency, lastPrice: op.price, lastPriceDate: op.date, lastKind: op.kind };
    if (op.kind === 'suscripcion') {
      p.units += op.units;
      p.invested += op.amount;
    } else {
      const average = p.units > EPS ? p.invested / p.units : 0;
      p.units -= op.units;
      p.invested -= op.units * average;
    }
    if (Math.abs(p.units) < EPS) {
      byFund.delete(op.fund);
      continue;
    }
    p.currency = op.currency;
    p.lastPrice = op.price;
    p.lastPriceDate = op.date;
    p.lastKind = op.kind;
    byFund.set(op.fund, p);
  }
  return [...byFund.values()];
}

/**
 * The funds whose mails sell more than they buy at some point, taken by date: their history is missing a purchase
 * (the mailbox starts after it), so `positionsFrom` would make up a position for them. They are no position at all.
 */
export function incompleteFunds(ops: MiOperation[]): Set<string> {
  const units = new Map<string, number>();
  const incomplete = new Set<string>();
  const sorted = ops.map((op, i) => ({ op, i })).sort((a, b) => a.op.date.localeCompare(b.op.date) || a.i - b.i);
  for (const { op } of sorted) {
    if (op.kind !== 'suscripcion' && op.kind !== 'reembolso') continue;
    const left = (units.get(op.fund) ?? 0) + (op.kind === 'suscripcion' ? op.units : -op.units);
    if (left < -EPS) incomplete.add(op.fund);
    units.set(op.fund, left);
  }
  return incomplete;
}
