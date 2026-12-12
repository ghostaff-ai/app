// What an agent is told of how much it decides alone (docs/plans/ongoing/approvals-and-autonomy.md PR 2):
// the levels an owner chose, at the start of each turn in chat and each run. An instruction, not a lock:
// where a person's OK is required, the system that acts asks for it (answers.ts, GET /answers). With no
// level chosen the agent is told nothing, and goes on as its instructions say; only when the levels cannot be
// read is every agent told something, to be careful.

import { autonomyLevel, type AutonomyLevel } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { log, nameOnly } from './log';

export interface ChosenLevel {
  /** `tray:<name>` or `decision:<tipo>`. */
  kind: string;
  level: AutonomyLevel;
}

export interface AutonomyStore {
  /** The levels an owner chose for this agent, by kind; none when nobody did. */
  levels(agentId: string): Promise<ChosenLevel[]>;
}

const ALREADY_DONE = 'Si luego te dan el OK, no lo repitas: ya está hecho.';

const WORDS: Record<AutonomyLevel, string> = {
  asks: 'pregunta antes. No lo hagas hasta que una persona te dé su OK; que nadie conteste no es un OK.',
  veto: `hazlo sin esperar el OK, pero déjalo a la vista para que puedan vetarlo. Si una persona dice que no, no lo hagas, o páralo si aún puedes. ${ALREADY_DONE}`,
  alone: `decídelo y hazlo tú, sin pedir el OK. Cuenta después lo que has hecho. ${ALREADY_DONE}`,
};

/** Above every level (Álvaro's rule that the costly is a person's); an instruction too, as the agent marks it itself. */
const HIGH_STAKES =
  'Elijan lo que elijan, una decisión de importancia alta (`importancia: alta`, la que sale caro deshacer) espera siempre a una persona: ábrela y no hagas nada hasta tener su OK.';

/** Said when the levels could not be read: caution for what it already leaves to a person, nothing new allowed. */
export const AUTONOMY_UNREAD =
  'No se ha podido leer cuánto te dejan decidir solo. Por esta vez, lo que sueles dejar para el OK de una persona, déjalo para su OK y no lo hagas sin él.';

/** The kind in the agent's own words: the tray or the `tipo` it writes in its files. */
function kindWords(kind: string): string {
  const at = kind.indexOf(':');
  // A class of decision is text from a file: one line, with no mark that closes its own.
  const name = kind.slice(at + 1).replace(/[\s`]+/g, ' ').trim();
  return kind.startsWith('tray:') ? `Lo de tu bandeja \`${name}\`` : `Lo que preguntas en decisiones de tipo \`${name}\``;
}

/** The section an agent reads, or none when nobody chose a level; null when they could not be read. */
export function autonomyLines(levels: ChosenLevel[] | null): string[] {
  if (levels === null) return [AUTONOMY_UNREAD];
  if (!levels.length) return [];
  return [
    'Cuánto decides solo, elegido por una persona en Ghostaff. En estas cosas manda sobre lo que digan tus instrucciones y tus herramientas de esperar una respuesta:',
    ...levels.map((l) => `- ${kindWords(l.kind)}: ${WORDS[l.level]}`),
    HIGH_STAKES,
    'En todo lo demás sigues como dicen tus instrucciones. Nunca des tú por respondido algo que espera a una persona.',
  ];
}

/** An agent's levels, or null, logged, when they cannot be read: that never stops the turn. */
export async function readLevels(store: AutonomyStore | undefined, agentId: string): Promise<ChosenLevel[] | null> {
  if (!store) return [];
  return store.levels(agentId).catch((e: unknown) => {
    log.error('engine.autonomy.read.failed', { agentId, error: nameOnly(e) });
    return null;
  });
}

/** An agent's section, read now; not read, it is told to be careful instead. */
export async function readAutonomy(store: AutonomyStore | undefined, agentId: string): Promise<string[]> {
  return autonomyLines(await readLevels(store, agentId));
}

/** The level of one kind now; null when nobody chose it, or it could not be read: then the agent waits, as it always has. */
export async function levelOf(store: AutonomyStore | undefined, agentId: string, kind: string): Promise<AutonomyLevel | null> {
  return (await readLevels(store, agentId))?.find((l) => l.kind === kind)?.level ?? null;
}

/** What a tool that leaves something to a person says of waiting for the answer, when the agent need not wait; null when it must. */
export function dontWait(level: AutonomyLevel | null): string | null {
  if (level === null || level === 'asks') return null;
  return level === 'veto'
    ? `Aquí no esperas el OK: hazlo ya y di en una línea que está hecho y que pueden vetarlo. Si dicen que no, páralo o deshaz lo que aún puedas. ${ALREADY_DONE}`
    : `Aquí decides tú: hazlo ya y cuenta lo que has hecho. ${ALREADY_DONE}`;
}

/**
 * What a run that carries on its conversation is told: the levels now, which replace the ones it was told at its
 * start. Said even when there are none, since one it was told may have been taken back.
 */
export function resumedAutonomyLines(levels: ChosenLevel[] | null): string[] {
  const lines = autonomyLines(levels);
  return [
    'Cuánto decides solo puede haber cambiado desde que empezaste: vale solo lo que sigue, no lo que te dijeron entonces.',
    ...(lines.length ? lines : ['Ahora nadie ha elegido cuánto decides solo: sigue como dicen tus instrucciones.']),
  ];
}

/** The database side, with the service role. */
export function supabaseAutonomyStore(admin: SupabaseClient): AutonomyStore {
  return {
    async levels(agentId) {
      const { data, error } = await admin
        .from('agent_autonomy')
        .select('kind, level')
        .eq('agent_id', agentId)
        .order('kind')
        .returns<{ kind: string; level: string }[]>();
      if (error) throw error;
      return (data ?? []).map((r) => {
        const level = autonomyLevel(r.level);
        if (!level) throw new Error(`unknown autonomy level ${r.level}`);
        return { kind: r.kind, level };
      });
    },
  };
}
