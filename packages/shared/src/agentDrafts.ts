// An agent being created by talking to the main agent (docs/plans/ongoing/agent-builder.md, slice 2):
// the draft the main agent writes while it talks with an owner, which «Nuevo agente» shows as the
// agent's card above the conversation, and «Que empiece» turns into the agent
// (supabase/migrations/20261209100000_agent_drafts.sql).

import type { AgentGhost, Department } from './models';
import type { RoutineKind, Weekday } from './routines';

/** A routine the agent will have once it starts, in agent_routines' fields. */
export interface RoutineDraft {
  title: string;
  instruction: string;
  kind: RoutineKind;
  weekdays: Weekday[] | null;
  monthDay: number | null;
  hour: number;
  minute: number;
}

/** A trial's answer: the draft run once with only the tools that read («Probar»). */
export interface DraftTrial {
  text: string;
  ranAt: string;
}

export type AgentDraftStatus = 'open' | 'started' | 'abandoned';

export interface AgentDraft {
  id: string;
  orgId: string;
  /** The conversation with the main agent it is made in, which only owners see. */
  threadId: string;
  createdBy: string | null;
  /** The agent it became, once started. */
  agentId: string | null;
  name: string | null;
  ghost: AgentGhost;
  department: Department | null;
  /** Its one line. */
  description: string | null;
  /** Its instructions, as agents.task. */
  task: string | null;
  /** The connected accounts it will use, by provider; null for every one. */
  accounts: string[] | null;
  routines: RoutineDraft[];
  /** What its last trial said it would have done (slice 3), and when it ran; null before «Probar». */
  trial: DraftTrial | null;
  status: AgentDraftStatus;
  createdAt: string;
  updatedAt: string;
}

/** The draft's limits, as the database checks them. */
export const AGENT_DRAFT_LIMITS = { name: 60, description: 300, task: 40_000, routines: 5, firstMessage: 8000 } as const;

/** «Que empiece» needs a name and instructions (start_agent_draft says the same). */
export function canStartDraft(d: Pick<AgentDraft, 'name' | 'task' | 'status'>): boolean {
  return d.status === 'open' && !!d.name?.trim() && !!d.task?.trim();
}

/** One part of the card, settled or not: the collapsed card shows them as «Qué hace ✓ · Cuándo …». */
export interface DraftPart {
  key: 'job' | 'accounts' | 'when';
  label: string;
  done: boolean;
}

/** What the collapsed card says of each part: what it does, its connectors, when it works. */
export function draftParts(d: Pick<AgentDraft, 'task' | 'accounts' | 'routines'>): DraftPart[] {
  return [
    { key: 'job', label: 'Qué hace', done: !!d.task?.trim() },
    { key: 'accounts', label: 'Conectores', done: (d.accounts?.length ?? 0) > 0 },
    { key: 'when', label: 'Cuándo', done: d.routines.length > 0 },
  ];
}

/**
 * The examples that start the conversation (decision: the ready-made agents become examples): each
 * fills the box with a description the person then changes.
 */
export const AGENT_EXAMPLES: ReadonlyArray<{ label: string; text: string }> = [
  { label: 'Correo', text: 'Que lea el correo cada mañana, me traiga solo lo que necesita de mí y me avise de lo urgente.' },
  { label: 'Finanzas', text: 'Que lleve las facturas al día: las recoja del correo, las guarde y me diga qué falta por pagar o cobrar.' },
  { label: 'Redes', text: 'Que prepare las publicaciones de nuestras redes cada semana y aprenda qué funciona mejor.' },
  { label: 'Productor', text: 'Que convierta lo que le paso (fotos, notas, encargos) en piezas listas para publicar.' },
  { label: 'Incorporación', text: 'Que monte el registro de la empresa con lo que ya tenemos y guarde lo nuevo que llegue.' },
];
