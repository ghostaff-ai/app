// Each agent's trays (docs/plans/ongoing/sede-and-trays.md, decision 6): its record's
// `agentes/<slug>/bandejas/<nombre>.yaml` projected into `trays` and `tray_items` on every sync, read
// again only when a file's blob changed, and the answers people gave in the app written back into the
// files, in the decisions' write-back commit (recordSync.ts). The record wins: an item that already
// has a `respuesta` in the file is shown to nobody, and an app answer to it is dropped.
//
// A tray with `cada_uno: true` asks each person (docs/plans/ready/tray-answers-per-person.md): each answer is
// a row of `tray_item_answers`, written into the item's `respuestas` signed with its person's name, and the
// item stays in the file until the agent takes it out. There the record wins per person: a person already in
// `respuestas` keeps the record's answer, and one the agent took out of it is asked again.
//
// A chat agent keeps its trays through two tools, as its photo (photo.ts): checked with the sync's own
// reader, committed signed with who it works for, and projected at once.

import { type AutonomyLevel, type SkippedBlock, TRAY_LIMITS, type TrayAction, type TrayItemContent } from '@ghostaff/shared';
import { agentTraysDir, type ReadTray, readTray, TRAY_NAME, type TrayFileAnswer, trayAnswerTime, trayFormat, trayNameOf, trayPath, writeTrayAnswer } from '@ghostaff/shared/record';
import { dontWait } from './autonomy';
import { log } from './log';
import { skippedLine, viewNote } from './unreadFiles';
import type { RecordChange, RecordRepo, RecordSyncStore } from './recordSync';
import { type AgentTools, step, TOOL_OUTPUT_LIMIT, type ToolSpec, WORKING } from './tools';

/** An answer a tray's item holds in the database, as the sync needs it. */
export interface StoredTrayAnswer {
  /** The row: the item's, or with `perPerson` the person's answer's. */
  rowId: string;
  itemId: string;
  action: string;
  note: string | null;
  byName: string | null;
  byId: string | null;
  at: string;
  writtenBack: boolean;
  /** One person's answer in a `cada_uno` tray (a row of tray_item_answers), not the item's single answer. */
  perPerson: boolean;
}

/** Which row of tray_items or tray_item_answers an answer written back is, and when it was given. */
export interface WrittenTrayAnswer {
  rowId: string;
  at: string;
  perPerson: boolean;
}

/** A tray as the database has it: the blob it was read from, and the answers its items hold. */
export interface StoredTray {
  id: string;
  agentId: string;
  name: string;
  sha: string;
  answers: StoredTrayAnswer[];
}

/** A tray read from its file, for the store to write: the tray, and the items that wait for an answer. */
export interface TrayProjection {
  orgId: string;
  agentId: string;
  name: string;
  title: string;
  explanation: string | null;
  actions: TrayAction[];
  skipped: SkippedBlock[];
  sha: string;
  /** `cada_uno`: each person answers for themselves. */
  perPerson: boolean;
  /** Every item that waits, in the file's order; any other row of the tray goes. */
  items: Array<{ itemId: string; position: number; content: TrayItemContent }>;
  /** Items whose answer is cleared: the agent took it and asks again, its action is gone, or the tray now asks each person. */
  reopen: string[];
  /** People's answers that go, so the item waits for them again: taken out of `respuestas`, unwritable, or the tray no longer asks each person. */
  reopenPerPerson: Array<{ itemId: string; byId: string }>;
}

/** The database as the trays' sync needs it (service role). */
export interface TrayStore {
  trays(orgId: string): Promise<StoredTray[]>;
  /** The tray and its waiting items from its file, keeping the answers given to them. */
  setTray(t: TrayProjection): Promise<void>;
  /** Its file could not be read: say why, and keep the items it had. */
  failTray(trayId: string, sha: string, error: string): Promise<void>;
  /** Its file is gone from the record: the tray and its items go. */
  removeTray(trayId: string): Promise<void>;
  /** These answers are in the agent's files now: they can no longer be taken back. */
  markTrayWrittenBack(written: WrittenTrayAnswer[]): Promise<void>;
}

/** What one sync of the trays leaves for the write-back commit. */
export interface TraySync {
  notes: string[];
  /** The files with the answers written in. */
  changes: RecordChange[];
  /** The answers written, to mark once the commit lands: each row with the answer's time, so one given again meanwhile isn't. */
  written: WrittenTrayAnswer[];
  /** Which trays, for the commit's message: `comercial/radar`. */
  trays: string[];
}

const AGENTS_DIR = 'agentes';
const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);
/** How an answer is signed when its person left no name. */
const SOMEONE = 'Alguien del equipo';

/**
 * Projects every agent's trays and works out the answers to write back. Never throws: a tray is
 * never worth failing the organisation's sync for, so a failure is one line of the tick's summary.
 */
export async function projectTrays(
  store: TrayStore & Pick<RecordSyncStore, 'instructedAgents'>,
  repo: RecordRepo,
  orgId: string,
  ref: string,
): Promise<TraySync> {
  const out: TraySync = { notes: [], changes: [], written: [], trays: [] };
  try {
    const agents = await store.instructedAgents(orgId);
    const stored = await store.trays(orgId);
    if (!agents.length && !stored.length) return out;
    const blobs = await repo.tree(AGENTS_DIR, ref);
    for (const t of stored) {
      // An agent that lost its slug, or is no longer the organisation's, keeps no tray.
      if (!agents.some((a) => a.id === t.agentId)) {
        await store.removeTray(t.id);
        out.notes.push(`tray ${t.name} gone: its agent has no folder`);
      }
    }
    for (const a of agents) {
      const prefix = `${a.slug}/bandejas/`;
      const files = blobs
        .filter((f) => f.path.startsWith(prefix) && !f.path.slice(prefix.length).includes('/'))
        .flatMap((f) => {
          const name = trayNameOf(f.path.slice(prefix.length));
          return name ? [{ name, sha: f.sha }] : [];
        })
        .sort((x, y) => x.name.localeCompare(y.name));
      const mine = stored.filter((t) => t.agentId === a.id);
      // The trays it has first, then new ones by name: one more file never takes the place, and the answers, of a tray people use.
      const known = (f: { name: string }) => mine.some((t) => t.name === f.name);
      const ordered = [...files.filter(known), ...files.filter((f) => !known(f))];
      const kept = ordered.slice(0, TRAY_LIMITS.trays);
      if (ordered.length > kept.length) out.notes.push(`${a.slug}: trays past ${TRAY_LIMITS.trays} not read (${ordered.slice(kept.length).map((f) => f.name).join(', ')})`);
      for (const t of mine) {
        if (kept.some((f) => f.name === t.name)) continue;
        await store.removeTray(t.id);
        out.notes.push(`${a.slug}: tray ${t.name} gone`);
      }
      for (const f of kept) {
        const t = mine.find((x) => x.name === f.name);
        await projectOne(store, repo, out, { orgId, agentId: a.id, slug: a.slug, name: f.name, sha: f.sha, stored: t ?? null });
      }
    }
  } catch (e) {
    out.notes.push(`trays not read: ${why(e)}`);
  }
  return out;
}

async function projectOne(
  store: TrayStore,
  repo: RecordRepo,
  out: TraySync,
  f: { orgId: string; agentId: string; slug: string; name: string; sha: string; stored: StoredTray | null },
): Promise<void> {
  const label = `${f.slug}/${f.name}`;
  const stored = f.stored?.answers ?? [];
  const changed = f.stored?.sha !== f.sha;
  if (!changed && !stored.some((x) => !x.writtenBack)) return;
  const raw = await repo.blob(f.sha);
  let read: ReturnType<typeof readTray>;
  try {
    read = readTray(raw);
  } catch (e) {
    if (f.stored && changed) await store.failTray(f.stored.id, f.sha, why(e));
    out.notes.push(`${label}: tray not read (${why(e)})`);
    return;
  }
  const plan = read.perPerson ? eachPersonsAnswers(label, read, stored) : singleAnswers(label, read, stored, changed);
  out.notes.push(...plan.notes);
  // Also with the same file, when answers given meanwhile must go (a race with the mode's switch).
  if (changed || plan.reopen.length || plan.reopenPerPerson.length) {
    await store.setTray({
      orgId: f.orgId,
      agentId: f.agentId,
      name: f.name,
      title: read.title,
      explanation: read.explanation,
      actions: read.actions,
      skipped: read.skipped,
      sha: f.sha,
      perPerson: read.perPerson,
      items: read.items.map(({ id, answers: _answers, ...content }, position) => ({ itemId: id, position, content })),
      reopen: plan.reopen,
      reopenPerPerson: plan.reopenPerPerson,
    });
    out.notes.push(`${label}: tray, ${read.items.length} waiting${read.skipped.length ? `, ${read.skipped.length} skipped` : ''}`);
  }
  // In the file already: nothing to write, and its person no longer sees the item.
  if (plan.recorded.length) await store.markTrayWrittenBack(plan.recorded.map(writtenOf));
  let content = raw;
  const rows: WrittenTrayAnswer[] = [];
  for (const x of plan.live) {
    try {
      // A person's answer is signed with their name, the key of `respuestas`: never with SOMEONE (eachPersonsAnswers keeps only the named).
      const por = x.perPerson ? x.byName!.trim() : x.byName?.trim() || SOMEONE;
      content = writeTrayAnswer(content, x.itemId, { accion: x.action, ...(x.note ? { nota: x.note } : {}), por, fecha: trayAnswerTime(new Date(x.at)) });
      rows.push(writtenOf(x));
    } catch (e) {
      out.notes.push(`${label}: answer to ${x.itemId} not written (${why(e)})`);
    }
  }
  if (!rows.length) return;
  out.changes.push({ path: trayPath(f.slug, f.name), content });
  out.written.push(...rows);
  out.trays.push(label);
}

/** What a tray's stored answers come to against its file. */
interface AnswerPlan {
  /** To write into the file, in this order. */
  live: StoredTrayAnswer[];
  reopen: string[];
  reopenPerPerson: Array<{ itemId: string; byId: string }>;
  /** People's answers the file already has from them: the record's stays, and theirs is marked written back. */
  recorded: StoredTrayAnswer[];
  notes: string[];
}

const writtenOf = (x: StoredTrayAnswer): WrittenTrayAnswer => ({ rowId: x.rowId, at: x.at, perPerson: x.perPerson });
const whose = (x: StoredTrayAnswer) => (x.byName?.trim() ? `${x.byName.trim()}'s answer` : 'an answer');
const person = (x: StoredTrayAnswer) => (x.byId ? [{ itemId: x.itemId, byId: x.byId }] : []);

/** An ordinary tray: one answer an item, for everyone. Any person's answer is from when it asked each person, and goes. */
function singleAnswers(label: string, read: ReadTray, stored: StoredTrayAnswer[], changed: boolean): AnswerPlan {
  const open = new Set(read.items.map((i) => i.id));
  const actions = new Set(read.actions.map((x) => x.id));
  const single = stored.filter((x) => !x.perPerson);
  const people = stored.filter((x) => x.perPerson);
  const notes: string[] = [];
  for (const x of single.filter((y) => !y.writtenBack)) {
    if (changed && read.answered.includes(x.itemId)) notes.push(`conflict on ${label}/${x.itemId}: app said ${x.action}, the record has its answer; kept the record's`);
    else if (changed && !open.has(x.itemId)) notes.push(`${label}: answer to ${x.itemId} dropped: the item left the file`);
    // Asked again whenever it is reopened, with the same file too.
    else if (open.has(x.itemId) && !actions.has(x.action)) notes.push(`${label}: answer to ${x.itemId} asked again: the tray no longer has ${x.action}`);
  }
  for (const x of people.filter((y) => !y.writtenBack)) {
    notes.push(`${label}: ${whose(x)} to ${x.itemId} dropped: ${open.has(x.itemId) ? 'the tray no longer asks each person' : 'the item left the file'}`);
  }
  return {
    // The answers still worth writing: to an item that waits, with an action the tray still has.
    live: single.filter((x) => !x.writtenBack && open.has(x.itemId) && actions.has(x.action)),
    reopen: single.filter((x) => open.has(x.itemId) && (x.writtenBack || !actions.has(x.action))).map((x) => x.itemId),
    // An item gone takes its people's answers with it (on delete cascade).
    reopenPerPerson: people.filter((x) => open.has(x.itemId)).flatMap(person),
    recorded: [],
    notes,
  };
}

/** A `cada_uno` tray: each person's answer to an item, matched by name with the file's `respuestas`. */
function eachPersonsAnswers(label: string, read: ReadTray, stored: StoredTrayAnswer[]): AnswerPlan {
  const actions = new Set(read.actions.map((x) => x.id));
  const plan: AnswerPlan = { live: [], reopen: [], reopenPerPerson: [], recorded: [], notes: [] };
  for (const x of stored) {
    const item = read.items.find((i) => i.id === x.itemId);
    if (!x.perPerson) {
      // One answer for everyone, from before the tray asked each person: each answers again. Gone with an item gone.
      if (item) plan.reopen.push(x.itemId);
      if (!x.writtenBack) plan.notes.push(`${label}: answer to ${x.itemId} ${item ? 'asked again: the tray now asks each person' : 'dropped: the item left the file'}`);
      continue;
    }
    if (!item) {
      if (!x.writtenBack) plan.notes.push(`${label}: ${whose(x)} to ${x.itemId} dropped: the item left the file`);
      continue;
    }
    const by = x.byName?.trim() ?? '';
    const inFile = by !== '' && item.answers.some((a) => a.por === by);
    if (x.writtenBack) {
      // The agent took it out of respuestas: it asks that person again.
      if (!inFile) plan.reopenPerPerson.push(...person(x));
    } else if (inFile) {
      plan.recorded.push(x);
      plan.notes.push(`conflict on ${label}/${x.itemId}: ${by} said ${x.action} in the app, the record has their answer; kept the record's`);
    } else if (!by) {
      plan.reopenPerPerson.push(...person(x));
      plan.notes.push(`${label}: ${whose(x)} to ${x.itemId} dropped: its person has no name to sign it with`);
    } else if (!actions.has(x.action)) {
      plan.reopenPerPerson.push(...person(x));
      plan.notes.push(`${label}: ${whose(x)} to ${x.itemId} asked again: the tray no longer has ${x.action}`);
    } else plan.live.push(x);
  }
  // Several people on one item: in the order they answered.
  plan.live.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  return plan;
}

// The chat's tools.

export const TRAY_VIEW = 'tray_view';
export const TRAY_WRITE = 'tray_write';

export interface TrayDeps {
  /** What the sync writes, to project a tray at once after a write. */
  store: TrayStore & Pick<RecordSyncStore, 'instructedAgents'>;
  /** How a member signs, for the commit («Comercial (por Ana)»). */
  memberName(orgId: string, userId: string): Promise<string | null>;
}

/** The largest tray a chat agent may change whole: one it can read back whole with tray_view. */
const CHAT_TRAY_BYTES = TOOL_OUTPUT_LIMIT - 200;

const SPECS: ToolSpec[] = [
  {
    name: TRAY_VIEW,
    description: 'Sin `nombre`, lista tus bandejas: cuántos elementos esperan y cuántos tienen respuesta. Con `nombre`, lee esa bandeja tal y como está en el registro: el fichero YAML entero.',
    input_schema: { type: 'object', properties: { nombre: { type: 'string', description: 'El nombre de la bandeja, sin .yaml (radar).' } } },
  },
  {
    name: TRAY_WRITE,
    description:
      'Guarda una bandeja entera: el fichero YAML completo, que sustituye al que haya, o la crea. Léela antes con tray_view si ya existe, y no toques las `respuesta` ni las `respuestas`: ' +
      'quita los elementos ya respondidos cuando hayas hecho lo que piden (en una bandeja `cada_uno`, cuando tu regla lo diga). Si un elemento está mal escrito no se guarda nada y te digo cuál y por qué.',
    input_schema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'El nombre de la bandeja: minúsculas, números y guiones (radar).' },
        yaml: { type: 'string', description: 'El fichero entero, en YAML.' },
      },
      required: ['nombre', 'yaml'],
    },
  },
];

const STEPS: Record<string, string> = { [TRAY_VIEW]: 'Mirando sus bandejas', [TRAY_WRITE]: 'Guardando una bandeja' };

/** A failure the model hears, in words it can act on. */
class TrayRefusal extends Error {}

/** `en «pantalla», la de Ana y la de Álvaro`: whose entries in an item's respuestas; nothing for nobody. */
const peopleLine = (id: string, by: TrayFileAnswer[]) => (by.length ? [`en «${id}», ${by.map((a) => `la de ${a.por}`).join(' y ')}`] : []);

/** The same entry of respuestas, field by field: an agent rewriting the file must not change, nor lose, what a person said. */
const sameAnswer = (a: TrayFileAnswer, b: TrayFileAnswer) => a.por === b.por && a.accion === b.accion && a.fecha === b.fecha && (a.nota ?? null) === (b.nota ?? null);

/** What a chat agent with trays reads in its system prompt. */
export function trayLines(): string[] {
  return [
    `Tienes bandejas: listas de cosas que dejas para que una persona las responda en fila, con dos o tres botones iguales para todas («Al embudo» o «Descartar»). Ghostaff las enseña en Decisiones. Míralas con ${TRAY_VIEW} y guárdalas con ${TRAY_WRITE}.`,
    ...trayFormat(),
  ];
}

/** The tray tools of one agent of one organisation, whose record is `repo`. `userId` is who it works for in this turn. */
export function trayTools(
  deps: TrayDeps,
  repo: RecordRepo,
  ctx: { orgId: string; agentId: string; agentName: string; slug: string; userId: string | null },
  /** How much the agent decides alone in one of its trays, as an owner chose (autonomy.ts). */
  levelFor: (name: string) => Promise<AutonomyLevel | null>,
): AgentTools {
  const dir = agentTraysDir(ctx.slug);

  const view = async (name: string | null): Promise<string> => {
    const head = await repo.head();
    if (name !== null) {
      const file = await repo.file(trayPath(ctx.slug, name), head.sha);
      return file === null
        ? `No tienes ninguna bandeja «${name}» (\`${trayPath(ctx.slug, name)}\`).`
        : `\`${trayPath(ctx.slug, name)}\`:\n\n${file}${viewNote(() => readTray(file), 'el elemento')}`;
    }
    const names = (await repo.files(dir, head.sha)).flatMap((f) => {
      const n = trayNameOf(f.name);
      return n ? [{ name: n, content: f.content }] : [];
    });
    if (!names.length) return `Aún no tienes bandejas (\`${dir}/\`).`;
    return names
      .map((f) => {
        try {
          const t = readTray(f.content);
          return `- ${f.name}: «${t.title}», ${t.items.length} esperan, ${t.perPerson ? `${t.items.filter((i) => i.answers.length > 0).length} con respuestas de alguien` : `${t.answered.length} con respuesta`}${t.skipped.length ? `, ${t.skipped.length} mal escritos` : ''}`;
        } catch (e) {
          return `- ${f.name}: no se puede leer (${why(e)})`;
        }
      })
      .join('\n');
  };

  const write = async (name: string, yaml: string): Promise<string> => {
    if (!TRAY_NAME.test(name)) throw new TrayRefusal('El nombre va en minúsculas, números y guiones, sin .yaml (radar).');
    const content = yaml.endsWith('\n') ? yaml : `${yaml}\n`;
    let next: ReturnType<typeof readTray>;
    try {
      next = readTray(content);
    } catch (e) {
      throw new TrayRefusal(`No la guardo: ${why(e)}.`);
    }
    if (Buffer.byteLength(content, 'utf8') > CHAT_TRAY_BYTES) throw new TrayRefusal('Esta bandeja es demasiado grande para guardarla entera desde aquí; hazla en tus ejecuciones.');
    if (next.skipped.length) throw new TrayRefusal(`No la guardo, ${next.skipped.map((s) => skippedLine(s, 'el elemento')).join('; ')}. Corrígelo y vuelve a guardarla entera.`);
    const path = trayPath(ctx.slug, name);
    const who = ctx.userId ? await deps.memberName(ctx.orgId, ctx.userId).catch(() => null) : null;
    const by = who ? `${ctx.agentName} (por ${who})` : ctx.agentName;
    for (let attempt = 0; attempt < 2; attempt++) {
      const head = await repo.head();
      const current = await repo.file(path, head.sha);
      // The answers already in the file: an answer is Ghostaff's to write, and one given is never dropped.
      let answered: string[] = [];
      let people = new Map<string, TrayFileAnswer[]>();
      let wasPerPerson = false;
      if (current === null) {
        const others = (await repo.files(dir, head.sha)).filter((f) => trayNameOf(f.name)).length;
        if (others >= TRAY_LIMITS.trays) throw new TrayRefusal(`No la guardo: ya tienes ${TRAY_LIMITS.trays} bandejas.`);
      } else {
        if (Buffer.byteLength(current, 'utf8') > CHAT_TRAY_BYTES) throw new TrayRefusal('Esta bandeja es demasiado grande para cambiarla entera desde aquí; cámbiala en tus ejecuciones.');
        try {
          const was = readTray(current);
          answered = was.answered;
          people = new Map(was.items.map((i) => [i.id, i.answers]));
          wasPerPerson = was.perPerson;
        } catch {
          // A file that can't be read holds no answer worth keeping: it is replaced whole.
        }
      }
      const lost = answered.filter((id) => next.items.some((i) => i.id === id));
      if (lost.length) throw new TrayRefusal(`No la guardo: ${lost.map((id) => `«${id}»`).join(', ')} ya tiene respuesta. Léela otra vez con ${TRAY_VIEW}: haz lo que piden y quita esos elementos.`);
      const added = next.answered.filter((id) => !answered.includes(id));
      if (added.length) throw new TrayRefusal(`No la guardo: la respuesta la escribe Ghostaff cuando alguien responde, nunca tú (${added.map((id) => `«${id}»`).join(', ')}).`);
      // In a cada_uno tray, per person: an item kept keeps everyone's entry as it was, and no entry appears. Taking the item out is the agent's.
      const now = new Map(next.items.map((i) => [i.id, i.answers]));
      const gone = [...people].flatMap(([id, was]) => (now.has(id) ? peopleLine(id, was.filter((a) => !now.get(id)!.some((b) => sameAnswer(a, b)))) : []));
      if (gone.length && wasPerPerson && !next.perPerson && /^\s*respuestas:/m.test(content)) {
        throw new TrayRefusal(`No la guardo: la bandeja deja de ser \`cada_uno\` pero estos elementos aún llevan \`respuestas\` (${gone.join('; ')}). Quita esos elementos o deja \`cada_uno: true\`.`);
      }
      if (gone.length) throw new TrayRefusal(`No la guardo: faltan respuestas que ya estaban, o las has cambiado (${gone.join('; ')}). Léela otra vez con ${TRAY_VIEW}: deja las respuestas tal cual, o quita el elemento entero cuando hayas hecho lo que piden.`);
      const forged = [...now].flatMap(([id, is]) => peopleLine(id, is.filter((a) => !(people.get(id) ?? []).some((b) => b.por === a.por))));
      if (forged.length) throw new TrayRefusal(`No la guardo: las respuestas las escribe Ghostaff cuando alguien responde, nunca tú (${forged.join('; ')}).`);
      if (await repo.commit(head, [{ path, content }], `bandejas: ${path} (${by})`)) {
        const synced = await projectTrays(deps.store, repo, ctx.orgId, (await repo.head()).sha);
        if (synced.notes.some((n) => n.startsWith('trays not read'))) log.warn('engine.trays.project.failed', { notes: synced.notes });
        const n = next.items.length;
        const go = n ? dontWait(await levelFor(name)) : null;
        return `Guardada: «${next.title}», ${n} elemento${n === 1 ? '' : 's'} ${go ? 'a la vista' : 'esperando respuesta'}. Ya se ve en Decisiones.${go ? ` ${go}` : ''}`;
      }
    }
    throw new TrayRefusal('El registro ha cambiado mientras guardaba; inténtalo otra vez.');
  };

  const run = async (name: string, input: Record<string, unknown>): Promise<string> => {
    const nombre = typeof input.nombre === 'string' && input.nombre.trim() ? input.nombre.trim().replace(/\.yaml$/, '') : null;
    if (name === TRAY_VIEW) return view(nombre);
    if (!nombre) throw new TrayRefusal('Falta `nombre`, el de la bandeja (radar).');
    if (typeof input.yaml !== 'string' || !input.yaml.trim()) throw new TrayRefusal('Falta `yaml`, el fichero entero como texto.');
    return write(nombre, input.yaml);
  };

  return {
    specs: SPECS,
    accounts: [],
    stepFor: (name) => step(STEPS[name] ?? WORKING.text, 'files'),
    // Only Ghostaff changes: no approval card (as its photo).
    writes: (name) => !(name in STEPS),
    actionFor: (name) => STEPS[name] ?? name,
    async run(name, input) {
      if (!(name in STEPS)) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      try {
        return { content: await run(name, input as Record<string, unknown>), isError: false };
      } catch (e) {
        if (e instanceof TrayRefusal) return { content: e.message, isError: true };
        log.error('engine.trays.tool.failed', { tool: name, error: e });
        return { content: 'No he podido guardar la bandeja ahora. Dilo tal cual y no digas que está guardada.', isError: true };
      }
    },
  };
}
