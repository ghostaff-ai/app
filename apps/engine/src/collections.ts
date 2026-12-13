// Each agent's collections (docs/plans/ongoing/sede-and-trays.md, decision 6): its record's
// `agentes/<slug>/colecciones/<nombre>.yaml` projected into `collections` and `collection_items` on every
// sync, read again only when a file's blob changed or a move waits, and the moves people made in the app
// written back into the files, in the same write-back commit as the decisions' answers and the trays'
// (recordSync.ts). The record wins: when the agent changed an item's stage since it was moved, the move
// is dropped.
//
// A chat agent keeps its collections through two tools, as its trays (trays.ts): checked with the
// sync's own reader, committed signed with who it works for, and projected at once.

import { COLLECTION_LIMITS, type CollectionItemContent, type CollectionStage, type SkippedBlock } from '@ghostaff/shared';
import {
  agentCollectionsDir,
  COLLECTION_NAME,
  collectionFormat,
  collectionNameOf,
  collectionPath,
  madridInstant,
  readCollection,
  writeCollectionMoves,
} from '@ghostaff/shared/record';
import { log } from './log';
import { skippedLine, viewNote } from './unreadFiles';
import type { RecordChange, RecordRepo, RecordSyncStore } from './recordSync';
import { type AgentTools, step, TOOL_OUTPUT_LIMIT, type ToolSpec, WORKING } from './tools';

/** A move an item holds in the database, as the sync needs it. */
export interface StoredCollectionMove {
  rowId: string;
  itemId: string;
  /** The file's stage when the person moved it. */
  from: string;
  to: string;
  byName: string | null;
  at: string;
  writtenBack: boolean;
}

/** A collection as the database has it: the blob it was read from, and the moves its items hold. */
export interface StoredCollection {
  id: string;
  agentId: string;
  name: string;
  sha: string;
  moves: StoredCollectionMove[];
}

/** A collection read from its file, for the store to write. */
export interface CollectionProjection {
  orgId: string;
  agentId: string;
  name: string;
  title: string;
  explanation: string | null;
  stages: CollectionStage[];
  filters: string[];
  skipped: SkippedBlock[];
  sha: string;
  /** Every item, in the file's order, with its stage in the file; any other row of the collection goes. */
  items: Array<{ itemId: string; position: number; stage: string; content: CollectionItemContent }>;
}

/** A row and the move's time: what a mark or a clear names, so a move made again meanwhile is left alone. */
export interface MoveRef {
  rowId: string;
  at: string;
}

/** A move the sync wrote into the file: its row, its time and the stage the file has now. */
export interface WrittenMove extends MoveRef {
  stage: string;
}

/** The database as the collections' sync needs it (service role). */
export interface CollectionStore {
  collections(orgId: string): Promise<StoredCollection[]>;
  /** The collection and its items from its file, keeping the moves made on them. */
  setCollection(c: CollectionProjection): Promise<void>;
  /** Its file could not be read: say why, and keep the items it had. */
  failCollection(collectionId: string, sha: string, error: string): Promise<void>;
  /** Its file is gone from the record: the collection and its items go. */
  removeCollection(collectionId: string): Promise<void>;
  /**
   * These moves are in the agent's files now. One made again, or taken back, while the sync wrote is
   * set against the stage the file has; the collection is read again on the next sync.
   */
  markCollectionWrittenBack(written: WrittenMove[]): Promise<void>;
  /** These moves are done with: the file has them, or the agent's own stage won. The items show the file's stage. */
  clearCollectionMoves(moves: MoveRef[]): Promise<void>;
}

/** What one sync of the collections leaves for the write-back commit. */
export interface CollectionSync {
  notes: string[];
  /** The files with the moves written in. */
  changes: RecordChange[];
  /** The moves written, to mark once the commit lands. */
  written: WrittenMove[];
  /** Which collections, for the commit's message: `comercial/organizadores`. */
  collections: string[];
}

const AGENTS_DIR = 'agentes';
const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);
/** How a move is signed when its person left no name. */
const SOMEONE = 'Alguien del equipo';

/**
 * Projects every agent's collections and works out the moves to write back. Never throws: a collection
 * is never worth failing the organisation's sync for, so a failure is one line of the tick's summary.
 */
export async function projectCollections(
  store: CollectionStore & Pick<RecordSyncStore, 'instructedAgents'>,
  repo: RecordRepo,
  orgId: string,
  ref: string,
): Promise<CollectionSync> {
  const out: CollectionSync = { notes: [], changes: [], written: [], collections: [] };
  try {
    const agents = await store.instructedAgents(orgId);
    const stored = await store.collections(orgId);
    if (!agents.length && !stored.length) return out;
    const blobs = await repo.tree(AGENTS_DIR, ref);
    for (const c of stored) {
      // An agent that lost its slug, or is no longer the organisation's, keeps no collection.
      if (!agents.some((a) => a.id === c.agentId)) {
        await store.removeCollection(c.id);
        out.notes.push(`collection ${c.name} gone: its agent has no folder`);
      }
    }
    for (const a of agents) {
      const prefix = `${a.slug}/colecciones/`;
      const files = blobs
        .filter((f) => f.path.startsWith(prefix) && !f.path.slice(prefix.length).includes('/'))
        .flatMap((f) => {
          const name = collectionNameOf(f.path.slice(prefix.length));
          return name ? [{ name, sha: f.sha }] : [];
        })
        .sort((x, y) => x.name.localeCompare(y.name));
      const mine = stored.filter((c) => c.agentId === a.id);
      // The collections it has first, then new ones by name: one more file never takes the place, and the moves, of one people use.
      const known = (f: { name: string }) => mine.some((c) => c.name === f.name);
      const ordered = [...files.filter(known), ...files.filter((f) => !known(f))];
      const kept = ordered.slice(0, COLLECTION_LIMITS.collections);
      if (ordered.length > kept.length) {
        out.notes.push(`${a.slug}: collections past ${COLLECTION_LIMITS.collections} not read (${ordered.slice(kept.length).map((f) => f.name).join(', ')})`);
      }
      for (const c of mine) {
        if (kept.some((f) => f.name === c.name)) continue;
        await store.removeCollection(c.id);
        out.notes.push(`${a.slug}: collection ${c.name} gone`);
      }
      for (const f of kept) {
        const c = mine.find((x) => x.name === f.name);
        await projectOne(store, repo, out, { orgId, agentId: a.id, slug: a.slug, name: f.name, sha: f.sha, stored: c ?? null });
      }
    }
  } catch (e) {
    out.notes.push(`collections not read: ${why(e)}`);
  }
  return out;
}

async function projectOne(
  store: CollectionStore,
  repo: RecordRepo,
  out: CollectionSync,
  f: { orgId: string; agentId: string; slug: string; name: string; sha: string; stored: StoredCollection | null },
): Promise<void> {
  const label = `${f.slug}/${f.name}`;
  const moves = f.stored?.moves ?? [];
  const pending = moves.filter((m) => !m.writtenBack);
  const changed = f.stored?.sha !== f.sha;
  if (!changed && !pending.length) return;
  const raw = await repo.blob(f.sha);
  let read: ReturnType<typeof readCollection>;
  try {
    read = readCollection(raw);
  } catch (e) {
    if (f.stored && changed) await store.failCollection(f.stored.id, f.sha, why(e));
    out.notes.push(`${label}: collection not read (${why(e)})`);
    return;
  }
  const byId = new Map(read.items.map((i) => [i.id, i]));
  const stages = new Set(read.stages.map((s) => s.id));
  const clear: MoveRef[] = [];
  const live: StoredCollectionMove[] = [];
  for (const m of moves) {
    const it = byId.get(m.itemId);
    // Written back: once read again, the file has it and its stage is the item's.
    if (m.writtenBack) {
      if (changed) clear.push({ rowId: m.rowId, at: m.at });
      continue;
    }
    // Gone from the file: the row goes with it.
    if (!it) {
      out.notes.push(`${label}: move of ${m.itemId} dropped: the item left the file`);
      continue;
    }
    if (it.stage === m.to) clear.push({ rowId: m.rowId, at: m.at });
    else if (!stages.has(m.to)) {
      clear.push({ rowId: m.rowId, at: m.at });
      out.notes.push(`${label}: move of ${m.itemId} dropped: the collection no longer has ${m.to}`);
    } else if (it.stage !== m.from) {
      clear.push({ rowId: m.rowId, at: m.at });
      out.notes.push(`conflict on ${label}/${m.itemId}: app moved it to ${m.to}, the agent to ${it.stage}; kept the record's`);
    } else live.push(m);
  }
  if (changed) {
    await store.setCollection({
      orgId: f.orgId,
      agentId: f.agentId,
      name: f.name,
      title: read.title,
      explanation: read.explanation,
      stages: read.stages,
      filters: read.filters,
      skipped: read.skipped,
      sha: f.sha,
      items: read.items.map(({ id, stage, ...content }, position) => ({ itemId: id, position, stage, content })),
    });
    out.notes.push(`${label}: collection, ${read.items.length} items${read.skipped.length ? `, ${read.skipped.length} skipped` : ''}`);
  }
  if (clear.length) await store.clearCollectionMoves(clear);
  if (!live.length) return;
  const w = writeCollectionMoves(
    raw,
    live.map((m) => ({ id: m.itemId, fase: m.to, desde: m.from, por: m.byName?.trim() || SOMEONE, fecha: madridInstant(new Date(m.at)) })),
  );
  for (const r of w.refused) out.notes.push(`${label}: move of ${r.id} not written (${r.reason})`);
  const rows = live.filter((m) => w.written.includes(m.itemId)).map((m) => ({ rowId: m.rowId, at: m.at, stage: m.to }));
  if (!rows.length) return;
  out.changes.push({ path: collectionPath(f.slug, f.name), content: w.content });
  out.written.push(...rows);
  out.collections.push(label);
}

// The chat's tools.

export const COLLECTION_VIEW = 'collection_view';
export const COLLECTION_WRITE = 'collection_write';

export interface CollectionDeps {
  /** What the sync writes, to project a collection at once after a write. */
  store: CollectionStore & Pick<RecordSyncStore, 'instructedAgents'>;
  /** How a member signs, for the commit («Comercial (por Ana)»). */
  memberName(orgId: string, userId: string): Promise<string | null>;
}

/** The largest collection a chat agent may change whole: one it can read back whole with collection_view. */
const CHAT_COLLECTION_BYTES = TOOL_OUTPUT_LIMIT - 200;

const SPECS: ToolSpec[] = [
  {
    name: COLLECTION_VIEW,
    description: 'Sin `nombre`, lista tus colecciones: cuántos elementos hay en cada fase. Con `nombre`, lee esa colección tal y como está en el registro: el fichero YAML entero.',
    input_schema: { type: 'object', properties: { nombre: { type: 'string', description: 'El nombre de la colección, sin .yaml (organizadores).' } } },
  },
  {
    name: COLLECTION_WRITE,
    description:
      'Guarda una colección entera: el fichero YAML completo, que sustituye al que haya, o la crea. Léela antes con collection_view si ya existe; puedes cambiar la `fase` de un elemento y quitar un `movido` que ya hayas atendido, pero nunca escribir uno. ' +
      'Si un elemento está mal escrito no se guarda nada y te digo cuál y por qué.',
    input_schema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'El nombre de la colección: minúsculas, números y guiones (organizadores).' },
        yaml: { type: 'string', description: 'El fichero entero, en YAML.' },
      },
      required: ['nombre', 'yaml'],
    },
  },
];

const STEPS: Record<string, string> = { [COLLECTION_VIEW]: 'Mirando sus colecciones', [COLLECTION_WRITE]: 'Guardando una colección' };

/** A failure the model hears, in words it can act on. */
class CollectionRefusal extends Error {}

/** What a chat agent with collections reads in its system prompt. */
export function collectionLines(): string[] {
  return [
    `Tienes colecciones: lo que sigues por fases (organizadores, clientes), que Ghostaff enseña en tu página de «Metas y datos» como un tablero y donde una persona puede mover un elemento de fase. Míralas con ${COLLECTION_VIEW} y guárdalas con ${COLLECTION_WRITE}.`,
    ...collectionFormat(),
  ];
}

const sameMove = (a: CollectionItemContent['moved'], b: CollectionItemContent['moved']) => !!a && !!b && a.from === b.from && a.by === b.by && a.at === b.at;

/** The collection tools of one agent of one organisation, whose record is `repo`. `userId` is who it works for in this turn. */
export function collectionTools(
  deps: CollectionDeps,
  repo: RecordRepo,
  ctx: { orgId: string; agentId: string; agentName: string; slug: string; userId: string | null },
): AgentTools {
  const dir = agentCollectionsDir(ctx.slug);

  const view = async (name: string | null): Promise<string> => {
    const head = await repo.head();
    if (name !== null) {
      const path = collectionPath(ctx.slug, name);
      const file = await repo.file(path, head.sha);
      if (file === null) return `No tienes ninguna colección «${name}» (\`${path}\`).`;
      if (Buffer.byteLength(file, 'utf8') > CHAT_COLLECTION_BYTES) {
        return `\`${path}\` es demasiado grande para leerla entera aquí. ${summary(name, file)}\nCámbiala en tus ejecuciones.`;
      }
      return `\`${path}\`:\n\n${file}${viewNote(() => readCollection(file), 'el elemento')}`;
    }
    const names = (await repo.files(dir, head.sha)).flatMap((f) => {
      const n = collectionNameOf(f.name);
      return n ? [{ name: n, content: f.content }] : [];
    });
    if (!names.length) return `Aún no tienes colecciones (\`${dir}/\`).`;
    return names.map((f) => summary(f.name, f.content)).join('\n');
  };

  const write = async (name: string, yaml: string): Promise<string> => {
    if (!COLLECTION_NAME.test(name)) throw new CollectionRefusal('El nombre va en minúsculas, números y guiones, sin .yaml (organizadores).');
    const content = yaml.endsWith('\n') ? yaml : `${yaml}\n`;
    let next: ReturnType<typeof readCollection>;
    try {
      next = readCollection(content);
    } catch (e) {
      throw new CollectionRefusal(`No la guardo: ${why(e)}.`);
    }
    if (Buffer.byteLength(content, 'utf8') > CHAT_COLLECTION_BYTES) throw new CollectionRefusal('Esta colección es demasiado grande para guardarla entera desde aquí; hazla en tus ejecuciones.');
    if (next.skipped.length) {
      throw new CollectionRefusal(`No la guardo, ${next.skipped.map((s) => skippedLine(s, 'el elemento')).join('; ')}. Corrígelo y vuelve a guardarla entera.`);
    }
    const path = collectionPath(ctx.slug, name);
    const who = ctx.userId ? await deps.memberName(ctx.orgId, ctx.userId).catch(() => null) : null;
    const by = who ? `${ctx.agentName} (por ${who})` : ctx.agentName;
    for (let attempt = 0; attempt < 2; attempt++) {
      const head = await repo.head();
      const current = await repo.file(path, head.sha);
      let before = new Map<string, CollectionItemContent['moved']>();
      if (current === null) {
        const others = (await repo.files(dir, head.sha)).filter((f) => collectionNameOf(f.name)).length;
        if (others >= COLLECTION_LIMITS.collections) throw new CollectionRefusal(`No la guardo: ya tienes ${COLLECTION_LIMITS.collections} colecciones.`);
      } else {
        if (Buffer.byteLength(current, 'utf8') > CHAT_COLLECTION_BYTES) throw new CollectionRefusal('Esta colección es demasiado grande para cambiarla entera desde aquí; cámbiala en tus ejecuciones.');
        try {
          before = new Map(readCollection(current).items.map((i) => [i.id, i.moved]));
        } catch {
          // A file that can't be read holds no move worth keeping: it is replaced whole.
        }
      }
      // A `movido` is Ghostaff's to write: the agent keeps one or takes it away, never makes one up.
      const forged = next.items.filter((i) => i.moved && !sameMove(i.moved, before.get(i.id) ?? null)).map((i) => `«${i.id}»`);
      if (forged.length) throw new CollectionRefusal(`No la guardo: \`movido\` lo escribe Ghostaff cuando una persona mueve un elemento, nunca tú (${forged.join(', ')}).`);
      if (await repo.commit(head, [{ path, content }], `colecciones: ${path} (${by})`)) {
        const synced = await projectCollections(deps.store, repo, ctx.orgId, (await repo.head()).sha);
        if (synced.notes.some((n) => n.startsWith('collections not read'))) log.warn('engine.collections.project.failed', { notes: synced.notes });
        const n = next.items.length;
        return `Guardada: «${next.title}», ${n} elemento${n === 1 ? '' : 's'}. Ya se ve en tus «Metas y datos».`;
      }
    }
    throw new CollectionRefusal('El registro ha cambiado mientras guardaba; inténtalo otra vez.');
  };

  const run = async (name: string, input: Record<string, unknown>): Promise<string> => {
    const nombre = typeof input.nombre === 'string' && input.nombre.trim() ? input.nombre.trim().replace(/\.yaml$/, '') : null;
    if (name === COLLECTION_VIEW) return view(nombre);
    if (!nombre) throw new CollectionRefusal('Falta `nombre`, el de la colección (organizadores).');
    if (typeof input.yaml !== 'string' || !input.yaml.trim()) throw new CollectionRefusal('Falta `yaml`, el fichero entero como texto.');
    return write(nombre, input.yaml);
  };

  return {
    specs: SPECS,
    accounts: [],
    stepFor: (name) => step(STEPS[name] ?? WORKING.text, 'files'),
    // Only Ghostaff changes: no approval card (as its trays).
    writes: (name) => !(name in STEPS),
    actionFor: (name) => STEPS[name] ?? name,
    async run(name, input) {
      if (!(name in STEPS)) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      try {
        return { content: await run(name, input as Record<string, unknown>), isError: false };
      } catch (e) {
        if (e instanceof CollectionRefusal) return { content: e.message, isError: true };
        log.error('engine.collections.tool.failed', { tool: name, error: e });
        return { content: 'No he podido guardar la colección ahora. Dilo tal cual y no digas que está guardada.', isError: true };
      }
    },
  };
}

/** One line about a collection: its title and how many items each stage has, or why it can't be read. */
function summary(name: string, raw: string): string {
  try {
    const c = readCollection(raw);
    const counts = c.stages.map((s) => `${s.name} ${c.items.filter((i) => i.stage === s.id).length}`).join(', ');
    const moved = c.items.filter((i) => i.moved).length;
    return `- ${name}: «${c.title}», ${counts}${moved ? `; ${moved} con movido` : ''}${c.skipped.length ? `; ${c.skipped.length} mal escritos` : ''}`;
  } catch (e) {
    return `- ${name}: no se puede leer (${why(e)})`;
  }
}
