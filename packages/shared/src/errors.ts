// Any thrown error, said in Spanish words a person can act on.
//
// Screens used to show `e.message` as it came: PostgREST's English, a
// function's `raise exception 'too many agents'`, «TypeError: Network request
// failed», or «[object Object]» for the plain objects supabase-js hands back
// when the request never left the phone. `describeError` is the one place that
// turns them into a short sentence, a kind and whether trying again can help.
//
// Classification is by structure first (Postgres and PostgREST codes, the
// engine's refusal codes, a fetch that never landed) and by wording only for
// our own database functions' messages, which are stable and listed below.
//
// A feature that knows better keeps its own words: the engine's refusals for
// connections, keys and guides are said in apps/mobile/lib/{connections,keys,
// guide}.ts, where the provider or the step changes the sentence. This is what
// every other site falls back to.
//
// When NOT to replace a message (after Órdago's callableErrors.ts): a message
// that is already Spanish was written for the person, names the blocker and how
// to get past it, so it is kept as it is. «Algo ha fallado» can't say how to fix
// an input; the message that does must reach the screen.

export type ErrorKind = 'network' | 'permission' | 'notFound' | 'limit' | 'engine' | 'unknown';

export interface DescribedError {
  kind: ErrorKind;
  /** Spanish, short, safe to show as it is. */
  text: string;
  /** Whether the same action, tried again unchanged, can work. */
  retry: boolean;
}

/** A promise that took longer than `withTimeout` allowed. */
export class TimeoutError extends Error {
  constructor(readonly ms: number) {
    super(`timed out after ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

/** `work`, or a `TimeoutError` once `ms` pass first. The work itself is not cancelled. */
export function withTimeout<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export const TEXTS = {
  network: 'Sin conexión. Revisa tu red y vuelve a intentarlo.',
  timeout: 'Está tardando demasiado. Revisa tu red y vuelve a intentarlo.',
  session: 'Tu sesión ha caducado. Sal y vuelve a entrar.',
  permission: 'No tienes permiso para hacer esto.',
  notFound: 'Esto ya no existe. Vuelve atrás y actualiza.',
  limit: 'Has llegado al límite.',
  busy: 'El agente aún está escribiendo. Prueba otra vez en un momento.',
  unavailable: 'Ahora mismo no está disponible. Prueba otra vez en un rato.',
  engine: 'Ghostaff no ha podido hacerlo. Prueba otra vez en un momento.',
  unknown: 'Algo ha fallado. Prueba otra vez.',
} as const;

/** Whether a sentence shown to a person says only that nothing answered. */
export const saysNoConnection = (text: string): boolean => text === TEXTS.network || text === TEXTS.timeout;

/**
 * Our database functions' own messages (`raise exception '…'` in
 * supabase/migrations), the ones a person can meet: in Spanish, with the kind
 * their errcode gives. A message not listed falls to its errcode's sentence.
 */
const KNOWN: readonly { match: RegExp; text: string }[] = [
  { match: /^too many organisations$/, text: 'Ya tienes demasiados espacios.' },
  { match: /^too many agents$/, text: 'Ya tienes demasiados agentes.' },
  { match: /^ten routines per person at most$/, text: 'Puedes tener diez rutinas como mucho.' },
  { match: /^too many reports today$/, text: 'Hoy ya has denunciado muchos mensajes. Prueba mañana.' },
  { match: /^three pinned chats at most$/, text: 'Solo puedes fijar 3 chats.' },
  { match: /^it is being deleted already$/, text: 'Ya se está borrando: no se puede recuperar.' },
  { match: /^(the only owner cannot leave|an organisation needs an owner)$/, text: 'Tiene que quedar alguien propietario: haz propietario a otra persona antes.' },
  { match: /^type its name to close it$/, text: 'Escribe su nombre tal como es.' },
  { match: /^your personal space is closing: bring it back$/, text: 'Tu espacio personal se está cerrando: recupéralo.' },
  { match: /^this account is being deleted$/, text: 'Tu cuenta se está borrando. Recupérala antes.' },
  { match: /^(the only owner of a space with others in it|someone has just joined one of their spaces)$/, text: 'Hay un espacio con más gente que se quedaría sin propietario.' },
  { match: /^already a member$/, text: 'Esa persona ya está en la empresa.' },
  { match: /^not an email$/, text: 'Eso no parece un correo.' },
  { match: /^decision already answered$/, text: 'Esta decisión ya está respondida.' },
  { match: /^decision is closed$/, text: 'Esta decisión ya está cerrada.' },
  { match: /^tray item already answered$/, text: 'Ya se respondió desde otro sitio.' },
  { match: /^at most 20 live keys$/, text: 'Ya hay 20 claves activas: revoca una que no se use antes de crear otra.' },
  { match: /^a key reads decisions or a tray of this organisation's agents/, text: 'Una clave solo puede leer las decisiones o una bandeja de los agentes de esta empresa, o mandar uno de sus avisos.' },
  { match: /^this answer needs a note$/, text: 'Esta respuesta lleva una nota: escribe qué habrías puesto.' },
  { match: /^tray item not found$/, text: 'Ya no está en la bandeja: el agente la ha cambiado.' },
  { match: /^not one of the tray's actions$/, text: 'Esa respuesta ya no está en la bandeja: el agente la ha cambiado.' },
  { match: /^only who may talk to the agent answers its trays$/, text: 'Solo quien puede hablar con el agente responde sus bandejas.' },
  { match: /^the agent already has the answer$/, text: 'El agente ya tiene la respuesta: no se puede deshacer.' },
  { match: /^collection item not found$/, text: 'Ya no está en la colección: el agente la ha cambiado.' },
  { match: /^not one of the collection's stages$/, text: 'Esa fase ya no está en la colección: el agente la ha cambiado.' },
  { match: /^only who may talk to the agent moves its collections$/, text: 'Solo quien puede hablar con el agente mueve sus colecciones.' },
  { match: /^too late to edit$/, text: 'Ya no se puede editar.' },
  { match: /^a run is writing this reply$/, text: 'Está trabajando a fondo: esta respuesta no se puede detener.' },
  { match: /^note too long$/, text: 'La nota es demasiado larga.' },
  { match: /^(decision|invitation|agent|conversation|thread|message|routine) not found$/, text: TEXTS.notFound },
  { match: /^only an owner /, text: 'Solo quien es propietario puede hacerlo.' },
  { match: /^not a member of this organisation$/, text: 'No formas parte de esta empresa.' },
  { match: /^you may not talk to this agent$/, text: 'No puedes hablar con este agente.' },
  { match: /^you may not write in this thread$/, text: 'No puedes escribir en esta conversación.' },
  { match: /^only who answered can take it back$/, text: 'Solo quien respondió puede deshacerlo.' },
  { match: /^that person is not a member of this organisation$/, text: 'Esa persona ya no está en la empresa.' },
  { match: /^that person cannot see this agent$/, text: 'Esa persona no puede ver este agente: dale acceso antes en «Quién lo ve».' },
  { match: /^this agent answers to that person: choose someone else first$/, text: 'Este agente responde ante esa persona: elige antes a otra en «Responde ante».' },
  { match: /^this agent has nothing of that kind$/, text: 'Este agente ya no deja nada de ese tipo para una persona.' },
  { match: /^the main agent stays$/, text: 'El agente principal no se puede quitar.' },
  { match: /^(not signed in|sign in first|profile first)$/, text: TEXTS.session },
];

/** A fetch that never got an answer: the browser's, React Native's, iOS's own words, or supabase-js's wrapping of them. */
const NETWORK = /failed to fetch|network request failed|load failed|networkerror|^(typeerror|fetcherror|aborterror): |timed out|internet connection appears to be offline|conexi[oó]n a internet parece estar desactivada/i;

/** A response body, not words: what postgrest-js gives as the message when a reply is cut short (its JSON won't parse) or a proxy answers with a page. */
const RAW_BODY = /^\s*[[{<]/;

/** Spanish written for a person: an accent, ¿¡ or a common Spanish word. */
const SPANISH = /[áéíóúñ¿¡]|\b(no se|hay|no ha|vuelve|prueba|el|la|los|las|una|del|tu|tus|con|para)\b/i;

type Shape = { name?: unknown; message?: unknown; code?: unknown; status?: unknown };

const shape = (e: unknown): Shape => (e && typeof e === 'object' ? (e as Shape) : {});

function messageOf(e: unknown): string {
  if (typeof e === 'string') return e;
  const m = shape(e).message;
  return typeof m === 'string' ? m : '';
}

const said = (kind: ErrorKind, text: string, retry: boolean): DescribedError => ({ kind, text, retry });

/** The engine's refusal (EngineError in services): its code and HTTP status. Matched by shape so this file needs no import of services. */
function describeEngine(code: string, status: number, message: string): DescribedError {
  switch (code) {
    case 'unreachable':
    case 'not_configured':
      return said('network', TEXTS.network, true);
    // sendToEngine gave up waiting (ENGINE_TIMEOUT_MS in services).
    case 'timeout':
      return said('network', TEXTS.timeout, true);
    case 'unauthorized':
      return said('permission', TEXTS.session, false);
    case 'not_owner':
      return said('permission', 'Solo quien es propietario puede hacerlo.', false);
    case 'not_member':
      return said('permission', 'No formas parte de esta empresa.', false);
    case 'not_allowed':
    case 'forbidden':
      return said('permission', TEXTS.permission, false);
    case 'not_found':
      return said('notFound', TEXTS.notFound, false);
    case 'still_writing':
      return said('engine', TEXTS.busy, true);
    case 'unavailable':
    case 'provider_unavailable':
    case 'provider_busy':
      return said('engine', TEXTS.unavailable, true);
  }
  if (status === 429) return said('limit', TEXTS.limit, false);
  if (status === 401) return said('permission', TEXTS.session, false);
  if (status === 403) return said('permission', TEXTS.permission, false);
  if (status === 404) return said('notFound', TEXTS.notFound, false);
  if (SPANISH.test(message)) return said('engine', message, status === 0 || status >= 500);
  return said('engine', TEXTS.engine, true);
}

let shown: ((e: unknown, said: DescribedError) => void) | null = null;

/** Hears every error put into words for a person, as it was thrown: the app's error log (apps/mobile/lib/errorLog.ts). */
export function onErrorShown(hear: ((e: unknown, said: DescribedError) => void) | null): void {
  shown = hear;
}

/** Any thrown error as `{ kind, text, retry }`: what to show, and whether a «Reintentar» makes sense. */
export function describeError(e: unknown): DescribedError {
  const described = inWords(e);
  shown?.(e, described);
  return described;
}

function inWords(e: unknown): DescribedError {
  const { name, code, status } = shape(e);
  const message = messageOf(e);

  if (e instanceof TimeoutError || name === 'TimeoutError') return said('network', TEXTS.timeout, true);
  if (name === 'EngineError' && typeof code === 'string') return describeEngine(code, typeof status === 'number' ? status : 0, message);
  if (NETWORK.test(message) || RAW_BODY.test(message)) return said('network', TEXTS.network, true);

  const known = KNOWN.find((k) => k.match.test(message));
  const pg = typeof code === 'string' ? code : '';
  switch (pg) {
    case '42501': // insufficient_privilege: a function's own check, or row-level security
      return said('permission', known?.text ?? TEXTS.permission, false);
    case 'P0002': // no_data_found, raised by our functions
    case 'PGRST116': // .single() found no row
      return said('notFound', known?.text ?? TEXTS.notFound, false);
    case '54000': // program_limit_exceeded: too many organisations, agents, routines
      return said('limit', known?.text ?? TEXTS.limit, false);
    case 'PGRST301': // JWT expired or invalid
    case 'PGRST303':
      return said('permission', TEXTS.session, false);
  }
  if (known) return said('unknown', known.text, false);
  if (message && SPANISH.test(message)) return said('unknown', message, true);
  return said('unknown', TEXTS.unknown, true);
}
