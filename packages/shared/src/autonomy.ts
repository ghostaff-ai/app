// How much an agent decides alone (docs/plans/ongoing/approvals-and-autonomy.md PR 2): a level per agent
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
