// What every agent reads of the organisation's plan, and the two tools it changes it with (roadmap.md, PR 3).
//
// Each agent's turn, in chat and in a run, carries the plan next to its memory (planBlock): the open plan, milestones
// with their open tasks and what waits in «Revisar» (openPlanLines, which Dirección's reader of General sees too, so
// neither proposes what is there), and its own open tasks with their ids. With `proponer_plan` it proposes milestones
// and tasks, which a person accepts in «Revisar»: no tool creates an accepted task, and the engine drops a proposal
// near-identical to what the plan has (plan.ts proposePlan, planDuplicates.ts). With `actualizar_tarea` it moves a task of
// its own and writes in its notes. The main agent also writes its line on a milestone (`nota_hito`). The writes are
// plan.ts's, signed with the agent's name; what they refuse reaches the agent as the tool's error, in Spanish.

import { milestoneProgress, PLAN_LIMITS, type Plan, type PlanMilestone, type PlanState, type PlanTask, stripMilestones } from '@ghostaff/shared';
import { ESTADOS, PLAN_ID, planFilePath } from '@ghostaff/shared/record';
import { madridToday } from './generalDigest';
import { log, nameOnly } from './log';
import { type AgentAuthor, type AgentPlanDeps, fold, type PlanDuplicate, PlanRefusal, type Proposed, proposePlan, type ProposedMilestone, type ProposedOrigin, type ProposedTask, setMilestoneNote, updateOwnTask } from './plan';
import type { RecordRepo } from './recordSync';
import { type AgentTools, step, type ToolOutcome, type ToolSpec } from './tools';

export const PLAN_PROPOSE_TOOL = 'proponer_plan';
export const PLAN_UPDATE_TOOL = 'actualizar_tarea';

export type { AgentPlanDeps } from './plan';

/** How much of the open plan a prompt shows at most: milestones, tasks in all, and tasks under one milestone. */
export interface OpenPlanCaps {
  milestones: number;
  tasks: number;
  perMilestone: number;
}

/** What a turn is told at most: the open plan, and the agent's own open tasks. */
export const BLOCK_PLAN: OpenPlanCaps = { milestones: 8, tasks: 40, perMilestone: 8 };
export const BLOCK_TASKS = 10;
/** A task's notes in the block, cut. */
export const BLOCK_NOTES = 200;

const STATE_OF = new Map(Object.entries(ESTADOS).map(([state, estado]) => [estado, state as PlanState]));
const ESTADO_LIST = Object.values(ESTADOS).join(', ');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------------------------------
// What a turn reads

const monthName = (month: string) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${month}-15T12:00:00Z`)).replace(' de ', ' ');
const dayName = (day: string) => new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${day}T12:00:00Z`)).replace('.', '');
const cut = (s: string, max: number) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

function milestoneLine(m: PlanMilestone, tasks: readonly PlanTask[]): string {
  const { done, total } = milestoneProgress(tasks, m.id);
  return (
    `- «${m.title}» [${m.id}], ${monthName(m.month)}${m.due ? `, para el ${dayName(m.due)}` : ''}: ${total ? `${done} de ${total} hechas` : 'sin tareas aún'}.` +
    (m.note ? ` Nota de Dirección: «${m.note}».` : '')
  );
}

const STATE_WORDS: Record<PlanState, string> = { todo: 'por hacer', doing: 'en marcha', done: 'hecha' };

function taskLine(t: PlanTask, milestones: ReadonlyMap<string, PlanMilestone>): string {
  const m = t.milestone ? milestones.get(t.milestone) : undefined;
  return (
    `- [${t.id}] «${t.title}»: ${STATE_WORDS[t.state]}${t.due ? `, para el ${dayName(t.due)}` : ''}${m ? `, del hito «${m.title}»` : ''}.` +
    (t.notes ? ` Notas: ${cut(t.notes, BLOCK_NOTES)}` : '')
  );
}

/** A title as the open plan lists it. */
const OPEN_TITLE = 120;
const WAITING = 'espera en «Revisar»';

/** A milestone proposed and not accepted yet. */
const proposedMilestoneLine = (m: PlanMilestone) => `- «${cut(m.title, OPEN_TITLE)}» [${m.id}], ${monthName(m.month)}${m.due ? `, para el ${dayName(m.due)}` : ''}: propuesto, ${WAITING}.`;

/** One open task as the open plan lists it: its state, or that it waits in «Revisar», who has it and its day. */
function openTaskLine(t: PlanTask, milestone: PlanMilestone | undefined): string {
  const owner = t.owner ? (t.owner.kind === 'agent' ? t.owner.slug : t.owner.name) : null;
  return (
    `«${cut(t.title, OPEN_TITLE)}»: ${t.proposal ? `propuesta, ${WAITING}` : STATE_WORDS[t.state]}` +
    (owner ? `, de ${owner}` : '') +
    (milestone ? `, del hito «${cut(milestone.title, OPEN_TITLE)}»` : '') +
    (t.due ? `, para el ${dayName(t.due)}` : '') +
    '.'
  );
}

/** In progress first, then to do, then what waits in «Revisar»; each by date (none last), then title. */
const openOrder = (t: PlanTask) => (t.proposal ? 2 : t.state === 'doing' ? 0 : 1);
const byOpenOrder = (a: PlanTask, b: PlanTask) => openOrder(a) - openOrder(b) || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title, 'es');

/**
 * The open plan, as whoever proposes to it reads it (plan-tab-v2.md, B.1): the open milestones, accepted then
 * proposed, each with its open tasks, then the other open tasks; what waits in «Revisar» said so. Within the caps,
 * saying how many more. Empty when nothing is open. Pure.
 */
export function openPlanLines(plan: Plan, caps: OpenPlanCaps): string[] {
  const open = plan.tasks.filter((t) => t.state !== 'done').sort(byOpenOrder);
  const byWhen = (a: PlanMilestone, b: PlanMilestone) => a.month.localeCompare(b.month) || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title, 'es');
  const milestones = [...stripMilestones(plan.milestones), ...plan.milestones.filter((m) => m.proposal && !m.closed).sort(byWhen)];
  if (!milestones.length && !open.length) return [];
  const shown = milestones.slice(0, caps.milestones);
  const shownIds = new Set(shown.map((m) => m.id));
  const byId = new Map(plan.milestones.map((m) => [m.id, m]));
  let budget = caps.tasks;
  const listed = (tasks: PlanTask[], max: number, indent: string, line: (t: PlanTask) => string) => {
    const n = Math.min(tasks.length, max, budget);
    budget -= n;
    return [...tasks.slice(0, n).map((t) => `${indent}- ${line(t)}`), ...(tasks.length > n ? [`${indent}- …y ${tasks.length - n} más.`] : [])];
  };
  const lines: string[] = [];
  if (milestones.length) {
    lines.push('Hitos abiertos, con sus tareas abiertas:');
    for (const m of shown) {
      lines.push(m.proposal ? proposedMilestoneLine(m) : milestoneLine(m, plan.tasks));
      lines.push(...listed(open.filter((t) => t.milestone === m.id), caps.perMilestone, '  ', (t) => openTaskLine(t, undefined)));
    }
    if (milestones.length > shown.length) lines.push(`- …y ${milestones.length - shown.length} hitos más.`);
  }
  const others = open.filter((t) => !t.milestone || !shownIds.has(t.milestone));
  if (others.length) {
    lines.push('Otras tareas abiertas:');
    lines.push(...listed(others, others.length, '', (t) => openTaskLine(t, t.milestone ? byId.get(t.milestone) : undefined)));
  }
  return lines;
}

/** Its open tasks, accepted: what is in progress first, then by date (none last). */
const ownOpen = (plan: Plan, agentId: string) =>
  plan.tasks
    .filter((t) => !t.proposal && t.state !== 'done' && t.owner?.kind === 'agent' && t.owner.agentId === agentId)
    .sort((a, b) => (a.state === b.state ? 0 : a.state === 'doing' ? -1 : 1) || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title, 'es'));

/**
 * The plan as one agent reads it in its turn: the open plan (openPlanLines), and its own open tasks with their ids.
 * Empty when there is neither. Pure.
 */
export function planBlock(plan: Plan, agentId: string): string {
  const openPlan = openPlanLines(plan, BLOCK_PLAN);
  const mine = ownOpen(plan, agentId);
  if (!openPlan.length && !mine.length) return '';
  const byId = new Map(plan.milestones.map((m) => [m.id, m]));
  return [
    'El plan de la organización (su pestaña Plan): lo que importa ahora, lo que viene y lo que espera en «Revisar». Tenlo en cuenta en lo que hagas, y no propongas lo que ya está en él.',
    ...openPlan,
    ...(mine.length ? ['Tus tareas abiertas:', ...mine.slice(0, BLOCK_TASKS).map((t) => taskLine(t, byId)), ...(mine.length > BLOCK_TASKS ? [`- …y ${mine.length - BLOCK_TASKS} tareas más.`] : [])] : []),
  ].join('\n');
}

/** The block for one agent's turn; reading the plan failing costs the turn the block, not the turn, and is logged. */
export async function readPlanBlock(deps: Pick<AgentPlanDeps, 'read'>, orgId: string, agentId: string): Promise<string> {
  try {
    return planBlock(await deps.read(orgId), agentId);
  } catch (e) {
    log.error('engine.plan.context.read.failed', { orgId, error: nameOnly(e) });
    return '';
  }
}

/** What an agent with the tools is told of them. `name` is how it calls a tool: in a run, through the MCP server. */
export function planToolLines(name: (tool: string) => string, main: boolean): string[] {
  return [
    `La organización lleva su plan en Ghostaff (la pestaña Plan): hitos por meses y tareas, cada una de una persona o de un agente. No escribas tú en la carpeta plan/ del registro: cámbialo con estas herramientas.`,
    `Cuando alguien diga que hay que hacer algo, o tu trabajo lo necesite, propónlo con ${name(PLAN_PROPOSE_TOOL)}: queda como propuesta hasta que una persona la acepta. Nunca creas una tarea aceptada. Antes mira el plan de arriba: no repitas lo que ya está o espera en «Revisar», junta en una tarea lo que es un mismo trabajo y pon en un hito lo relacionado. Un «igual deberíamos…» no es una tarea: si se dijo así, ponle \`duda\`.`,
    `Cuando avances o acabes una tarea tuya, díselo al plan con ${name(PLAN_UPDATE_TOOL)} (en-marcha, hecha, y una línea en sus notas con lo que hiciste).`,
    ...(main ? [`Como agente principal, escribe en ${name(PLAN_PROPOSE_TOOL)} con \`nota_hito\` una línea sobre si un hito llega a tiempo, cuando lo sepas.`] : []),
  ];
}

// ---------------------------------------------------------------------------------------------------
// The tools

const ORIGIN_SCHEMA = {
  type: 'object',
  description: 'De dónde sale: una nota de voz (`audio`) o un mensaje escrito (`mensaje`), quién lo dijo y qué día.',
  properties: {
    tipo: { type: 'string', enum: ['audio', 'mensaje'] },
    por: { type: 'string', description: 'Quién lo dijo, con su nombre.' },
    fecha: { type: 'string', description: 'YYYY-MM-DD; hoy si no se da.' },
    mensaje: { type: 'string', description: 'El id del mensaje, solo si lo conoces.' },
  },
  required: ['tipo'],
};

export function proposeToolSpec(main: boolean): ToolSpec {
  return {
    name: PLAN_PROPOSE_TOOL,
    description:
      'Propón hitos y tareas para el plan de la organización (la pestaña Plan). Van como propuestas: una persona las revisa y las acepta con un toque; nunca creas una tarea aceptada. ' +
      'Propón solo lo que alguien ha dicho que hay que hacer, o lo que tu trabajo necesita. Antes, mira el plan que tienes arriba: los hitos con sus tareas, y lo que ya espera en «Revisar». ' +
      'No propongas lo que ya está, ni lo que cubre una tarea que ya hay. ' +
      'Junta en una sola tarea lo que es un mismo trabajo, con un título que diga las dos cosas: no «Contratar asesoría legal» y «Conseguir documento firmado por abogado», sino «Asesoría legal: contratarla y firmar los términos». ' +
      'Pon las tareas relacionadas en un hito: en uno abierto del plan si encaja (su id en `hito`); si no, propón uno cuando tres o más cosas comparten una meta (la asesoría, el documento firmado y «Preparar guía legal para los organizadores» van en un hito «Base legal», con dos tareas). ' +
      'Lo que sea casi igual a una tarea o un hito del plan, o a una propuesta en «Revisar», no se escribe, y la respuesta te dice cuál. ' +
      '`agente` solo cuando es seguro: se nombró al agente que la hará («que lo haga Marketing»), o la harás tú. Nunca porque la tarea parezca de su trabajo. Ante la duda, sin dueño: una persona lo elige al aceptarla. ' +
      'Cada una lleva su `origen`. Si se dijo sin seguridad («igual deberíamos…», «no sé si…»), ponle `duda` con por qué: llega sin marcar. ' +
      `Un hito es una meta con un mes («Android en la tienda», 2026-12); una tarea se hace una vez y puede ir a un hito: su id, o el título de uno que propones en la misma llamada. Hasta ${PLAN_LIMITS.batch} de una vez. Todo en español.` +
      (main ? ' Como agente principal, con `nota_hito` escribes tu línea sobre si un hito llega a tiempo (vacía, la quita); puede ir sola.' : ''),
    input_schema: {
      type: 'object',
      properties: {
        hitos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              titulo: { type: 'string', description: `Hasta ${PLAN_LIMITS.milestoneTitle} caracteres.` },
              mes: { type: 'string', description: 'YYYY-MM: el mes en que se quiere tener.' },
              para: { type: 'string', description: 'YYYY-MM-DD, si se dijo un día.' },
              explica: { type: 'string', description: `Qué es y para qué, hasta ${PLAN_LIMITS.explanation} caracteres.` },
              duda: { type: 'string', description: 'Por qué no es seguro, si se dijo sin seguridad.' },
              origen: ORIGIN_SCHEMA,
            },
            required: ['titulo', 'mes', 'origen'],
          },
        },
        tareas: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              titulo: { type: 'string', description: `Hasta ${PLAN_LIMITS.taskTitle} caracteres: qué hay que hacer.` },
              agente: { type: 'string', description: 'Su carpeta (como «marketing»), solo si es seguro que es de ese agente: se le nombró, o eres tú. Ante la duda, nada.' },
              persona: { type: 'string', description: 'Si se dijo que la hará una persona: su nombre, como lo firma.' },
              hito: { type: 'string', description: 'El id de un hito abierto o en «Revisar», o el título de uno que propones ahora.' },
              fecha: { type: 'string', description: 'YYYY-MM-DD, si se dijo.' },
              notas: { type: 'string', description: 'Lo que hace falta saber para hacerla.' },
              duda: { type: 'string', description: 'Por qué no es seguro, si se dijo sin seguridad.' },
              origen: ORIGIN_SCHEMA,
            },
            required: ['titulo', 'origen'],
          },
        },
        ...(main
          ? {
              nota_hito: {
                type: 'object',
                description: `Tu línea sobre un hito, hasta ${PLAN_LIMITS.note} caracteres: si llega a tiempo y qué falta.`,
                properties: { hito: { type: 'string', description: 'El id del hito.' }, nota: { type: 'string', description: 'La línea; vacía quita la que hay.' } },
                required: ['hito', 'nota'],
              },
            }
          : {}),
      },
    },
  };
}

export function updateToolSpec(): ToolSpec {
  return {
    name: PLAN_UPDATE_TOOL,
    description:
      'Cambia una tarea tuya del plan (las ves arriba con su id entre corchetes): su estado, y sus notas. ' +
      `Ponla en \`en-marcha\` al empezarla y en \`hecha\` al acabarla, y apunta en \`apunta\` una línea con lo que hiciste o lo que falta. ` +
      'Solo las tuyas, y no las que aún son propuesta. ' +
      'Las tareas que vienen del código se cierran solas cuando su código llega a beta: en ellas solo apuntas.',
    input_schema: {
      type: 'object',
      properties: {
        tarea: { type: 'string', description: 'El id de la tarea.' },
        estado: { type: 'string', enum: Object.values(ESTADOS) },
        apunta: { type: 'string', description: 'Una línea que se añade al final de sus notas, con la fecha de hoy.' },
        notas: { type: 'string', description: `Sus notas enteras, que sustituyen a las que tiene (vacío las borra), hasta ${PLAN_LIMITS.notes} caracteres. Para añadir, usa \`apunta\`.` },
      },
      required: ['tarea'],
    },
  };
}

/** A tool's input that can't be written: said to the agent so it can fix it. */
class BadInput extends Error {}

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Text the agent gave, trimmed; undefined when absent or empty. A non-text value is refused. */
function optText(v: unknown, field: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new BadInput(`\`${field}\` tiene que ser texto.`);
  return v.trim() || undefined;
}

function reqText(v: unknown, field: string): string {
  const s = optText(v, field);
  if (!s) throw new BadInput(`Falta \`${field}\`.`);
  return s;
}

function originOf(v: unknown, where: string, today: string): ProposedOrigin {
  if (!isMap(v)) throw new BadInput(`${where}: falta \`origen\`, de dónde sale (tipo audio o mensaje).`);
  const kind = v.tipo === 'audio' ? 'audio' : v.tipo === 'mensaje' ? 'message' : null;
  if (!kind) throw new BadInput(`${where}: \`origen.tipo\` es audio o mensaje.`);
  const messageId = optText(v.mensaje, 'origen.mensaje');
  const date = optText(v.fecha, 'origen.fecha');
  return { kind, messageId: messageId && UUID.test(messageId) ? messageId : null, by: optText(v.por, 'origen.por') ?? null, date: date ?? today };
}

function listOf(v: unknown, field: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new BadInput(`\`${field}\` tiene que ser una lista.`);
  return v;
}

/** What one `proponer_plan` call asks, checked: the proposals, and the main agent's line on a milestone. Pure. */
export function readProposal(input: unknown, today: string, main: boolean): { milestones: ProposedMilestone[]; tasks: ProposedTask[]; note: { milestone: string; note: string | null } | null } {
  if (!isMap(input)) throw new BadInput('La entrada tiene que ser un objeto con `hitos` y `tareas`.');
  const milestones = listOf(input.hitos, 'hitos').map((m, i): ProposedMilestone => {
    if (!isMap(m)) throw new BadInput(`El hito ${i + 1} tiene que ser un objeto.`);
    const title = reqText(m.titulo, `hitos[${i}].titulo`);
    return {
      title,
      month: reqText(m.mes, `hitos[${i}].mes`),
      due: optText(m.para, 'para') ?? null,
      explanation: optText(m.explica, 'explica') ?? null,
      doubt: optText(m.duda, 'duda') ?? null,
      origin: originOf(m.origen, `«${title}»`, today),
    };
  });
  const tasks = listOf(input.tareas, 'tareas').map((t, i): ProposedTask => {
    if (!isMap(t)) throw new BadInput(`La tarea ${i + 1} tiene que ser un objeto.`);
    const title = reqText(t.titulo, `tareas[${i}].titulo`);
    const agent = optText(t.agente, 'agente');
    const person = optText(t.persona, 'persona');
    if (agent && person) throw new BadInput(`«${title}»: es de un agente o de una persona, no de los dos.`);
    return {
      title,
      owner: agent ? { kind: 'agent', slug: agent } : person ? { kind: 'person', name: person } : null,
      milestone: optText(t.hito, 'hito') ?? null,
      due: optText(t.fecha, 'fecha') ?? null,
      notes: optText(t.notas, 'notas') ?? null,
      doubt: optText(t.duda, 'duda') ?? null,
      origin: originOf(t.origen, `«${title}»`, today),
    };
  });
  let note: { milestone: string; note: string | null } | null = null;
  if (input.nota_hito !== undefined && input.nota_hito !== null) {
    if (!main) throw new BadInput('Solo el agente principal escribe la nota de un hito.');
    if (!isMap(input.nota_hito)) throw new BadInput('`nota_hito` es { hito, nota }.');
    const text = optText(input.nota_hito.nota, 'nota_hito.nota') ?? null;
    if (text && text.length > PLAN_LIMITS.note) throw new BadInput(`La nota de un hito tiene hasta ${PLAN_LIMITS.note} caracteres.`);
    note = { milestone: reqText(input.nota_hito.hito, 'nota_hito.hito'), note: text };
  }
  if (!milestones.length && !tasks.length && !note) throw new BadInput('No hay nada que proponer: da `hitos`, `tareas`' + (main ? ' o `nota_hito`.' : '.'));
  return { milestones, tasks, note };
}

/** What one `actualizar_tarea` call asks, checked. Pure. */
export function readTaskUpdate(input: unknown): { id: string; change: { state?: PlanState; notes?: string | null; addNote?: string } } {
  if (!isMap(input)) throw new BadInput('La entrada tiene que ser un objeto con `tarea`.');
  const id = reqText(input.tarea, 'tarea');
  const change: { state?: PlanState; notes?: string | null; addNote?: string } = {};
  const estado = optText(input.estado, 'estado');
  if (estado) {
    const state = STATE_OF.get(estado);
    if (!state) throw new BadInput(`\`estado\` es ${ESTADO_LIST}.`);
    change.state = state;
  }
  if (input.notas !== undefined && input.notas !== null) {
    if (typeof input.notas !== 'string') throw new BadInput('`notas` tiene que ser texto.');
    const notes = input.notas.trim();
    if (notes.length > PLAN_LIMITS.notes) throw new BadInput(`Las notas tienen hasta ${PLAN_LIMITS.notes} caracteres.`);
    change.notes = notes || null;
  }
  const add = optText(input.apunta, 'apunta');
  if (add) change.addNote = add;
  if (change.state === undefined && change.notes === undefined && change.addNote === undefined) throw new BadInput('Di qué cambias: `estado`, `apunta` o `notas`.');
  return { id, change };
}

const refused = (content: string): ToolOutcome => ({ content, isError: true });

/** A proposal not written for repeating what is there, as the agent is told it. */
function repeatWords(d: PlanDuplicate): string {
  const what = `«${d.title}» (${d.kind === 'milestone' ? 'hito' : 'tarea'}) repite`;
  if (!d.of.id) return `${what} «${d.of.title}», de esta misma llamada`;
  return `${what} «${d.of.title}» [${d.of.id}], que ${d.of.proposal ? 'ya espera en «Revisar»' : 'ya está en el plan'}${d.kind === 'milestone' ? ': las tareas que lo nombran van a ese' : ''}`;
}

/** What a write refused, or the input it couldn't take, as the tool's error; anything else is thrown, as it failed. */
async function answering(work: () => Promise<string>): Promise<ToolOutcome> {
  try {
    return { content: await work(), isError: false };
  } catch (e) {
    if (e instanceof BadInput || e instanceof PlanRefusal) return refused(e.message);
    throw e;
  }
}

/**
 * The milestone a note names: the record's milestone with that id, or else one proposed in the same call by its
 * title. Neither is refused before anything is written.
 */
async function noteTarget(repo: RecordRepo, named: string, proposing: readonly ProposedMilestone[]): Promise<{ id: string } | { proposed: number }> {
  if (PLAN_ID.test(named) && (await repo.file(planFilePath('milestone', named), (await repo.head()).sha)) !== null) return { id: named };
  const i = proposing.findIndex((m) => fold(m.title) === fold(named));
  if (i >= 0) return { proposed: i };
  throw new BadInput(`No hay ningún hito «${named}»: da el id de uno del plan, o el título de uno que propones ahora.`);
}

/**
 * The plan's tools for one agent of one organisation, whose record is `repo`. `main`: the organisation's main agent,
 * which also writes its line on a milestone. They change nothing outside Ghostaff, so no approval card: a proposal is
 * already one, and a task the agent changes is its own.
 */
export function planTools(deps: AgentPlanDeps, repo: RecordRepo, author: AgentAuthor, main: boolean): AgentTools {
  const today = () => madridToday(deps.now?.() ?? new Date());
  return {
    specs: [proposeToolSpec(main), updateToolSpec()],
    accounts: [],
    accountProviders: [],
    stepFor: (name) => step(name === PLAN_UPDATE_TOOL ? 'Actualizando el plan' : 'Proponiendo al plan', 'tasks'),
    writes: () => false,
    actionFor: (name) => name,
    async run(name, input) {
      if (name === PLAN_PROPOSE_TOOL) {
        return answering(async () => {
          const p = readProposal(input, today(), main);
          // Where the note goes, settled before anything is written: an id the record has wins over a title proposed now.
          const noteTo = p.note ? await noteTarget(repo, p.note.milestone, p.milestones) : null;
          const said: string[] = [];
          let proposed: Proposed = { milestones: [], tasks: [], milestoneOf: [], duplicates: [] };
          if (p.milestones.length || p.tasks.length) {
            proposed = await proposePlan(deps, repo, author, { milestones: p.milestones, tasks: p.tasks });
            const ids = [...proposed.milestones.map((id) => `hito ${id}`), ...proposed.tasks.map((id) => `tarea ${id}`)];
            if (ids.length) said.push(`Propuesto: ${ids.join(', ')}. Una persona lo revisa en la pestaña Plan («Revisar»); hasta que lo acepte no está en el plan. Dilo así.`);
            if (proposed.duplicates.length) said.push(`${ids.length ? 'No propuesto' : 'Nada propuesto'}: ${proposed.duplicates.map(repeatWords).join('; ')}. No lo vuelvas a proponer.`);
          }
          if (p.note && noteTo) {
            const id = 'id' in noteTo ? noteTo.id : proposed.milestoneOf[noteTo.proposed]!;
            try {
              await setMilestoneNote(deps, repo, author, id, p.note.note);
              said.push(p.note.note ? `Nota escrita en el hito ${id}.` : `Nota quitada del hito ${id}.`);
            } catch (e) {
              // The proposals are written: saying the call failed would have them proposed twice.
              if (!(e instanceof PlanRefusal) || !said.length) throw e;
              said.push(`La nota del hito no se ha escrito: ${e.message} Lo propuesto sí está guardado; no lo propongas otra vez.`);
            }
          }
          return said.join(' ');
        });
      }
      if (name === PLAN_UPDATE_TOOL) {
        return answering(async () => {
          const { id, change } = readTaskUpdate(input);
          await updateOwnTask(deps, repo, author, id, change);
          return `Guardado en la tarea ${id}${change.state ? `: ${STATE_WORDS[change.state]}` : ''}.`;
        });
      }
      return refused(`No existe la herramienta ${name}.`);
    },
  };
}
