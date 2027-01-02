// Which pushes a person wants (decision-notifications.md, «Settings», Álvaro 2026-12-10). Everything
// starts on; only what the person switches off is stored (push_mutes), and the database leaves a push
// out where it is queued (wants_push). A person's own, across their organisations: never an owner's.
// Which agents a person hears at all is apart (agent-sheet.md, Álvaro 2026-12-12): the ones that answer
// to them, unless they switch one off, and any other they switch on (push_follows, follows_agent).
// A silenced chat (chatMarks.ts) is a switch too, with an end: `chatMutes`.
// An agent's avisos (agent-pings.md) are switches too, one each: `avisoMutes`.
// A programme's bell (escuchar.md, decision 9) is the one that starts off: `programBells`.

import type { ChatMute } from './chatMarks';

/** A company's own switches: the whole company, its daily summary, its General chat. */
export const COMPANY_PUSH_KINDS = ['all', 'daily', 'general'] as const;
/** An agent's switches: when it answers, and when it could not finish. */
export const AGENT_PUSH_KINDS = ['reply', 'failed'] as const;
export type CompanyPushKind = (typeof COMPANY_PUSH_KINDS)[number];
export type AgentPushKind = (typeof AGENT_PUSH_KINDS)[number];
export type PushKind = CompanyPushKind | AgentPushKind;

/** The summary's hour when the person chose none, in their phone's time zone. */
export const DEFAULT_DAILY_PUSH_HOUR = 9;

/** What each switch is called on the screen and on Secretaría's card. */
export const PUSH_KIND_NAMES: Record<PushKind, string> = {
  all: 'Avisos de esta empresa',
  daily: 'Resumen diario de decisiones',
  general: 'Chat General',
  reply: 'Cuando te contesta',
  failed: 'Cuando no puede acabar',
};

/** One switch a person turned off: a company's (agentId null) or one agent's. */
export interface PushMute {
  orgId: string;
  agentId: string | null;
  kind: PushKind;
}

/** A person's own choice to hear one agent or not; with none, they hear it when it answers to them. */
export interface AgentFollow {
  orgId: string;
  agentId: string;
  on: boolean;
}

export interface PushSettings {
  /** Every push off, in every organisation. */
  paused: boolean;
  /** 0–23, in the phone's time zone. */
  dailyHour: number;
  mutes: PushMute[];
  follows: AgentFollow[];
  /** The chats silenced from Equipo's menu, still holding: an agent's, or General (agentId null). */
  chatMutes: ChatMute[];
  /** The avisos the person switched off, by id. */
  avisoMutes: string[];
  /** The programmes whose new episodes the person asked to be told of, by id. */
  programBells: string[];
}

/**
 * A named notification of an agent's (agent-pings.md, «Avisos»): the agent fires it by ending a message with
 * `<aviso>key</aviso>`, and whoever wants it gets «<agent> · <label>», the label fixed when it was made.
 */
export interface AgentAviso {
  id: string;
  orgId: string;
  agentId: string;
  key: string;
  label: string;
  /** Who asked for it; with an owner, the only one who deletes it. Null once they left. */
  createdBy: string | null;
}

/** An aviso's key: lowercase letters, digits and hyphens, up to 40, as the database checks. */
export const AVISO_KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const AVISO_KEY_MAX = 40;
export const AVISO_LABEL_MAX = 60;
/** How many avisos one agent keeps at most, as the database checks. */
export const MAX_AVISOS_PER_AGENT = 10;

/** Whether this aviso's own switch is on (it says nothing of the agent, the company or the pause above it). */
export function avisoOn(s: PushSettings, avisoId: string): boolean {
  return !s.avisoMutes.includes(avisoId);
}

/** Whether this programme's bell is on (it says nothing of the company or the pause above it). */
export function programBellOn(s: PushSettings, programId: string): boolean {
  return s.programBells.includes(programId);
}

/** One switch, as the screen and Secretaría's tool change it. */
export type PushSwitch =
  | { orgId: string; agentId: null; kind: CompanyPushKind; on: boolean }
  | { orgId: string; agentId: string; kind: AgentPushKind; on: boolean };

/** Whether this one switch is on (it says nothing about the company's or the pause above it). */
export function pushSwitchOn(s: PushSettings, orgId: string, agentId: string | null, kind: PushKind): boolean {
  return !s.mutes.some((m) => m.orgId === orgId && m.agentId === agentId && m.kind === kind);
}

/**
 * Whether this person hears what this agent says in its chat: their own choice, else whether it answers to
 * them. Either way an answer to their own question, or a message that @mentions them, still reaches them.
 */
export function followsAgent(s: PushSettings, agent: { id: string; reportsTo: string | null }, userId: string | null): boolean {
  const chosen = s.follows.find((f) => f.agentId === agent.id);
  return chosen ? chosen.on : agent.reportsTo !== null && agent.reportsTo === userId;
}

/** What an agent's switches add up to, in a few words for its row. */
export function agentPushSummary(s: PushSettings, agent: { id: string; orgId: string; reportsTo: string | null }, userId: string | null): string {
  if (!followsAgent(s, agent, userId)) return 'Solo si le preguntas';
  const reply = pushSwitchOn(s, agent.orgId, agent.id, 'reply');
  const failed = pushSwitchOn(s, agent.orgId, agent.id, 'failed');
  if (reply && failed) return 'Todo';
  if (reply) return 'Solo respuestas';
  if (failed) return 'Solo fallos';
  return 'Nada';
}

/** «9:00». */
export function pushHourName(hour: number): string {
  return `${hour}:00`;
}
