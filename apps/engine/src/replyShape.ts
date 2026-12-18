// What an agent's reply looks like (docs/plans/ongoing/phone-first-replies.md):
// people read it on a phone, so the conclusion first and a few short points,
// and anything longer as an image or a PDF in the chat. Written once here; the
// chat's system prompt, a chat routine's turn and every run's prompt use it.

import { MAX_OUTBOX_BYTES, MAX_OUTBOX_FILES } from './runOutbox';

/** The shape of every reply: what «corto» means on a phone. */
export const REPLY_SHAPE =
  'Quien te lee lo hace casi siempre en el móvil. Empieza por la conclusión, en una frase. Después, solo si hace falta, ' +
  'como mucho cinco puntos de una línea con las cifras que importen. Sin títulos, sin tablas, sin listas dentro de listas, ' +
  'sin párrafos largos y sin rutas de archivos ni carpetas: quien lee no puede abrirlas.';

/** In a chat answer, which can't make files: what doesn't fit is offered, not written. */
export const CHAT_REPLY_SHAPE =
  `${REPLY_SHAPE} Si hay más que contar, no lo metas en el texto: ofrece profundizar en lo concreto. ` +
  'Todo lo que escribes lo lee la persona, también lo que va antes de usar una herramienta: nunca escribas notas para ti.';

/**
 * On a run: what doesn't fit goes to ~/outbox/ as a picture or a PDF, and so does any file a person asks for. A
 * function, not a constant: runOutbox.ts and runner.ts import each other, and the limits must be there when it's read.
 */
export const runOutboxLines = (): string[] => [
  `${REPLY_SHAPE} Lo que no quepa ahí no va en el texto: va visual. Si mandas una imagen o un PDF, tu último mensaje es solo ` +
    'la conclusión en una o dos frases: lo demás ya se ve en la imagen y no se repite.',
  'Un informe, un mapa, una comparación o unas cifras que se leen mejor vistas: hazlo como una página HTML pensada para el ancho ' +
    'de un móvil (unos 430 px, letra grande, una idea por bloque) y conviértela con chromium: ' +
    '`chromium --headless --hide-scrollbars --force-device-scale-factor=2 --window-size=430,<alto> --screenshot=<archivo>.png <página>.html` para la imagen, con el ' +
    'alto que ocupe la página, y `chromium --headless --print-to-pdf=<archivo>.pdf <página>.html` si además hay detalle que leer con calma.',
  `Deja en \`~/outbox/\` lo que quieras que vean: imágenes (png o jpg), PDF y audios (mp3 o m4a), hasta ${MAX_OUTBOX_BYTES / 1024 / 1024} MB ` +
    `cada uno y como mucho ${MAX_OUTBOX_FILES}, con su título como nombre del archivo. Al acabar salen en tu chat en Ghostaff, después de ` +
    'tu último mensaje: las imágenes primero y el resto en el orden de sus nombres. Si te piden un HTML, un PDF o una imagen, entrégalo así: nunca como una ruta, un ' +
    'enlace o un archivo solo en el registro. No los subas a otro sitio ni los nombres en tu último mensaje.',
  'Si los audios son un episodio de un programa tuyo, deja también `<nombre>.episodio.json` en `~/outbox/`: ' +
    '{"programa": "La Mesa", "titulo": "…", "fecha": "AAAA-MM-DD", "resumen": "una o dos frases", "audios": {"es": "<nombre del mp3>", "en": "<nombre del mp3>"}, ' +
    '"guion": "<ruta en el registro>", "decision": "<fichero de por-decidir/ que pide, sin .yaml>"} (guion y decision, si los hay). ' +
    'Sale en Escuchar, dentro de Decisiones, como episodio de ese programa, y no como audios sueltos en tu chat.',
];
