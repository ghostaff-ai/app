// Everything an organisation has, in one ZIP that opens without Ghostaff (docs/plans/ongoing/leave-and-export.md,
// slice 2). An owner asks for a link (POST /orgs/:orgId/export-link) and the ZIP is written as the link is downloaded
// (GET /exports/:token), read from the database, the files and the record a piece at a time: nothing of it is stored
// or held whole in memory. No password, key or token goes in it (exportTables.ts).
//
// A piece that can't be read is named in FALTA.txt inside the ZIP, never skipped in silence; the database failing
// breaks the download instead, so a cut ZIP never looks whole.

import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadable } from 'node:stream/web';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ZipFile } from 'yazl';
import { Refusal } from './connections';
import { EXPORTED, type ExportTable } from './exportTables';
import { log, nameOnly } from './log';
import type { RecordRepo } from './recordSync';

type Row = Record<string, unknown>;

export interface ExportFile {
  bucket: string;
  name: string;
}

export interface ExportStore {
  /** Opens a link by its token: the organisation it exports, or why not. */
  open(tokenHash: string, seconds: number): Promise<{ outcome: 'ok'; linkId: string; orgId: string } | { outcome: 'busy' | 'gone' }>;
  /** The link may be opened again. */
  release(linkId: string): Promise<void>;
  /** Its own row, whole. */
  organisation(orgId: string): Promise<Row & { name: string; slug: string; record_repo: string | null }>;
  /** Every row of a table, a page at a time, in its key's order. */
  rows(orgId: string, table: string, t: ExportTable): AsyncIterable<Row>;
  /** A chat's messages, oldest first. */
  messages(orgId: string, threadId: string): AsyncIterable<Row>;
  /** Every file of the organisation, in every bucket. */
  files(orgId: string): AsyncIterable<ExportFile>;
  /** A file, opened and not yet read: it may be far bigger than what is held in memory. */
  openFile(file: ExportFile): Promise<AsyncIterable<Uint8Array>>;
}

export interface ExportDeps {
  store: ExportStore;
  recordFor(orgId: string): Promise<RecordRepo | null>;
  /** The record with its whole history as a git bundle; null when the customer's own GitHub holds it. */
  recordBundle(orgId: string): Promise<AsyncIterable<Uint8Array> | null>;
  now?: () => Date;
}

/** How long one download may take: the engine's own request timeout (scripts/deploy-engine.sh). */
export const EXPORT_SECONDS = 900;
/** How many of the record's files are fetched at once: enough to be quick, little enough to hold in memory. */
const AHEAD = 4;

const TOKEN = /^gex_[0-9a-f]{64}$/;

/** Opens a link, or refuses: 404 for one that is no longer good, 409 while it is being downloaded. */
export async function openExport(deps: ExportDeps, token: string): Promise<{ linkId: string; orgId: string }> {
  if (!TOKEN.test(token)) throw new Refusal(404, 'not_found', 'no such export');
  const o = await deps.store.open(createHash('sha256').update(token).digest('hex'), EXPORT_SECONDS);
  if (o.outcome === 'busy') throw new Refusal(409, 'busy', 'this export is being downloaded already');
  if (o.outcome !== 'ok') throw new Refusal(404, 'not_found', 'no such export');
  return { linkId: o.linkId, orgId: o.orgId };
}

// ---- Names and text ----

/** One piece of a path inside the ZIP: readable, and safe to unpack on any system. */
export const pathPiece = (name: string, or: string): string => {
  const whole = name
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '');
  // Cut before its extension, or nothing opens it.
  const ext = whole.length > 80 ? (/\.[^. ]{1,9}$/.exec(whole)?.[0] ?? '') : '';
  const clean = whole.slice(0, 80 - ext.length).replace(/[. ]+$/, '') + ext;
  // Names Windows keeps for itself, whatever their extension.
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? `_${clean}` : clean || or;
};

/** A path of the record as it is, or null for one that would unpack outside its folder. */
const safePath = (path: string) => (path.split('/').some((s) => !s || s === '.' || s === '..') || path.includes('\\') || path.includes('\0') ? null : path);

/** One cell of a CSV, quoted; what a spreadsheet would run as a formula is kept as text. */
export const csvCell = (v: unknown): string => {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

async function* chained(lists: AsyncIterable<Row>[]): AsyncIterable<Row> {
  for (const l of lists) yield* l;
}

async function* csv(columns: [string, string][], rows: AsyncIterable<Row>): AsyncIterable<string> {
  yield `\ufeff${columns.map(([, title]) => csvCell(title)).join(',')}\r\n`;
  for await (const r of rows) yield `${columns.map(([c]) => csvCell(r[c])).join(',')}\r\n`;
}

async function* jsonArray(rows: AsyncIterable<Row>): AsyncIterable<string> {
  let first = true;
  yield '[';
  for await (const r of rows) {
    yield `${first ? '\n' : ',\n'}${JSON.stringify(r)}`;
    first = false;
  }
  yield '\n]\n';
}

/** The four lists a person opens in a spreadsheet; the same rows are whole in datos/. */
const SHEETS: { file: string; tables: string[]; columns: [string, string][] }[] = [
  {
    file: 'decisiones.csv',
    tables: ['decisions'],
    columns: [['created_on', 'Fecha'], ['question', 'Pregunta'], ['context', 'Contexto'], ['proposed_by', 'La trajo'], ['answer', 'Respuesta'], ['answer_text', 'En sus palabras'], ['answer_note', 'Nota'], ['answered_by_name', 'Quién decidió'], ['answered_at', 'Cuándo']],
  },
  {
    file: 'tareas.csv',
    tables: ['plan_tasks'],
    columns: [['title', 'Tarea'], ['state', 'Estado'], ['owner_name', 'De quién'], ['due', 'Para cuándo'], ['notes', 'Notas'], ['created', 'Creada'], ['done', 'Hecha']],
  },
  {
    file: 'contactos.csv',
    tables: ['external_parties'],
    columns: [['name', 'Nombre'], ['kind', 'Tipo'], ['role', 'Qué hace'], ['email', 'Correo'], ['phone', 'Teléfono'], ['website', 'Web']],
  },
  // While it closes, who was in it is in the second.
  { file: 'personas.csv', tables: ['memberships', 'closing_members'], columns: [['display_name', 'Nombre'], ['role', 'Papel'], ['created_at', 'Desde']] },
];

interface Place {
  /** The chat's folder name. */
  chat: string;
}

/** Text of a chat's message, as someone reads it; a card or a widget is named and is whole in datos/messages.json. */
export function messageText(parts: unknown, fileOf: (path: string) => string | null): string {
  if (!Array.isArray(parts)) return '';
  const out: string[] = [];
  for (const p of parts as Row[]) {
    if (p.type === 'text' && typeof p.text === 'string') out.push(p.text);
    else if (p.type === 'voice' || p.type === 'audio' || p.type === 'document') {
      const what = p.type === 'document' ? String(p.name ?? 'Archivo') : p.type === 'audio' ? String(p.title ?? 'Audio') : 'Nota de voz';
      const at = typeof p.path === 'string' ? fileOf(p.path) : null;
      out.push(at ? `[${what}](../${encodeURI(at)})` : `[${what}]`);
    } else if (p.type === 'quote' || p.type === 'forward') out.push(`> ${String(p.authorName ?? p.from ?? '')}: ${String(p.text ?? '')}`.trim());
    else if (p.type === 'action') out.push(`[${String(p.label ?? 'Acción')}: ${String(p.status ?? '')}${p.decidedBy ? `, ${String(p.decidedBy)}` : ''}]`);
    else out.push(`[${String(p.type)}]`);
  }
  return out.join('\n\n');
}

/** Where a chat's file goes in the ZIP: `<org>/<thread>/<message>/<name>` or `<org>/<thread>/<message>.<ext>`. */
export function fileInZip(name: string, places: Map<string, Place>): string {
  const [, thread = '', message = '', ...rest] = name.split('/');
  const chat = places.get(thread)?.chat ?? 'otros';
  return `archivos/${chat}/${rest.length ? `${message.slice(0, 8)}-${pathPiece(rest.join('-'), 'archivo')}` : pathPiece(message, 'audio')}`;
}

const README = (org: string, day: string) => `# ${org}, en Ghostaff

Todo lo que ${org} tenía en Ghostaff el ${day}.

- \`chats/\`: cada conversación, para leer.
- \`archivos/\`: las fotos, los documentos y los audios de los chats, por chat.
- \`registro/\`: la memoria y las instrucciones de los agentes, tal como están.
- \`registro.bundle\`: ese mismo registro con toda su historia. Se abre con git: \`git clone registro.bundle\`. No está si vuestro registro ya vive en vuestro GitHub.
- \`decisiones.csv\`, \`tareas.csv\`, \`contactos.csv\`, \`personas.csv\`: se abren con Excel o Google Sheets.
- \`datos/\`: todo lo demás, tabla a tabla, en JSON.
- \`FALTA.txt\`: solo si algo no se pudo leer. Dice qué.

No lleva contraseñas ni claves: las de vuestras cuentas las tenéis en cada servicio.
`;

// ---- The ZIP ----

/** The ZIP as a stream. It ends in an error, never quietly short, when the database can't be read. */
export async function exportZip(deps: ExportDeps, orgId: string): Promise<{ filename: string; body: Readable }> {
  const org = await deps.store.organisation(orgId);
  const now = (deps.now ?? (() => new Date()))();
  const day = now.toISOString().slice(0, 10);
  const zip = new ZipFile();
  const body = zip.outputStream as Readable;
  void write(deps, orgId, org, day, now, zip).then(
    () => zip.end(),
    (e: unknown) => {
      // Closed by whoever was downloading: nothing of ours failed.
      if (body.destroyed) return log.info('engine.export.cut', { orgId });
      log.error('engine.export.failed', { orgId, error: e });
      body.destroy(e instanceof Error ? e : new Error('export failed'));
    },
  );
  return { filename: `${pathPiece(org.slug, 'ghostaff')}-${day}.zip`, body };
}

/**
 * The ZIP as a response's body, read only as fast as it is downloaded. Not Readable.toWeb: when whoever downloads goes
 * away while a piece is on its way, that one throws outside any request and takes the engine down with it.
 */
export function webStream(body: Readable): ReadableStream<Uint8Array> {
  const pieces = body[Symbol.asyncIterator]() as AsyncIterator<Uint8Array>;
  return new ReadableStream<Uint8Array>({
    async pull(out) {
      const { done, value } = await pieces.next();
      if (done) out.close();
      else out.enqueue(value);
    },
    cancel() {
      body.destroy();
    },
  });
}

async function write(deps: ExportDeps, orgId: string, org: Awaited<ReturnType<ExportStore['organisation']>>, day: string, mtime: Date, zip: ZipFile): Promise<void> {
  const { store } = deps;
  const out = zip.outputStream as Readable;
  const missing: string[] = [];
  const used = new Set<string>();
  /** A name nothing else has, whatever the system it is unpacked on (`A.txt` and `a.txt` are one file on a Mac). */
  const unique = (path: string) => {
    let p = path;
    const dot = path.lastIndexOf('.');
    const at = dot > path.lastIndexOf('/') + 1 ? dot : path.length;
    for (let n = 2; used.has(p.toLowerCase()); n++) p = `${path.slice(0, at)} (${n})${path.slice(at)}`;
    used.add(p.toLowerCase());
    return p;
  };
  /** The files' names, chosen before they are written, as the chats link to them. */
  const taken = new Set<string>();
  /** Resolves once the file is written, so what is read next is read only when there is room for it. */
  const add = (path: string, content: Uint8Array | AsyncIterable<string | Uint8Array>, compress = true) =>
    new Promise<void>((resolve, reject) => {
      const source = content instanceof Uint8Array ? Readable.from([Buffer.from(content.buffer, content.byteOffset, content.byteLength)], { objectMode: false }) : Readable.from(content, { objectMode: false });
      const cut = () => {
        source.destroy();
        reject(new Error('the download was cut'));
      };
      source.on('error', reject);
      source.once('end', () => {
        out.off('close', cut);
        resolve();
      });
      out.once('close', cut);
      zip.addReadStream(source, taken.has(path) ? path : unique(path), { mtime, compress });
    });
  const text = (path: string, s: string) => add(path, Buffer.from(s, 'utf8'));

  await text('LEEME.md', README(org.name, day));

  // Chats first: the files take their folder's name from them.
  const places = new Map<string, Place>();
  const agents = new Map<string, string>();
  for await (const a of store.rows(orgId, 'agents', EXPORTED.agents!)) agents.set(String(a.id), String(a.name));
  const folders = new Set<string>();
  for await (const t of store.rows(orgId, 'threads', EXPORTED.threads!)) {
    const name = pathPiece(t.kind === 'general' ? 'General' : (agents.get(String(t.agent_id)) ?? String(t.title)), 'chat');
    let chat = name;
    for (let n = 2; folders.has(chat.toLowerCase()); n++) chat = `${name} (${n})`;
    folders.add(chat.toLowerCase());
    places.set(String(t.id), { chat });
  }

  // Every file's place is known before the chats that link to it are written.
  const files: { file: ExportFile; path: string }[] = [];
  const pathOf = new Map<string, string>();
  for await (const f of store.files(orgId)) {
    // A run's transcript is the engine's own log of it, kept 90 days (exportTables.ts says the rest).
    if (f.bucket === 'run-transcripts') continue;
    const path = unique(f.bucket === 'avatars' ? `archivos/logo-${pathPiece(f.name.split('/').pop() ?? '', 'logo')}` : fileInZip(f.name, places));
    taken.add(path);
    files.push({ file: f, path });
    pathOf.set(f.name, path);
  }

  for (const [thread, { chat }] of places) await add(`chats/${chat}.md`, chatText(store, orgId, thread, chat, (p) => pathOf.get(p) ?? null));

  for (const s of SHEETS) await add(s.file, csv(s.columns, chained(s.tables.map((t) => store.rows(orgId, t, EXPORTED[t]!)))));
  await text('datos/organizations.json', `${JSON.stringify([org], null, 1)}\n`);
  for (const [table, t] of Object.entries(EXPORTED)) await add(`datos/${t.schema ? `${t.schema}-` : ''}${table}.json`, jsonArray(store.rows(orgId, table, t)));

  const fetched = async <T>(items: T[], what: (i: T) => string, get: (i: T) => Promise<Uint8Array>, put: (i: T, content: Uint8Array) => Promise<void>) => {
    for (let i = 0; i < items.length; i += AHEAD) {
      const batch = items.slice(i, i + AHEAD);
      const got = await Promise.all(batch.map((x) => get(x).catch((e: unknown) => (log.warn('engine.export.piece.failed', { orgId, error: nameOnly(e) }), null))));
      for (const [n, content] of got.entries()) {
        if (content !== null) await put(batch[n]!, content);
        else missing.push(what(batch[n]!));
      }
    }
  };

  try {
    const record = await deps.recordFor(orgId);
    // One it has and this engine can't reach is missing, not absent.
    if (!record && org.record_repo) throw new Error('the record could not be reached');
    if (record) {
      const tree = (await record.wholeTree((await record.head()).sha)).filter((f) => {
        if (safePath(f.path)) return true;
        missing.push(`registro/${f.path}`);
        return false;
      });
      await fetched(tree, (f) => `registro/${f.path}`, async (f) => new Uint8Array(await record.blobBytes(f.sha)), (f, bytes) => add(`registro/${f.path}`, bytes));
      const bundle = await deps.recordBundle(orgId);
      if (bundle) await add('registro.bundle', bundle, false);
    }
  } catch (e) {
    if (out.destroyed) throw e;
    log.error('engine.export.record.failed', { orgId, error: e });
    missing.push('registro/ (el registro, entero o en parte)');
  }

  // One at a time: a file opened and left waiting while another downloads slowly is a connection storage closes.
  for (const f of files) {
    let content: AsyncIterable<Uint8Array>;
    try {
      content = await store.openFile(f.file);
    } catch (e) {
      log.warn('engine.export.piece.failed', { orgId, error: nameOnly(e) });
      missing.push(f.path);
      continue;
    }
    await add(f.path, content, false);
  }

  if (missing.length) await text('FALTA.txt', `No hemos podido leer esto. Pide otro enlace para intentarlo de nuevo.\n\n${missing.map((m) => `- ${m}`).join('\n')}\n`);
  log.info('engine.export.finished', { orgId, files: files.length, missing: missing.length });
}

async function* chatText(store: ExportStore, orgId: string, thread: string, title: string, fileOf: (p: string) => string | null): AsyncIterable<string> {
  yield `# ${title}\n`;
  for await (const m of store.messages(orgId, thread)) {
    if (m.deleted_at) yield `\n**${String(m.author_name)}**, ${when(m.created_at)}\n\n(mensaje eliminado)\n`;
    else yield `\n**${String(m.author_name)}**, ${when(m.created_at)}\n\n${messageText(m.parts, fileOf)}\n`;
  }
}

const when = (at: unknown) => new Date(String(at)).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'medium', timeStyle: 'short' });

// ---- The store ----

const PAGE = 500;

/** PostgREST's filter for what comes after a row, in the order of these columns: a > x, or a = x and b > y… */
export const afterRow = (key: string[], row: Row): string =>
  key
    .map((k, i) => {
      const is = (c: string, op: string) => `${c}.${op}."${String(row[c]).replace(/[\\"]/g, '\\$&')}"`;
      const all = [...key.slice(0, i).map((c) => is(c, 'eq')), is(k, 'gt')];
      return all.length > 1 ? `and(${all.join(',')})` : all[0]!;
    })
    .join(',');

/** Over Supabase with the service role, always for one organisation. */
export function supabaseExportStore(admin: SupabaseClient): ExportStore {
  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  return {
    async open(tokenHash, seconds) {
      const [r] = check(await admin.rpc('open_export_link', { hash: tokenHash, seconds })) as { outcome: 'ok' | 'busy' | 'gone'; link_id: string; org_id: string }[];
      if (!r) throw new Error('open_export_link answered nothing');
      return r.outcome === 'ok' ? { outcome: 'ok', linkId: r.link_id, orgId: r.org_id } : { outcome: r.outcome };
    },
    async release(linkId) {
      check(await admin.from('export_links').update({ busy_until: null }).eq('id', linkId));
    },
    async organisation(orgId) {
      return check(await admin.from('organizations').select('*').eq('id', orgId).single<Row & { name: string; slug: string; record_repo: string | null }>())!;
    },
    async *rows(orgId, table, t) {
      let last: Row | null = null;
      for (;;) {
        let q = admin.schema(t.schema ?? 'public').from(table).select('*').eq('org_id', orgId);
        for (const k of t.key) q = q.order(k);
        // From the last row read, never by position: a row written or deleted meanwhile moves nothing.
        if (last) q = q.or(afterRow(t.key, last));
        q = q.limit(PAGE);
        const page = check(await q) as Row[];
        last = page.length ? { ...page.at(-1)! } : null;
        for (const r of page) {
          for (const c of t.without ?? []) delete r[c];
          yield r;
        }
        if (page.length < PAGE) return;
      }
    },
    async *messages(orgId, threadId) {
      let last: { created_at: string; id: string } | null = null;
      for (;;) {
        let q = admin.from('messages').select('id, author_name, parts, created_at, deleted_at').eq('org_id', orgId).eq('thread_id', threadId).order('created_at').order('id').limit(PAGE);
        if (last) q = q.or(`created_at.gt."${last.created_at}",and(created_at.eq."${last.created_at}",id.gt.${last.id})`);
        const page = check(await q) as { id: string; created_at: string }[];
        yield* page as unknown as Row[];
        if (page.length < PAGE) return;
        last = page.at(-1)!;
      }
    },
    async *files(orgId) {
      let after = { bucket: '', name: '' };
      for (;;) {
        const page = check(await admin.rpc('organisation_objects', { target_org: orgId, after_bucket: after.bucket, after_name: after.name, max_rows: PAGE })) as { bucket_id: string; name: string }[];
        for (const f of page) yield { bucket: f.bucket_id, name: f.name };
        if (page.length < PAGE) return;
        after = { bucket: page.at(-1)!.bucket_id, name: page.at(-1)!.name };
      }
    },
    async openFile(file) {
      const { data, error } = await admin.storage.from(file.bucket).download(file.name).asStream();
      if (error) throw error;
      const stream = Readable.fromWeb(data as WebReadable<Uint8Array>);
      // Whoever reads it is told when it breaks. With nobody reading, an error with no listener takes the engine down.
      return stream.on('error', () => {});
    },
  };
}
