import { asksForOf, PIDE, type RecordDecision } from './porDecidir';
import { decisionWords, FACE_WORDS, overFace } from '../decisionFace';

// How an agent writes a decision so a person understands it at a glance (Álvaro, 2026-12-12, after a decision full of
// commands: docs/plans/ongoing/card-media.md). Two layers: what shows when it opens, with hard word limits, and
// `detalle`, below, only for who scrolls down. Every agent reads the same guide, in its chat and in its runs, and the
// same check tells it what it broke.

/** The guide, for any agent. Spanish, as every prompt the agents read. */
export function decisionGuide(): string {
  return [
    'Cómo se escribe una decisión. Quien la recibe está con el móvil, no recuerda el tema y no programa.',
    '- Nunca pongas código ni nada que solo entienda quien programa, en ningún campo: ni comandos, ni nombres de ramas, ficheros o permisos, ni identificadores, ni mensajes de error, ni siglas. Dilo con palabras normales.',
    `- Al abrirla solo se ve esto, y tiene que bastar para responder: \`pregunta\` (${FACE_WORDS.question} palabras como mucho, se entiende sola), \`contexto\` (${FACE_WORDS.context} como mucho, una o dos frases cortas: qué pasa y por qué importa), ` +
      `el \`texto\` de cada opción (${FACE_WORDS.option} como mucho, dicho por la persona: «Darte permiso») y \`con\`, \`con_si\` y \`con_no\` (${FACE_WORDS.outcome} como mucho; si luego le toca hacer algo a ella, empieza por eso). Si no cabe, quita detalle, no lo aprietes.`,
    '- Arriba se ve también una prueba, y vale más que las palabras: lo primero de `medios` que haya que ver, o si no el primer dibujo de `bloques`. Pon siempre que puedas la que decide: las barras que se comparan, la evolución, la cifra. Nunca inventes una para rellenar: sin ella la tarjeta también se entiende.',
    '- `pide` dice qué le pides y le da a la tarjeta su color y su icono: `rumbo` (elegir entre caminos), `visto-bueno` (aprobar algo que ya está pensado o hecho) o `dinero` (gastar, cobrar o cambiar un precio). Ponlo siempre, menos en un «Pendiente de ti», en una regla o con `importancia: alta`, que ya tienen el suyo.',
    '- `detalle` es lo que lee quien desliza hacia abajo para saber más: la explicación completa en párrafos cortos, con las cifras, de dónde sale, el riesgo de decir que sí y si se puede deshacer. Igual de claro y sin código. Ahí abajo se ven también los demás `bloques`, `cita` y `fuentes`.',
    '- No repitas abajo lo que ya se lee arriba, ni digas arriba «ver detalle».',
    '- Si no hay nada que elegir, sino algo que solo puede hacer una persona (probar en su móvil, rehacer una versión, firmar algo) o una pregunta abierta que solo ella sabe, es un «Pendiente de ti»: `pendiente: true`, sin opciones, sin `con_no` y sin `importancia`. Tiene un solo botón, `recomienda` (por defecto «Hecho»); la persona lo marca hecho o te contesta con sus palabras. Su `pregunta` dice lo que le pides, en imperativo y sin interrogación: «Prueba la beta en tu móvil», nunca «¿Pruebas la beta?», que no deja claro quién lo hace. Solo una pregunta abierta lleva interrogación.',
  ].join('\n');
}

const CODE = /`|https?:\/\/|\bHTTP \d{3}\b/;

/**
 * What a decision breaks of the guide, in words the agent can act on; empty when it is fine. Words are counted with a
 * little grace (overFace), so a limit missed by one or two isn't a refusal. `context` is the limit for `contexto`: the
 * sync gives the older one, so a decision already waiting isn't reported for what was fine when it was written.
 */
export function decisionProblems(d: Omit<RecordDecision, 'id'>, context: number = FACE_WORDS.context): string[] {
  const out: string[] = [];
  const long = (field: string, text: string | undefined, max: number) => {
    if (text && overFace(text, max)) out.push(`\`${field}\` tiene ${decisionWords(text)} palabras y el máximo es ${max}`);
  };
  long('pregunta', d.pregunta, FACE_WORDS.question);
  long('contexto', d.contexto, context);
  for (const o of d.opciones ?? []) {
    long(`opciones.${o.id}.texto`, o.texto, FACE_WORDS.option);
    long(`opciones.${o.id}.con`, o.con, FACE_WORDS.outcome);
  }
  long('con_si', d.con_si, FACE_WORDS.outcome);
  long('con_no', d.con_no, FACE_WORDS.outcome);
  if (d.pide && !asksForOf(d.pide)) out.push(`\`pide\` es ${Object.keys(PIDE).join(', ')}, no «${d.pide}»`);
  const said = [d.pregunta, d.contexto, d.detalle, d.recomienda, d.con_si, d.con_no, d.cita, ...(d.opciones ?? []).flatMap((o) => [o.texto, o.con]), ...(d.fuentes ?? []).map((f) => f.texto)];
  if (said.some((s) => s && CODE.test(s))) out.push('lleva código o direcciones en el texto: dilo con palabras normales');
  return out;
}
