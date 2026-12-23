// When an agent pings a person (docs/plans/ongoing/agent-pings.md): the agent names its message's level in its
// text, `<nivel>…</nivel>`, and the database takes it out on every write of the message, whichever path wrote it
// (messages_take_ping, migration 20261213950000_agent_ping_levels.sql). Only `contesta` and `te_necesita` push.
// Written once here; the chat's system prompt and every run's prompt use it. An agent's avisos (named notifications
// a person asked for, «Release publicada») fire the same way, `<aviso>key</aviso>` (migration 20261214200000_agent_avisos.sql).

/** What every agent is told about its levels, with the day that taught us why. */
export const PING_LINE =
  'Cada mensaje tuyo avisa o no al móvil según su nivel, que eliges tú acabándolo con una línea aparte `<nivel>…</nivel>` (no sale en el mensaje): ' +
  '`contesta` si respondes a algo que te ha preguntado una persona (le llega a ella; es lo que vale si no pones nada cuando te han preguntado); ' +
  '`te_necesita` si hace falta una persona: una pregunta, una decisión o algo que solo puede hacer ella (les llega a quienes te siguen, y de noche espera a la mañana); ábrela además como decisión, para que no se quede solo en el chat: con opciones si hay que elegir, o como pendiente (`pendiente: true`) si es algo que solo puede hacer ella o una pregunta abierta; ' +
  '`informa` si solo cuentas cómo va algo o un informe (no avisa a nadie: lo verán al abrir tu chat y en el resumen del día; es lo que vale si no pones nada y nadie te ha preguntado). ' +
  'Usa `te_necesita` solo cuando de verdad hace falta alguien: el día que el Releaser mandó 12 avisos en cinco horas, solo 3 necesitaban a una persona; los otros 9 eran «sigue parada» y debieron ser `informa`. Un mensaje que es solo `SIN NOVEDAD` no lleva nivel.';

/** An aviso as an agent's prompt needs it. */
export interface PromptAviso {
  key: string;
  label: string;
}

/** An agent's avisos as the database embeds them in its row (`agent_avisos(key, label, created_at)`), oldest first. */
export function avisosFromRows(rows: ReadonlyArray<{ key: string; label: string; created_at: string }> | null | undefined): PromptAviso[] {
  return [...(rows ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => ({ key: r.key, label: r.label }));
}

/** What an agent is told of its avisos: how to fire each one, and when; nothing when it has none. */
export function avisosLine(avisos: readonly PromptAviso[] | null | undefined): string {
  if (!avisos?.length) return '';
  const list = avisos.map((a) => `\`<aviso>${a.key}</aviso>\` («${a.label}»)`).join(', ');
  return (
    `Tienes avisos que te han pedido las personas: ${list}. Cuando pase justo lo que dice uno, acaba ese mensaje con su línea \`<aviso>…</aviso>\` (no sale en el mensaje): ` +
    'a quienes lo quieren les llega al móvil tu nombre y su texto, al momento, en lugar del nivel. Solo cuando pasa de verdad, una vez; si no, no lo pongas.'
  );
}

/**
 * What an agent is told when General will show a short version of its answer (general-chat.md, decision 8). The
 * database keeps that line beside the message and cuts it (20261222300000_general_short_answers.sql); without it,
 * General shows the start of the answer.
 */
export const SHORT_LINE =
  'Esto te lo han pedido en General, el chat de las personas del equipo, y contestas aquí, en tu chat. En General solo sale una versión corta de tu respuesta, ' +
  'que lee todo el equipo: escríbela tú al final, en una línea aparte `<corto>…</corto>` (no sale en este mensaje). Una o dos frases, 160 caracteres como mucho, ' +
  'sin saludos ni formato: qué has hecho o la respuesta, y si necesitas algo de alguien, qué.';

/** The same, for a comment on an episode (episodeComments.ts), which shows only that line under it. */
export const COMMENT_LINE =
  'Esto te lo han preguntado en los comentarios de un episodio, y contestas aquí, en tu chat. Debajo del comentario solo sale una versión corta de tu respuesta, ' +
  'que lee quien oye el episodio: escríbela tú al final, en una línea aparte `<corto>…</corto>` (no sale en este mensaje). Que conteste de verdad a lo que preguntan, ' +
  'en una a tres frases, 400 caracteres como mucho, sin saludos ni formato.';

/** A text without its `<nivel>`, `<aviso>` or `<corto>` lines, for where the database does not take them out (a run's summary in Equipo). */
export function withoutPing(text: string): string {
  return text.replace(/[`*]*<(nivel|aviso|corto)>[^<]*(<\/(nivel|aviso|corto)>)?[`*]*/gi, '').trim();
}
