// How much an agent decides alone (docs/decisions/approvals-and-autonomy.md PR 2): a level per agent
// and per kind of thing it leaves to a person, chosen by an owner. No level is nobody's choice: the agent
// goes on as its instructions say. The agent is told its levels (the engine's autonomy.ts); where a
// person's OK is required, the system that acts checks it with GET /answers, never the agent. Pure, no I/O.

export const AUTONOMY_LEVELS = ['asks', 'veto', 'alone'] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

/** Each level as a person reads it, said of the agent. */
export const AUTONOMY_NAMES: Record<AutonomyLevel, string> = {
  asks: 'Me pregunta antes',
  veto: 'Lo hace y puedo vetarlo',
  alone: 'Lo hace solo',
};

/** The step above a level: what an agent asks about or nobody chose, it next does unless vetoed; null at the top. */
export function nextLevel(level: AutonomyLevel | null): AutonomyLevel | null {
  if (level === 'alone') return null;
  return level === 'veto' ? 'alone' : 'veto';
}

/** One kind of thing an agent leaves to a person, and how much of it it decides alone. */
export interface AgentAutonomy {
  agentId: string;
  /** `tray:<name>`, one of its trays, or `decision:<tipo>`, a class of decision it has opened. */
  kind: string;
  /** A tray's title, or the class of decision. */
  title: string;
  /** Null while nobody chose. */
  level: AutonomyLevel | null;
  /** The agent still has it; false for an `asks` whose tray is gone, which can only be taken back. */
  current: boolean;
}

/** A level this build knows; null for nobody's choice or one it doesn't know. */
export function autonomyLevel(v: unknown): AutonomyLevel | null {
  return AUTONOMY_LEVELS.includes(v as AutonomyLevel) ? (v as AutonomyLevel) : null;
}

/** Said wherever levels are chosen: above every level, as the agent is told (Álvaro, 2026-12-12). */
export const HIGH_STAKES_WAITS = 'Elijas lo que elijas, una decisión de importancia alta espera siempre a una persona.';

const things = (n: number) => `${n} ${n === 1 ? 'cosa' : 'cosas'}`;

/** One agent's levels in a few words, for the line on its sheet, and how many rules an owner signed for it. Only the kinds it still has count. */
export function autonomyLine(kinds: AgentAutonomy[], rules = 0): string {
  const signed = rules ? `${rules} ${rules === 1 ? 'regla firmada' : 'reglas firmadas'}` : null;
  if (signed && !kinds.some((k) => k.current)) return signed;
  return signed ? `${levelsLine(kinds)} · ${signed}` : levelsLine(kinds);
}

function levelsLine(kinds: AgentAutonomy[]): string {
  const live = kinds.filter((k) => k.current);
  if (!live.length) return 'Aún no deja nada para una persona';
  const count = (level: AutonomyLevel) => live.filter((k) => k.level === level).length;
  const [asks, veto, alone] = [count('asks'), count('veto'), count('alone')];
  if (!asks && !veto && !alone) return 'Sin elegir: como digan sus instrucciones';
  if (!veto && !alone) return asks === live.length ? 'Pregunta siempre' : `Pregunta antes en ${things(asks)}`;
  if (!veto) return `Lo hace solo en ${things(alone)}`;
  if (!alone) return `Lo hace salvo veto en ${things(veto)}`;
  return `Solo en ${things(alone)}; salvo veto en ${things(veto)}`;
}
