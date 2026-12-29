// Creating an agent by talking to the main agent (docs/plans/ongoing/agent-builder.md, slice 2).
//
// «Nuevo agente» opens a conversation with the main agent that only the organisation's owners see
// (a thread of kind `draft`), beside the agent's draft (`agent_drafts`). In that conversation the
// main agent gets `agent_draft_update`, which writes the draft as the owner it talks with, and the
// builder lines below. The draft changes nothing live, so the tool runs at once, without an approval
// card (packages/shared/src/services/settings.ts, reach «draft»). «Que empiece» is
// POST /agent-drafts/:id/start: the database makes the agent as the person, then its instructions
// become `agentes/<slug>/AGENTS.md` in the organisation's record.

import { AGENT_DRAFT_LIMITS, AGENT_GHOSTS, AGENT_OR_SKILL, DEPARTMENTS } from '@ghostaff/shared';
import { agentInstructionsPath } from '@ghostaff/shared/record';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ASK_TOOL } from './accountAsks';
import { Refusal } from './connections';
import { log, nameOnly } from './log';
import type { RecordRepo } from './recordSync';
import type { AsPerson } from './settings';
import { type AgentTools, step, type ToolOutcome, type ToolSpec } from './tools';

export const AGENT_DRAFT_TOOL = 'agent_draft_update';

const FIELDS = ['name', 'ghost', 'department', 'description', 'task', 'accounts', 'routines'] as const;

const SPEC: ToolSpec = {
  name: AGENT_DRAFT_TOOL,
  description:
    'Write the draft of the agent you are creating with this person: the card above the conversation shows it at once. ' +
    'Pass only the fields you are setting or changing; a field set to null is cleared. It changes nothing real: the agent ' +
    'exists only when an owner presses «Que empiece», which needs a name and instructions. Returns the draft as it stands.',
  input_schema: {
    type: 'object',
    properties: {
      name: { type: ['string', 'null'], description: `Its name, short and in Spanish («Facturas», «Lucía»). Up to ${AGENT_DRAFT_LIMITS.name} characters.` },
      ghost: { type: 'string', enum: [...AGENT_GHOSTS], description: 'How it looks, the ghost that fits best. Only looks: never what it does.' },
      department: { type: ['string', 'null'], enum: [...DEPARTMENTS, null], description: 'The department it belongs to.' },
      description: {
        type: ['string', 'null'],
        description: `Its one line for the team's list: what it does for this organisation. Up to ${AGENT_DRAFT_LIMITS.description} characters.`,
      },
      task: {
        type: ['string', 'null'],
        description:
          'Its instructions, in Spanish, in the second person («Cada mañana lees…»): what it does, with what, what it does on its own, ' +
          'what it brings to a person to decide, and how often it asks for feedback. The whole text each time, not a piece.',
      },
      accounts: {
        type: ['array', 'null'],
        items: { type: 'string' },
        description: 'The connected accounts it will use, by provider as settings_read names them (google, instagram…); null for every one.',
      },
      routines: {
        type: 'array',
        maxItems: AGENT_DRAFT_LIMITS.routines,
        description: 'When it works on its own: the whole list each time. Days of the week, or one day of the month, at most once a day.',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'A few words: «Facturas del día».' },
            instruction: { type: 'string', description: 'What it is asked at that hour, as a person would write it.' },
            kind: { type: 'string', enum: ['days', 'monthly'] },
            weekdays: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 7 }, description: 'For days: ISO weekdays, 1 Monday … 7 Sunday.' },
            month_day: { type: 'integer', minimum: 1, maximum: 28, description: 'For monthly: the day, 1 to 28.' },
            hour: { type: 'integer', minimum: 0, maximum: 23 },
            minute: { type: 'integer', minimum: 0, maximum: 59 },
          },
          required: ['title', 'instruction', 'kind', 'hour'],
        },
      },
    },
  },
};

/** What the main agent is told in a draft's conversation, on top of its own lines. */
export function builderLines(): string[] {
  return [
    'En esta conversación estás creando un agente nuevo para la organización con quien es propietario. Encima de la conversación ve la ficha del agente, que se rellena con lo que escribes con ' +
      `${AGENT_DRAFT_TOOL}. El agente no existe hasta que pulse «Que empiece».`,
    `Tras su primer mensaje, rellena con ${AGENT_DRAFT_TOOL} todo lo que puedas deducir (nombre, fantasma, departamento, su línea, las instrucciones, cuándo trabaja) y di en pocas palabras qué has supuesto. Una ficha vacía tras la primera respuesta es un fallo.`,
    'Después pregunta una sola cosa cada vez, y solo lo que cambia al agente. Sin orden fijo: sigue lo que la persona dice. No es un formulario.',
    `Antes de dar forma a un agente nuevo, mira si lo que pide es trabajo de uno que ya existe: ${AGENT_OR_SKILL} Si lo es, díselo en una o dos frases y propón pedírselo a ese agente en su chat, como habilidad o tarea programada; si aun así quiere uno nuevo, sigue. Si va a cargo de otro, dilo.`,
    'Las instrucciones van en español, de tú, completas: qué hace, con qué, qué hace solo, qué le trae a una persona para decidir y cada cuánto le pide opinión sobre su trabajo.',
    `Si necesita una cuenta que la organización no tiene conectada, pídela con ${ASK_TOOL}: aparece una tarjeta para conectarla aquí mismo.`,
    'Los horarios son días de la semana o un día del mes, como mucho una vez al día. Si lo que pide no encaja («cada 5 días»), propón lo más parecido («lunes y viernes») y explica por qué.',
    `Todo lo de este agente va a su ficha con ${AGENT_DRAFT_TOOL}: aquí no uses settings_create_agent ni propongas rutinas o cuentas para él con las otras herramientas.`,
    'Cuando la ficha tenga nombre e instrucciones, dile que puede pulsar «Que empiece» o seguir ajustando.',
  ];
}

/** What the main agent is told in the conversation of an agent that already works («Ajustar con …»). */
export function adjustLines(agent: { id: string; name: string }): string[] {
  return [
    `En esta conversación ajustas a ${agent.name} (id ${agent.id}), un agente que ya trabaja, con quien es propietario. Solo la ven las personas propietarias. Si arriba está cómo se creó, te dice por qué es como es.`,
    'Mira cómo es ahora con settings_read_agent (y settings_read para sus cuentas, horario y tareas) antes de proponer nada.',
    `Nada de ${agent.name} cambia sin aprobación: propón los cambios de su nombre, su línea, su departamento o sus instrucciones con settings_update_agent, y los de sus cuentas, horario, acceso o tareas programadas con su herramienta. La tarjeta enseña qué cambia; tú di en una frase por qué.`,
    'Al cambiar las instrucciones, conserva lo que nadie ha pedido cambiar, palabra por palabra. Junta lo que te pidan en una sola propuesta, no una por frase.',
    'Pregunta solo si lo que piden admite dos lecturas que harían trabajar distinto al agente.',
  ];
}

const fail = (content: string): ToolOutcome => ({ content, isError: true });
const ok = (content: string): ToolOutcome => ({ content, isError: false });

interface DraftRow {
  name: string | null;
  ghost: string;
  department: string | null;
  description: string | null;
  task: string | null;
  accounts: string[] | null;
  routines: unknown[];
  status: string;
}

/** The draft as the model reads it back, with what «Que empiece» still needs. */
export function draftSummary(d: DraftRow): string {
  const missing = [!d.name ? 'nombre' : '', !d.task ? 'instrucciones' : ''].filter(Boolean);
  return [
    `Ficha guardada. Nombre: ${d.name ?? '—'}. Fantasma: ${d.ghost}. Departamento: ${d.department ?? '—'}.`,
    `Su línea: ${d.description ?? '—'}.`,
    `Instrucciones: ${d.task ? `${d.task.length} caracteres` : '—'}.`,
    `Cuentas: ${d.accounts === null ? 'todas' : d.accounts.length ? d.accounts.join(', ') : 'ninguna'}. Rutinas: ${d.routines.length}.`,
    missing.length ? `Para «Que empiece» falta: ${missing.join(' y ')}.` : 'Ya puede pulsar «Que empiece».',
  ].join('\n');
}

/** The tool of a draft's conversation, writing as the person (their row-level security and checks). */
export function draftTools(client: SupabaseClient, draftId: string): AgentTools {
  return {
    specs: [SPEC],
    accounts: [],
    accountProviders: [],
    stepFor: () => step('Rellenando la ficha', 'team'),
    writes: () => false,
    actionFor: (name) => name,
    async run(name, input) {
      if (name !== AGENT_DRAFT_TOOL) return fail(`No tengo la herramienta ${name}.`);
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('La entrada tiene que ser un objeto.');
      const given = input as Record<string, unknown>;
      const patch = Object.fromEntries(FIELDS.filter((k) => k in given).map((k) => [k, given[k]]));
      if (Object.keys(patch).length === 0) return fail(`Pasa al menos uno de: ${FIELDS.join(', ')}.`);
      const { data, error } = await client.rpc('update_agent_draft', { target_draft: draftId, patch }).single<DraftRow>();
      if (error) {
        // The database's own words say which field is wrong; they hold nothing secret.
        return fail(`No se ha guardado: ${(error as { message?: string }).message ?? 'la ficha no es válida'}.`);
      }
      return ok(draftSummary(data));
    },
  };
}

/** What «Que empiece» needs from the engine. */
export interface StartDeps {
  asPerson?: AsPerson;
  /** The organisation's record, when this engine reaches it. */
  repoFor?(orgId: string): Promise<RecordRepo | null>;
  memberName?(orgId: string, userId: string): Promise<string | null>;
}

interface StartedAgent {
  id: string;
  org_id: string;
  name: string;
  slug: string | null;
  task: string | null;
}

/**
 * «Que empiece»: the draft becomes the agent as the person (start_agent_draft checks they are an
 * owner and the draft is complete), then its instructions are committed to the record as
 * `agentes/<slug>/AGENTS.md`, which the sync projects back into `agents.task`. Without a record,
 * or when the commit fails, the agent works from its row, which already holds the same text, and
 * the sync writes the file on its next tick (`agents.task_unwritten`, projectInstructions).
 */
export async function startDraft(deps: StartDeps, userId: string, accessToken: string, draftId: unknown): Promise<{ agentId: string }> {
  if (typeof draftId !== 'string' || !/^[0-9a-f-]{36}$/i.test(draftId)) throw new Refusal(400, 'bad_request', 'draft must be a uuid');
  if (!deps.asPerson) throw new Refusal(503, 'drafts_off', 'drafts are not configured on this engine');
  const { data, error } = await deps.asPerson(accessToken).rpc('start_agent_draft', { target_draft: draftId }).single<StartedAgent>();
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === 'P0002') throw new Refusal(404, 'not_found', 'draft not found');
    if (code === '22023') throw new Refusal(409, 'draft_incomplete', (error as { message?: string }).message ?? 'the draft cannot start');
    if (code === '42501') throw new Refusal(403, 'forbidden', 'only an owner adds agents');
    if (code === '54000') throw new Refusal(409, 'too_many_agents', 'too many agents');
    throw error;
  }
  if (data.slug && data.task && deps.repoFor) await writeInstructions(deps, data, userId);
  return { agentId: data.id };
}

async function writeInstructions(deps: StartDeps, agent: StartedAgent, userId: string): Promise<void> {
  try {
    const repo = await deps.repoFor!(agent.org_id);
    if (!repo) return;
    const who = deps.memberName ? await deps.memberName(agent.org_id, userId).catch(() => null) : null;
    const path = agentInstructionsPath(agent.slug!);
    for (let attempt = 0; attempt < 2; attempt++) {
      const head = await repo.head();
      if (await repo.commit(head, [{ path, content: agent.task! }], `agentes: instrucciones de ${agent.name}${who ? ` (por ${who})` : ''}`)) return;
    }
    log.warn('engine.agentDraft.instructions.moved', { orgId: agent.org_id, agentId: agent.id });
  } catch (e) {
    // The agent already works from its row, and the sync writes the file it owes the record.
    log.error('engine.agentDraft.instructions.failed', { orgId: agent.org_id, agentId: agent.id, error: nameOnly(e) });
  }
}
