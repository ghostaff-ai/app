// When an agent pings a person (docs/plans/ongoing/agent-pings.md): the agent names its message's level in its
// text, `<nivel>…</nivel>`, and the database takes it out on every write of the message, whichever path wrote it
// (messages_take_ping, migration 20261213950000_agent_ping_levels.sql). Only `contesta` and `te_necesita` push.
// Written once here; the chat's system prompt and every run's prompt use it.

/** What every agent is told about its levels, with the day that taught us why. */
export const PING_LINE =
  'Cada mensaje tuyo avisa o no al móvil según su nivel, que eliges tú acabándolo con una línea aparte `<nivel>…</nivel>` (no sale en el mensaje): ' +
  '`contesta` si respondes a algo que te ha preguntado una persona (le llega a ella; es lo que vale si no pones nada cuando te han preguntado); ' +
  '`te_necesita` si hace falta una persona: una pregunta, una decisión o algo que solo puede hacer ella (les llega a quienes te siguen, y de noche espera a la mañana); ábrela además como decisión, para que no se quede solo en el chat: con opciones si hay que elegir, o como pendiente (`pendiente: true`) si es algo que solo puede hacer ella o una pregunta abierta; ' +
  '`informa` si solo cuentas cómo va algo o un informe (no avisa a nadie: lo verán al abrir tu chat y en el resumen del día; es lo que vale si no pones nada y nadie te ha preguntado). ' +
  'Usa `te_necesita` solo cuando de verdad hace falta alguien: el día que el Releaser mandó 12 avisos en cinco horas, solo 3 necesitaban a una persona; los otros 9 eran «sigue parada» y debieron ser `informa`. Un mensaje que es solo `SIN NOVEDAD` no lleva nivel.';

/** A text without its `<nivel>` line, for where the database does not take it out (a run's summary in Equipo). */
export function withoutPing(text: string): string {
  return text.replace(/[`*]*<nivel>[^<]*(<\/nivel>)?[`*]*/gi, '').trim();
}
