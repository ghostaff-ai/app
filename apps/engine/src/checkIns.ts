// Dirección's questions on the tick (docs/plans/ongoing/direccion-goes-after-you.md, «Check-ins»):
// a routine with `check_in` fires like any other (routines.ts), but Dirección is not doing a task
// for the person: it asks them something, in one or two lines, with what it already knows, and puts
// one-tap answers under it. The answer comes back as a message in its chat, and it files it.

import { checkInOf, type CheckInKey } from '@ghostaff/shared';
import { QUICK_TOOL } from './interview';
import { NOTHING_NEW } from './runner';

/** What the engine tells Dirección when one of its questions fires, after the conversation. */
export function checkInLine(key: CheckInKey, from: string, stamp: string): string {
  const c = checkInOf(key);
  return (
    `(Ghostaff, ${stamp}: es la hora de tu pregunta a ${from}, «${c.question}», que eligió que le hicieras. Nadie te ha escrito: ` +
    'pregúntaselo tú, en una o dos frases y con tus palabras, apoyándote en lo que ya sabes de esa persona (lo que te contó la última vez, lo que tenga pendiente). ' +
    `Pon debajo dos a cuatro respuestas de un toque con ${QUICK_TOOL} (por ejemplo: ${c.answers.map((a) => `«${a}»`).join(', ')}) y recuérdale, solo si es la primera vez, que puede contestar con una nota de voz. ` +
    `No hagas nada más en este turno. Si en el chat ya te ha contado hoy justo eso, contesta exactamente ${NOTHING_NEW}, sin nada más.)`
  );
}

