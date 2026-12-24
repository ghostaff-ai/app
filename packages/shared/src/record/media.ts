import { type CardMedia, MEDIA_LIMIT, mediaFrom } from '../media';
import type { SkippedBlock } from '../photo';
import { message } from './fields';

// `medios` as an agent writes it, on a decision (porDecidir.ts) or a tray's item (trays.ts): a list of
// addresses, in the order they are seen. Pure, no I/O.

function one(v: unknown): CardMedia {
  if (typeof v !== 'string' || !v.trim()) throw new Error('debe ser una dirección');
  return mediaFrom(v.trim());
}

/** A tray item's `medios`: throws at the first it can't play, so the agent hears of it as of any bad field. */
export function readMedia(raw: unknown): CardMedia[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('medios debe ser una lista de direcciones');
  if (raw.length > MEDIA_LIMIT) throw new Error(`medios tiene más de ${MEDIA_LIMIT}`);
  return raw.map((v, i) => {
    try {
      return one(v);
    } catch (e) {
      throw new Error(`medios[${i}]: ${message(e)}`);
    }
  });
}

/** A decision's `medios`: what can be played, and what can't with why. Never a reason to refuse the decision. */
export function readDecisionMedia(raw: unknown): { media: CardMedia[]; skipped: SkippedBlock[] } {
  if (raw === undefined || raw === null) return { media: [], skipped: [] };
  if (!Array.isArray(raw)) return { media: [], skipped: [{ index: -1, reason: 'medios debe ser una lista de direcciones' }] };
  const media: CardMedia[] = [];
  const skipped: SkippedBlock[] = [];
  raw.forEach((v, index) => {
    try {
      if (media.length >= MEDIA_LIMIT) throw new Error(`pasa de ${MEDIA_LIMIT}`);
      media.push(one(v));
    } catch (e) {
      skipped.push({ index, reason: message(e) });
    }
  });
  return { media, skipped };
}

/** How `medios` is written, for any agent. Spanish, as every prompt the agents read. */
export function mediaFormat(): string {
  return (
    `\`medios\` (opcional, hasta ${MEDIA_LIMIT}): los vídeos y las imágenes que hay que ver para responder. Ghostaff los enseña ahí mismo, sin salir de la app. ` +
    'Una lista de direcciones, cada una `gs://bucket/fichero` (.mp4, .mov, .jpg, .png, .webp o .gif, en un bucket que la cuenta de la organización pueda leer), ' +
    '`imagen:<nombre>` (una imagen que tú has puesto en tu chat, por su nombre: `imagen:Portada La Mesa.jpg`) o la de una publicación pública de Instagram. ' +
    'Si hay algo que ver, ponlo siempre aquí: nunca mandes a nadie a otra web a verlo.'
  );
}
