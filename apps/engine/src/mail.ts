// Reading a mailbox over IMAP, and leaving drafts in it
// (docs/plans/ongoing/mail-from-direccion.md). One connection per call,
// closed when it is done: a mailbox's password stays in the engine
// (mailboxes.ts adds it), and nothing here can send mail: there is no SMTP.
//
// Nothing is marked read: every folder is opened read-only (EXAMINE), where
// the server keeps every flag as it was, and bodies are fetched with
// BODY.PEEK besides. Searches run on the server (`X-GM-RAW` on Gmail,
// `SEARCH` elsewhere) and fetch only the newest matches' envelopes, never a
// whole folder: Jaime's inbox holds 6,392 mails.
//
// The connection opens only to a public address, unless the engine is a
// laptop's (a local test server): the host is resolved and checked here, and
// TLS is checked against its name.

import { lookup as dnsLookup } from 'node:dns/promises';
import { Readable } from 'node:stream';
import { AGENT_SCHEDULE_TIMEZONE, type MailProvider } from '@ghostaff/shared';
import { convert as htmlToText } from 'html-to-text';
import { ImapFlow, type FetchMessageObject, type MessageAddressObject, type MessageStructureObject, type SearchObject } from 'imapflow';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { isPublicAddress } from '@ghostaff/harness';

/** Everything needed to open one mailbox. `password` never leaves the engine. */
export interface MailboxAccess {
  address: string;
  host: string;
  port: number;
  user: string;
  password: string;
  provider: MailProvider;
}

/** How the engine reaches mail servers. Both true only on a laptop's engine, for a local test server. */
export interface MailNet {
  allowPrivate: boolean;
  trustAnyCert: boolean;
}

export const PUBLIC_ONLY: MailNet = { allowPrivate: false, trustAnyCert: false };

export type RefusedReason = 'auth' | 'unreachable' | 'not_public' | 'tls' | 'no_folder';

/** The server would not let us in, or could not be reached. `serverSaid` is its own words, for the wording only. */
export class MailboxRefused extends Error {
  constructor(
    readonly reason: RefusedReason,
    readonly serverSaid = '',
  ) {
    super(`mailbox refused: ${reason}`);
    this.name = 'MailboxRefused';
  }
}

/** How long a server may take to answer before the call gives up. */
const CONNECT_TIMEOUT_MS = 15_000;
const SOCKET_TIMEOUT_MS = 60_000;

async function addressOf(host: string, net: MailNet): Promise<string> {
  let resolved: { address: string; family: number }[];
  try {
    resolved = await dnsLookup(host, { all: true, verbatim: true });
  } catch {
    throw new MailboxRefused('unreachable');
  }
  if (resolved.length === 0) throw new MailboxRefused('unreachable');
  if (!net.allowPrivate && resolved.some((a) => !isPublicAddress(a.address))) throw new MailboxRefused('not_public');
  // IPv4 first: Cloud Run reaches the internet over IPv4 only, and Gmail's name has both.
  return (resolved.find((a) => a.family === 4) ?? resolved[0]!).address;
}

/** The response codes that refuse the credentials themselves (RFC 5530), and Gmail's ALERT about an app password. */
const CREDENTIAL_CODES = new Set(['AUTHENTICATIONFAILED', 'AUTHORIZATIONFAILED', 'EXPIRED', 'ALERT']);

export function refusedFrom(e: unknown): MailboxRefused {
  if (e instanceof MailboxRefused) return e;
  const err = e as { authenticationFailed?: boolean; responseText?: string; code?: string; serverResponseCode?: string };
  // imapflow marks any tagged NO to LOGIN as a failed login; only a refusal of the credentials
  // (RFC 5530's codes, or none) means the password is wrong. UNAVAILABLE, LIMIT, INUSE… are the
  // server's own trouble and must not turn a good mailbox «Revisar».
  const code = String(err.serverResponseCode ?? '').toUpperCase();
  if (err.authenticationFailed && (!code || CREDENTIAL_CODES.has(code))) return new MailboxRefused('auth', String(err.responseText ?? ''));
  if (err.authenticationFailed) return new MailboxRefused('unreachable', String(err.responseText ?? ''));
  const net = String(err.code ?? '');
  if (/^(CERT_|ERR_TLS|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_SSL)/.test(net)) return new MailboxRefused('tls');
  return new MailboxRefused('unreachable');
}

/** Logs in, or throws MailboxRefused. The caller logs out. */
export async function openMailbox(a: MailboxAccess, net: MailNet = PUBLIC_ONLY): Promise<ImapFlow> {
  const ip = await addressOf(a.host, net);
  const client = new ImapFlow({
    host: ip,
    port: a.port,
    secure: true,
    servername: a.host,
    auth: { user: a.user, pass: a.password },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: CONNECT_TIMEOUT_MS,
    greetingTimeout: CONNECT_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
    tls: net.trustAnyCert ? { rejectUnauthorized: false } : { servername: a.host },
    clientInfo: { name: 'Ghostaff' },
  });
  // A dropped connection is reported through the command that was running; without a listener it would crash the engine.
  client.on('error', () => {});
  try {
    await client.connect();
  } catch (e) {
    await client.logout().catch(() => client.close());
    throw refusedFrom(e);
  }
  return client;
}

/** Opens the mailbox, runs `work`, and always closes it. */
export async function withMailbox<T>(a: MailboxAccess, net: MailNet, work: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = await openMailbox(a, net);
  try {
    return await work(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/** Logs in and opens INBOX read-only: what connecting a mailbox checks before storing anything. */
export async function checkMailbox(a: MailboxAccess, net: MailNet = PUBLIC_ONLY): Promise<void> {
  await withMailbox(a, net, async (client) => {
    await client.mailboxOpen('INBOX', { readOnly: true });
  });
}

/** Why a mailbox can't be connected or used, in the provider's words, for the person (and the model, which passes it on). */
export function refusalWords(provider: MailProvider, r: MailboxRefused, host: string): string {
  if (r.reason === 'auth') {
    const said = r.serverSaid.toLowerCase();
    if (provider === 'gmail' || provider === 'workspace') {
      if (/web login required|imap access is disabled|not enabled for imap/.test(said)) {
        return 'Google no deja entrar por IMAP con esta cuenta: quien administra el dominio lo tiene desactivado, o Google pide entrar antes desde el navegador.';
      }
      return 'Google no acepta la contraseña. Tiene que ser una contraseña de aplicación (myaccount.google.com/apppasswords), no la de tu cuenta, y necesitas la verificación en dos pasos activada.';
    }
    if (provider === 'icloud') return 'Apple no acepta la contraseña. Tiene que ser una contraseña para apps de account.apple.com, no la de tu cuenta.';
    if (provider === 'yahoo') return 'Yahoo no acepta la contraseña. Tiene que ser una contraseña de aplicación de la seguridad de tu cuenta, no la tuya.';
    return 'El servidor no acepta la dirección o la contraseña. Revisa las dos.';
  }
  if (r.reason === 'not_public') return `${host} no es un servidor de correo de internet.`;
  if (r.reason === 'tls') return `${host} no tiene un certificado válido para su nombre: no le mandamos la contraseña.`;
  if (r.reason === 'no_folder') return 'Ese buzón no tiene esa carpeta.';
  return `No hemos podido conectar con ${host}. Revisa el servidor y el puerto (normalmente 993).`;
}

// ---- Searching ----

export interface MailSearch {
  folder?: string;
  from?: string;
  subject?: string;
  text?: string;
  /** YYYY-MM-DD: received on or after that day. */
  since?: string;
  unread?: boolean;
  /** Only messages numbered after this one: what has arrived since a reader that keeps the last uid it saw. */
  afterUid?: number;
  /** How many of the newest matches to return, 1 to 50. */
  max?: number;
}

export const SEARCH_MAX = 50;
const SEARCH_DEFAULT = 20;
/** With no filter at all, the last week: a search never walks a whole folder. */
const DEFAULT_DAYS = 7;

const quoted = (v: string) => `"${v.replace(/["\\]/g, ' ').trim()}"`;
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** The moment `day` (YYYY-MM-DD) starts in `timeZone`. */
export function midnightIn(day: string, timeZone: string): Date {
  const utc = new Date(`${day}T00:00:00Z`);
  // The zone's offset at that moment: its wall clock minus UTC, read back as if it were UTC.
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(utc)
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return new Date(utc.getTime() - (wall - utc.getTime()));
}

/** The day a filter-less search starts on. */
export function defaultSince(now: Date): string {
  return new Date(now.getTime() - DEFAULT_DAYS * 86_400_000).toISOString().slice(0, 10);
}

/** The filter with its default: the last week when it filters nothing. */
export function withDefaults(f: MailSearch, now: Date): MailSearch {
  const filters = f.from || f.subject || f.text || f.since || f.unread || f.afterUid;
  return filters ? f : { ...f, since: defaultSince(now) };
}

/** Gmail's own search syntax, run on Google's side with X-GM-RAW. */
export function gmailQuery(f: MailSearch): string {
  const q: string[] = [];
  if (f.from) q.push(`from:${quoted(f.from)}`);
  if (f.subject) q.push(`subject:${quoted(f.subject)}`);
  // A date in `after:` is midnight in California for Gmail: seconds since the epoch are exact.
  if (f.since && isDay(f.since)) q.push(`after:${Math.floor(midnightIn(f.since, AGENT_SCHEDULE_TIMEZONE).getTime() / 1000)}`);
  if (f.unread) q.push('is:unread');
  if (f.text) q.push(quoted(f.text));
  return q.join(' ');
}

/** The same filter as IMAP SEARCH keys, for every other server. */
export function imapQuery(f: MailSearch): SearchObject {
  const q: SearchObject = {};
  if (f.from) q.from = f.from;
  if (f.subject) q.subject = f.subject;
  if (f.text) q.text = f.text;
  if (f.since && isDay(f.since)) q.since = new Date(`${f.since}T00:00:00Z`);
  if (f.unread) q.seen = false;
  if (Object.keys(q).length === 0) q.all = true;
  return q;
}

const who = (list: MessageAddressObject[] | undefined) =>
  (list ?? []).map((a) => (a.name ? `${a.name} <${a.address ?? ''}>` : (a.address ?? ''))).filter(Boolean).join(', ');

const when = (d: Date | string | undefined) =>
  d
    ? new Intl.DateTimeFormat('es-ES', { timeZone: AGENT_SCHEDULE_TIMEZONE, dateStyle: 'short', timeStyle: 'short' }).format(new Date(d))
    : 'sin fecha';

/** The parts of a message that are files, as the agent names them to fetch one. */
export interface AttachmentInfo {
  part: string;
  name: string;
  mediaType: string;
  size: number;
}

/** Walks a message's structure: its readable text parts and its files. */
export function partsOf(s: MessageStructureObject | undefined): { plain?: string; html?: string; files: AttachmentInfo[] } {
  const out: { plain?: string; html?: string; files: AttachmentInfo[] } = { files: [] };
  const walk = (n: MessageStructureObject) => {
    if (n.childNodes?.length) {
      n.childNodes.forEach(walk);
      return;
    }
    const part = n.part ?? '1';
    const type = (n.type ?? 'text/plain').toLowerCase();
    const name = n.dispositionParameters?.filename ?? n.parameters?.name;
    const attached = n.disposition === 'attachment' || (!!name && !type.startsWith('text/'));
    if (attached || (!type.startsWith('text/') && type !== 'message/rfc822')) {
      if (type !== 'application/pgp-signature') out.files.push({ part, name: name ?? `adjunto-${part}`, mediaType: type, size: n.size ?? 0 });
      return;
    }
    if (type === 'text/plain' && !out.plain) out.plain = part;
    else if (type === 'text/html' && !out.html) out.html = part;
  };
  if (s) walk(s);
  return out;
}

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} kB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** One line per message, for the model. */
export function messageLine(m: FetchMessageObject): string {
  const env = m.envelope;
  const files = partsOf(m.bodyStructure).files.length;
  const bits = [
    `[uid ${m.uid}]`,
    when(m.internalDate ?? env?.date),
    `De: ${who(env?.from) || 'desconocido'}`,
    `Asunto: ${env?.subject?.trim() || '(sin asunto)'}`,
  ];
  if (m.flags && !m.flags.has('\\Seen')) bits.push('no leído');
  if (files) bits.push(files === 1 ? '1 adjunto' : `${files} adjuntos`);
  bits.push(...automaticSigns(m.headers?.toString('utf8') ?? ''));
  return bits.join(' · ');
}

/** Opens `folder` read-only for `work`. A folder that does not exist is MailboxRefused('no_folder'). */
async function inFolder<T>(client: ImapFlow, folder: string, work: () => Promise<T>): Promise<T> {
  let lock: Awaited<ReturnType<ImapFlow['getMailboxLock']>>;
  try {
    lock = await client.getMailboxLock(folder, { readOnly: true });
  } catch (e) {
    if ((e as { serverResponseCode?: string; responseStatus?: string }).responseStatus === 'NO') throw new MailboxRefused('no_folder');
    throw e;
  }
  try {
    return await work();
  } finally {
    lock.release();
  }
}

/** `f` as this server searches best: Gmail's own syntax where it has it, IMAP SEARCH keys elsewhere. */
function queryFor(client: ImapFlow, f: MailSearch): SearchObject {
  const raw = client.capabilities.has('X-GM-EXT-1') ? gmailQuery(f) : '';
  const query: SearchObject = raw ? { gmraw: raw } : imapQuery(f);
  return f.afterUid ? { ...query, uid: `${f.afterUid + 1}:*` } : query;
}

/** What in a message's headers gives away a mass or automatic sending: it helps to sort, it does not decide. */
export function automaticSigns(headers: string): string[] {
  const value = (name: string) => new RegExp(`^${name}:[ \\t]*(.*)$`, 'im').exec(headers)?.[1]?.trim().toLowerCase();
  const signs: string[] = [];
  if (value('list-unsubscribe') !== undefined || value('list-id') !== undefined) signs.push('lista de correo');
  const auto = value('auto-submitted');
  if (/^(bulk|list|junk)/.test(value('precedence') ?? '') || (auto && auto !== 'no')) signs.push('envío automático');
  return signs;
}
const SIGN_HEADERS = ['list-unsubscribe', 'list-id', 'precedence', 'auto-submitted'];

/**
 * The newest messages matching `f`, newest first, envelopes only. `uidValidity` is the folder's numbering: when it
 * changes, the server has numbered its messages again and a uid kept from before means nothing.
 */
export async function searchMail(client: ImapFlow, f: MailSearch): Promise<{ total: number; messages: FetchMessageObject[]; uidValidity: string }> {
  const max = Math.min(Math.max(1, Math.trunc(f.max ?? SEARCH_DEFAULT)), SEARCH_MAX);
  return inFolder(client, f.folder || 'INBOX', async () => {
    const uidValidity = client.mailbox ? String(client.mailbox.uidValidity) : '';
    // `n:*` always matches the last message, even one before n.
    const uids = ((await client.search(queryFor(client, f), { uid: true })) || []).filter((u) => !f.afterUid || u > f.afterUid);
    const newest = [...uids].sort((a, b) => a - b).slice(-max);
    if (newest.length === 0) return { total: 0, messages: [], uidValidity };
    const messages = await client.fetchAll(
      newest,
      { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true, headers: SIGN_HEADERS },
      { uid: true },
    );
    messages.sort((a, b) => new Date(b.internalDate ?? 0).getTime() - new Date(a.internalDate ?? 0).getTime() || b.uid - a.uid);
    return { total: uids.length, messages, uidValidity };
  });
}

/** The folder that holds every message, archived ones too (marked \All: Gmail's «Todos»); INBOX where there is none. */
export async function everythingFolder(client: ImapFlow): Promise<string> {
  return (await client.list()).find((m) => m.specialUse === '\\All')?.path ?? 'INBOX';
}

/**
 * The subject of every message from `from` since `since` (YYYY-MM-DD), oldest first, in the folder that holds them
 * all: a provider read from its mails (myInvestorTools.ts) needs the whole history, not the newest fifty.
 */
export async function subjectsFrom(client: ImapFlow, f: { from: string; since: string }): Promise<string[]> {
  return inFolder(client, await everythingFolder(client), async () => {
    const uids = (await client.search(queryFor(client, f), { uid: true })) || [];
    if (uids.length === 0) return [];
    const messages = await client.fetchAll([...uids].sort((a, b) => a - b), { uid: true, envelope: true, internalDate: true }, { uid: true });
    messages.sort((a, b) => new Date(a.internalDate ?? 0).getTime() - new Date(b.internalDate ?? 0).getTime() || a.uid - b.uid);
    return messages.map((m) => m.envelope?.subject ?? '');
  });
}

// ---- Reading ----

/** How much of a message's text is read: the model reads at most TOOL_OUTPUT_LIMIT anyway. */
const TEXT_MAX_BYTES = 256 * 1024;

async function readAll(stream: Readable, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += b.length;
    if (size > max) {
      stream.destroy();
      throw new Error('too large');
    }
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}

export interface ReadMessage {
  uid: number;
  from: string;
  to: string;
  cc: string;
  date: string;
  subject: string;
  text: string;
  files: AttachmentInfo[];
  messageId?: string;
}

/** One message's headers, readable text and the list of its files. Null when there is no such message. */
export async function readMail(client: ImapFlow, folder: string, uid: number): Promise<ReadMessage | null> {
  return inFolder(client, folder || 'INBOX', async () => {
    const m = await client.fetchOne(String(uid), { uid: true, envelope: true, internalDate: true, bodyStructure: true }, { uid: true });
    if (!m) return null;
    const parts = partsOf(m.bodyStructure);
    let text = '';
    const part = parts.plain ?? parts.html;
    if (part) {
      const d = await client.download(String(uid), part, { uid: true, maxBytes: TEXT_MAX_BYTES });
      if ('content' in d && d.content) {
        const body = (await readAll(d.content, TEXT_MAX_BYTES + 1)).toString('utf8');
        text = part === parts.plain ? body : htmlToText(body, { wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }] });
      }
    }
    const env = m.envelope;
    return {
      uid: m.uid,
      from: who(env?.from),
      to: who(env?.to),
      cc: who(env?.cc),
      date: when(m.internalDate ?? env?.date),
      subject: env?.subject?.trim() || '(sin asunto)',
      text: text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(),
      files: parts.files,
      messageId: env?.messageId,
    };
  });
}

/** One file of a message, decoded. Null when the message or the part is not there. */
export async function attachmentOf(
  client: ImapFlow,
  folder: string,
  uid: number,
  part: string,
  maxBytes: number,
): Promise<{ name: string; mediaType: string; bytes: Buffer } | 'too_large' | null> {
  return inFolder(client, folder || 'INBOX', async () => {
    const m = await client.fetchOne(String(uid), { uid: true, bodyStructure: true }, { uid: true });
    if (!m) return null;
    const info = partsOf(m.bodyStructure).files.find((f) => f.part === part);
    if (!info) return null;
    if (info.size > maxBytes * 1.4) return 'too_large'; // base64 grows a file by a third
    const d = await client.download(String(uid), part, { uid: true, maxBytes: maxBytes + 1 });
    if (!('content' in d) || !d.content) return null;
    let bytes: Buffer;
    try {
      bytes = await readAll(d.content, maxBytes);
    } catch {
      return 'too_large';
    }
    return { name: d.meta?.filename ?? info.name, mediaType: (d.meta?.contentType ?? info.mediaType).toLowerCase(), bytes };
  });
}

// ---- Drafts ----

export interface Draft {
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  /** The message it answers, in INBOX (or `folder`): sets In-Reply-To and References. */
  replyTo?: { folder: string; uid: number };
}

/** The folder a mailbox keeps drafts in: the one marked \Drafts, else one with a usual name. */
export async function draftsFolder(client: ImapFlow): Promise<string | null> {
  const list = await client.list();
  const marked = list.find((m) => m.specialUse === '\\Drafts');
  if (marked) return marked.path;
  const named = list.find((m) => /^(inbox[./])?(drafts|borradores|draft|entwürfe|brouillons)$/i.test(m.path));
  return named?.path ?? null;
}

/** Leaves `d` in the mailbox's drafts, from its own address. Never sends: there is no SMTP here. Returns the folder. */
export async function saveDraft(client: ImapFlow, from: string, d: Draft): Promise<{ folder: string }> {
  const folder = await draftsFolder(client);
  if (!folder) throw new MailboxRefused('no_folder');
  let inReplyTo: string | undefined;
  let references: string | undefined;
  if (d.replyTo) {
    const { folder: inbox, uid } = d.replyTo;
    const original = await inFolder(client, inbox || 'INBOX', () =>
      client.fetchOne(String(uid), { uid: true, envelope: true, headers: ['references'] }, { uid: true }),
    );
    if (original && original.envelope?.messageId) {
      inReplyTo = original.envelope.messageId;
      const prior = original.headers?.toString('utf8').replace(/^references:\s*/i, '').replace(/\s+/g, ' ').trim();
      references = [prior, inReplyTo].filter(Boolean).join(' ');
    }
  }
  const raw = await new MailComposer({
    from,
    to: d.to,
    cc: d.cc.length ? d.cc : undefined,
    subject: d.subject,
    text: d.text,
    inReplyTo,
    references,
    date: new Date(),
  })
    .compile()
    .build();
  await client.append(folder, raw, ['\\Draft', '\\Seen']);
  return { folder };
}
