import { Document, isMap as isYamlMap, parse, parseDocument } from 'yaml';
import {
  isPlanDay,
  isPlanMonth,
  isPlanSourceStage,
  PLAN_LIMITS,
  PLAN_ORIGIN_KINDS,
  PLAN_SOURCE_STAGES,
  type PlanOrigin,
  type PlanOriginKind,
  type PlanState,
  type PlanTaskSource,
} from '../plan';
import { bytes, isMap, itemId, ITEM_ID, message, optText, text, type YamlMap } from './fields';
import { kebab } from './porDecidir';

// The organisation's plan as files of its record (docs/decisions/roadmap.md, «The record: plan/»):
// one file per milestone, `plan/hitos/<id>.yaml`, and one per task, `plan/tareas/<id>.yaml`, with
// Spanish keys, read into the app's words. Ghostaff writes them for people and agents alike (no agent
// pushes into `plan/`), and a rewrite keeps what it doesn't know: comments, order and unknown keys
// (`parseDocument`). Pure, no I/O, so the sync, the engine's writes and the tests share it.

export const PLAN_DIR = 'plan';
export const MILESTONES_DIR = `${PLAN_DIR}/hitos`;
export const TASKS_DIR = `${PLAN_DIR}/tareas`;

export type PlanFileKind = 'milestone' | 'task';

/** A milestone's or a task's id: its file's name, so it can never leave `plan/`. */
export const PLAN_ID = ITEM_ID;

/** A milestone's or a task's file. Throws on anything but an id, so no path built here leaves `plan/`. */
export function planFilePath(kind: PlanFileKind, id: string): string {
  if (!PLAN_ID.test(id)) throw new Error(`not a plan id: ${JSON.stringify(id).slice(0, 100)}`);
  return `${kind === 'milestone' ? MILESTONES_DIR : TASKS_DIR}/${id}.yaml`;
}

/**
 * What a path under `plan/` (`hitos/android.yaml`) is: a milestone or a task, by its id; `id` null when
 * the file's name is no id (it is skipped and named). Null for anything else (a README, a subfolder).
 */
export function planFileOf(path: string): { kind: PlanFileKind; id: string | null } | null {
  const m = /^(hitos|tareas)\/([^/]+)\.yaml$/.exec(path);
  if (!m) return null;
  return { kind: m[1] === 'hitos' ? 'milestone' : 'task', id: ITEM_ID.test(m[2]!) ? m[2]! : null };
}

/** A free id from a title: kebab case, `-2`, `-3`… when taken. */
export function planIdFor(title: string, taken: ReadonlySet<string>, fallback: string): string {
  const base = kebab(title, 72) || fallback;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const id = `${base}-${n}`;
    if (!taken.has(id)) return id;
  }
}

/** A task's state as the file writes it (`estado`). */
export const ESTADOS: Record<PlanState, string> = { todo: 'por-hacer', doing: 'en-marcha', done: 'hecha' };
/** The state in words, for a commit's message: `mueve «…» a en marcha`. */
export const ESTADO_WORDS: Record<PlanState, string> = { todo: 'por hacer', doing: 'en marcha', done: 'hecha' };
const STATE_OF = new Map(Object.entries(ESTADOS).map(([state, estado]) => [estado, state as PlanState]));

const TIPOS: Record<PlanOriginKind, string> = { audio: 'audio', message: 'mensaje', trello: 'trello', app: 'app' };
const KIND_OF = new Map(PLAN_ORIGIN_KINDS.map((k) => [TIPOS[k], k]));

/** An agent's folder, as `agents.slug` checks it. */
const AGENT_SLUG = /^[a-z][a-z0-9_-]{0,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CARD = /^[A-Za-z0-9]{1,40}$/;
/** `owner/name` in lower case, as `plan_sources.repo` checks it: a task names its source as the source is written. */
const REPO = /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/;

/** Who a task is for, as the file names them: an agent by its folder, a person by their name. */
export type PlanFileOwner = { kind: 'agent'; slug: string } | { kind: 'person'; name: string };

export interface ReadPlanTask {
  title: string;
  state: PlanState;
  owner: PlanFileOwner | null;
  milestone: string | null;
  due: string | null;
  notes: string | null;
  proposal: boolean;
  proposedBy: string | null;
  doubt: string | null;
  origin: PlanOrigin | null;
  source: PlanTaskSource | null;
  created: string | null;
  done: string | null;
}

export interface ReadPlanMilestone {
  title: string;
  month: string;
  due: string | null;
  explanation: string | null;
  closed: boolean;
  note: string | null;
  proposal: boolean;
  proposedBy: string | null;
  doubt: string | null;
  origin: PlanOrigin | null;
}

/** A change to a task's file: what is given is written, null (or `proposal: false`) takes the key away, what is left out stays. */
export type PlanTaskFileChange = { [K in keyof ReadPlanTask]?: ReadPlanTask[K] };
export type PlanMilestoneFileChange = { [K in keyof ReadPlanMilestone]?: ReadPlanMilestone[K] };

/** A day the YAML may have read as text; anything else is refused, saying which key. */
function day(v: unknown, field: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : v;
  if (!isPlanDay(s)) throw new Error(`${field} debe ser un día, como 2026-12-20`);
  return s;
}

function flag(v: unknown, field: string): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v !== 'boolean') throw new Error(`${field} debe ser true o false`);
  return v;
}

function owner(v: unknown): PlanFileOwner | null {
  if (v === undefined || v === null) return null;
  if (!isMap(v)) throw new Error('quien debe ser { agente: <carpeta> } o { persona: <nombre> }');
  const keys = Object.keys(v).filter((k) => v[k] !== null && v[k] !== undefined);
  if (keys.length !== 1 || (keys[0] !== 'agente' && keys[0] !== 'persona')) throw new Error('quien debe ser { agente: <carpeta> } o { persona: <nombre> }');
  if (keys[0] === 'agente') {
    const slug = typeof v.agente === 'string' ? v.agente.trim() : '';
    if (!AGENT_SLUG.test(slug)) throw new Error('quien.agente debe ser la carpeta de un agente (como «desarrollo»)');
    return { kind: 'agent', slug };
  }
  return { kind: 'person', name: text(v.persona, 'quien.persona', PLAN_LIMITS.name) };
}

function origin(v: unknown): PlanOrigin | null {
  if (v === undefined || v === null) return null;
  if (!isMap(v)) throw new Error('origen debe ser un mapa con tipo');
  const kind = typeof v.tipo === 'string' ? KIND_OF.get(v.tipo.trim()) : undefined;
  if (!kind) throw new Error(`origen.tipo debe ser ${Object.values(TIPOS).join(', ')}`);
  const messageId = optText(v.mensaje, 'origen.mensaje', 36);
  if (messageId !== null && !UUID.test(messageId)) throw new Error('origen.mensaje debe ser el id de un mensaje');
  const card = optText(v.tarjeta, 'origen.tarjeta', 40);
  if (card !== null && !CARD.test(card)) throw new Error('origen.tarjeta debe ser el id de una tarjeta de Trello');
  return { kind, messageId, by: optText(v.por, 'origen.por', PLAN_LIMITS.name), date: day(v.fecha, 'origen.fecha'), card };
}

function source(v: unknown): PlanTaskSource | null {
  if (v === undefined || v === null) return null;
  if (!isMap(v)) throw new Error('fuente debe ser { repo: <dueño/nombre>, plan: <fichero>, etapa: <carpeta> }');
  const { repo, plan, etapa } = v;
  if (typeof repo !== 'string' || !REPO.test(repo)) throw new Error('fuente.repo debe ser un repositorio en minúsculas, como ghostaff-ai/app');
  if (typeof plan !== 'string' || !PLAN_ID.test(plan)) throw new Error('fuente.plan debe ser el nombre del fichero del plan, sin .md (minúsculas, números y guiones)');
  if (!isPlanSourceStage(etapa)) throw new Error(`fuente.etapa debe ser ${PLAN_SOURCE_STAGES.join(', ')}`);
  return { repo, plan, stage: etapa };
}

function readMap(raw: string): YamlMap {
  if (bytes(raw) > PLAN_LIMITS.fileBytes) throw new Error(`el fichero pasa de ${PLAN_LIMITS.fileBytes / 1000} KB`);
  let doc: unknown;
  try {
    doc = parse(raw);
  } catch (e) {
    throw new Error(`no es YAML válido: ${message(e).split('\n')[0]}`);
  }
  if (!isMap(doc)) throw new Error('el fichero debe ser un mapa con titulo');
  return doc;
}

const proposalOf = (d: YamlMap) => ({
  proposal: flag(d.propuesta, 'propuesta'),
  proposedBy: optText(d.propone, 'propone', PLAN_LIMITS.name),
  doubt: optText(d.duda, 'duda', PLAN_LIMITS.doubt),
  origin: origin(d.origen),
});

/** Reads a task's file. Throws, saying why, when it can't be shown: the sync skips it and names it. */
export function readPlanTask(raw: string): ReadPlanTask {
  const d = readMap(raw);
  const estado = typeof d.estado === 'string' ? d.estado.trim() : '';
  const state = STATE_OF.get(estado);
  if (!state) throw new Error(`estado debe ser ${Object.values(ESTADOS).join(', ')}`);
  return {
    title: text(d.titulo, 'titulo', PLAN_LIMITS.taskTitle),
    state,
    owner: owner(d.quien),
    milestone: d.hito === undefined || d.hito === null || d.hito === '' ? null : itemId(d.hito, 'hito'),
    due: day(d.fecha, 'fecha'),
    notes: optText(d.notas, 'notas', PLAN_LIMITS.notes),
    ...proposalOf(d),
    source: source(d.fuente),
    created: day(d.creada, 'creada'),
    done: day(d.hecha, 'hecha'),
  };
}

/** Reads a milestone's file. Throws, saying why, when it can't be shown. */
export function readPlanMilestone(raw: string): ReadPlanMilestone {
  const d = readMap(raw);
  const month = d.mes instanceof Date ? d.mes.toISOString().slice(0, 7) : typeof d.mes === 'string' ? d.mes.trim() : '';
  if (!isPlanMonth(month)) throw new Error('mes debe ser un mes, como 2026-12');
  return {
    title: text(d.titulo, 'titulo', PLAN_LIMITS.milestoneTitle),
    month,
    due: day(d.para, 'para'),
    explanation: optText(d.explica, 'explica', PLAN_LIMITS.explanation),
    closed: flag(d.cerrado, 'cerrado'),
    note: optText(d.nota, 'nota', PLAN_LIMITS.note),
    ...proposalOf(d),
  };
}

type Field<T> = { key: string; yaml: (v: NonNullable<T>) => unknown; flow?: boolean };

const ownerYaml = (o: PlanFileOwner) => (o.kind === 'agent' ? { agente: o.slug } : { persona: o.name });
const originYaml = (o: PlanOrigin) => {
  const out: Record<string, string> = { tipo: TIPOS[o.kind] };
  if (o.messageId) out.mensaje = o.messageId;
  if (o.by) out.por = o.by;
  if (o.date) out.fecha = o.date;
  if (o.card) out.tarjeta = o.card;
  return out;
};
const sourceYaml = (s: PlanTaskSource) => ({ repo: s.repo, plan: s.plan, etapa: s.stage });
const same = <T>(v: T) => v;
/** `false` takes the key away: a file says only what is true of it. */
const onlyTrue = (v: boolean) => (v ? true : null);

// In the order a new file is written.
const TASK_FIELDS: { [K in keyof ReadPlanTask]-?: Field<ReadPlanTask[K]> } = {
  title: { key: 'titulo', yaml: same },
  state: { key: 'estado', yaml: (s) => ESTADOS[s] },
  owner: { key: 'quien', yaml: ownerYaml, flow: true },
  milestone: { key: 'hito', yaml: same },
  due: { key: 'fecha', yaml: same },
  notes: { key: 'notas', yaml: same },
  proposal: { key: 'propuesta', yaml: onlyTrue },
  proposedBy: { key: 'propone', yaml: same },
  doubt: { key: 'duda', yaml: same },
  origin: { key: 'origen', yaml: originYaml, flow: true },
  source: { key: 'fuente', yaml: sourceYaml, flow: true },
  created: { key: 'creada', yaml: same },
  done: { key: 'hecha', yaml: same },
};

const MILESTONE_FIELDS: { [K in keyof ReadPlanMilestone]-?: Field<ReadPlanMilestone[K]> } = {
  title: { key: 'titulo', yaml: same },
  month: { key: 'mes', yaml: same },
  due: { key: 'para', yaml: same },
  explanation: { key: 'explica', yaml: same },
  closed: { key: 'cerrado', yaml: onlyTrue },
  note: { key: 'nota', yaml: same },
  proposal: { key: 'propuesta', yaml: onlyTrue },
  proposedBy: { key: 'propone', yaml: same },
  doubt: { key: 'duda', yaml: same },
  origin: { key: 'origen', yaml: originYaml, flow: true },
};

function write<T extends object>(raw: string | null, fields: { [K in keyof T]-?: Field<T[K]> }, change: Partial<T>, read: (raw: string) => unknown): string {
  const doc = raw === null ? new Document({}) : parseDocument(raw);
  if (doc.errors.length) throw new Error(`no es YAML válido: ${doc.errors[0]!.message.split('\n')[0]}`);
  if (!isYamlMap(doc.contents)) throw new Error('el fichero debe ser un mapa con titulo');
  for (const name of Object.keys(fields) as Array<keyof T>) {
    if (!(name in change) || change[name] === undefined) continue;
    const f = fields[name];
    const v = change[name];
    const value = v === null ? null : f.yaml(v as NonNullable<T[keyof T]>);
    if (value === null || value === undefined || value === '') doc.delete(f.key);
    else doc.set(f.key, typeof value === 'object' ? doc.createNode(value, { flow: f.flow ?? false }) : value);
  }
  const out = doc.toString({ lineWidth: 0 });
  read(out);
  return out;
}

/**
 * A task's file with this change: a new one when `raw` is null, else the same file with only these keys
 * changed, its comments, order and unknown keys kept. Throws, saying why, when the result can't be read.
 */
export const writePlanTask = (raw: string | null, change: PlanTaskFileChange): string => write(raw, TASK_FIELDS, change, readPlanTask);

/** A milestone's file with this change, as writePlanTask. */
export const writePlanMilestone = (raw: string | null, change: PlanMilestoneFileChange): string => write(raw, MILESTONE_FIELDS, change, readPlanMilestone);
