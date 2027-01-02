// Escuchar (docs/decisions/escuchar.md, decision 5): an agent publishes an episode of one of its programmes.
// A runner agent leaves `<nombre>.episodio.json` in ~/outbox/ beside the episode's audios; when its run reports, the
// audios it names become the episode instead of loose audios in its chat (runOutbox.ts). A chat agent publishes
// audios already in its chat with publicar_episodio. Either way the same fields, checked here, and the database
// makes the programme with its first episode and replaces an episode published again (publish_episode).

import { type Db, rowAs } from '@ghostaff/shared/services';
import type { EpisodeSection } from '@ghostaff/shared';
import type { ChatAgent } from './chat';
import { log } from './log';
import { type AgentTools, step, type ToolSpec } from './tools';

/** What an agent sends, in its own words' keys (programa, titulo…), once checked. */
export interface EpisodeFields {
  program: string;
  /** One line about the programme; kept when absent. */
  description: string | null;
  title: string;
  /** The day it is about, `YYYY-MM-DD`. */
  date: string;
  summary: string;
  /** Each language and the title of its audio (its file's name without the extension), the first the default. */
  audios: { lang: string; title: string; sections?: EpisodeSection[] }[];
  /** The script's path in the record. */
  script: string | null;
  /** The decision it ends with: its file name in por-decidir/, without .yaml. */
  decision: string | null;
}

/** One audio of an episode, where its file is. */
export interface EpisodeAudio {
  lang: string;
  path: string;
  mediaType: string;
  /** How long it is, when its file says. */
  durationMs?: number;
  /** Its parts, when the agent gave them. */
  sections?: EpisodeSection[];
}

/** An audio of the agent's, by its title: where its file is and how long it is, null when unknown. */
export interface FoundAudio {
  path: string;
  mediaType: string;
  durationMs: number | null;
}

/** A failure the agent hears, in words it can act on. */
export class EpisodeRefusal extends Error {}

const LIMITS = { program: 80, description: 200, title: 120, summary: 400, script: 300, audios: 3, sections: 20, sectionName: 40, sectionTopic: 50 };

const text = (raw: unknown, key: string, max: number, required: boolean): string | null => {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim() && !required)) {
    if (required) throw new EpisodeRefusal(`Falta \`${key}\`.`);
    return null;
  }
  if (typeof raw !== 'string') throw new EpisodeRefusal(`\`${key}\` tiene que ser un texto.`);
  const clean = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!clean) throw new EpisodeRefusal(`Falta \`${key}\`.`);
  if (clean.length > max) throw new EpisodeRefusal(`\`${key}\` pasa de ${max} caracteres.`);
  return clean;
};

/** An audio's title as the agent may write it: its file's name, with or without .mp3 or .m4a. */
export const audioTitle = (name: string): string =>
  name
    .normalize('NFC')
    .replace(/\.(mp3|m4a)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

const SECTIONS_SHAPE = '`secciones` es un objeto con cada idioma y sus partes, en orden: {"es": [{"nombre": "La mesa", "tema": "Menos torneos", "inicio": 0}, {"nombre": "El envite", "inicio": 412.5}]}.';

/** An episode's parts by language, `inicio` in seconds of that language's audio; the first starts it. */
function readSections(raw: unknown, langs: string[]): Map<string, EpisodeSection[]> {
  const out = new Map<string, EpisodeSection[]>();
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new EpisodeRefusal(SECTIONS_SHAPE);
  for (const [lang, list] of Object.entries(raw)) {
    if (!langs.includes(lang)) throw new EpisodeRefusal(`\`secciones\` tiene «${lang}», y \`audios\` no.`);
    if (!Array.isArray(list) || !list.length) throw new EpisodeRefusal(SECTIONS_SHAPE);
    if (list.length > LIMITS.sections) throw new EpisodeRefusal(`Un audio lleva como mucho ${LIMITS.sections} secciones.`);
    const sections: EpisodeSection[] = [];
    for (const [i, item] of list.entries()) {
      const at = `secciones.${lang}[${i}]`;
      if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new EpisodeRefusal(SECTIONS_SHAPE);
      const s = item as Record<string, unknown>;
      const name = text(s.nombre, `${at}.nombre`, LIMITS.sectionName, true)!;
      const topic = text(s.tema, `${at}.tema`, LIMITS.sectionTopic, false);
      if (typeof s.inicio !== 'number' || !Number.isFinite(s.inicio) || s.inicio < 0 || s.inicio > 86_400) throw new EpisodeRefusal(`\`${at}.inicio\` son los segundos del audio en que empieza (412.5).`);
      const startMs = Math.round(s.inicio * 1000);
      if (i === 0 && startMs !== 0) throw new EpisodeRefusal(`\`${at}.inicio\` es 0: la primera sección empieza con el audio.`);
      if (i > 0 && startMs <= sections[i - 1]!.startMs) throw new EpisodeRefusal(`\`${at}.inicio\` va después del de la sección anterior.`);
      sections.push({ name, topic, startMs });
    }
    out.set(lang, sections);
  }
  return out;
}

/** The fields of an episode, checked; throws an EpisodeRefusal saying what to fix. */
export function readEpisodeFields(raw: unknown): EpisodeFields {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new EpisodeRefusal('El episodio es un objeto JSON con programa, titulo, fecha, resumen y audios.');
  const r = raw as Record<string, unknown>;
  const program = text(r.programa, 'programa', LIMITS.program, true)!;
  const title = text(r.titulo, 'titulo', LIMITS.title, true)!;
  const date = text(r.fecha, 'fecha', 10, true)!;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new EpisodeRefusal('`fecha` va como AAAA-MM-DD (2026-12-21).');
  }
  const summary = text(r.resumen, 'resumen', LIMITS.summary, true)!;
  const description = text(r.descripcion, 'descripcion', LIMITS.description, false);
  const script = text(r.guion, 'guion', LIMITS.script, false);
  const decision = text(r.decision, 'decision', 80, false)?.replace(/\.yaml$/, '') ?? null;
  if (decision !== null && !/^[a-z0-9][a-z0-9-]*$/.test(decision)) throw new EpisodeRefusal('`decision` es el nombre del fichero de por-decidir/, sin .yaml (productor-torneos-premios).');
  if (typeof r.audios !== 'object' || r.audios === null || Array.isArray(r.audios)) {
    throw new EpisodeRefusal('`audios` es un objeto con cada idioma y su audio: {"es": "La Mesa 2026-12-21 (ES)", "en": "La Mesa 2026-12-21 (EN)"}.');
  }
  const audios = Object.entries(r.audios as Record<string, unknown>).map(([lang, name]) => {
    if (!/^[a-z]{2}$/.test(lang)) throw new EpisodeRefusal(`«${lang}» no es un idioma: dos letras, como es o en.`);
    if (typeof name !== 'string' || !audioTitle(name)) throw new EpisodeRefusal(`El audio de «${lang}» es el nombre de su archivo.`);
    return { lang, title: audioTitle(name) };
  });
  if (!audios.length) throw new EpisodeRefusal('`audios` necesita al menos un audio.');
  if (audios.length > LIMITS.audios) throw new EpisodeRefusal(`Un episodio lleva como mucho ${LIMITS.audios} idiomas.`);
  const sections = readSections(r.secciones, audios.map((a) => a.lang));
  return { program, description, title, date, summary, audios: audios.map((a) => (sections.has(a.lang) ? { ...a, sections: sections.get(a.lang)! } : a)), script, decision };
}

/** What the agent's chat reads once an episode is in Escuchar. */
export const announcement = (f: EpisodeFields, created: boolean): string =>
  created
    ? `Nuevo episodio de «${f.program}»: «${f.title}». Está en Decisiones, en Escuchar.`
    : `He vuelto a publicar «${f.title}» en «${f.program}». Está en Decisiones, en Escuchar.`;

/** The programmes and episodes, and the agent's chat, with the service role. */
export interface EpisodeStore {
  publish(agent: ChatAgent, f: EpisodeFields, audios: EpisodeAudio[]): Promise<{ programId: string; episodeId: string; created: boolean }>;
  /** The newest audio the agent posted in its own chats under each title, by its title. */
  chatAudios(agent: ChatAgent, titles: string[]): Promise<Map<string, FoundAudio>>;
  /** One finished message of the agent in `threadId`. */
  announce(agent: ChatAgent, threadId: string, text: string): Promise<void>;
}

/** Pairs each language with its file, or names the ones missing. */
export function matchAudios(
  f: EpisodeFields,
  found: Map<string, FoundAudio>,
): { audios: EpisodeAudio[]; missing: string[] } {
  const audios: EpisodeAudio[] = [];
  const missing: string[] = [];
  for (const a of f.audios) {
    const file = found.get(a.title);
    if (file) audios.push({ lang: a.lang, path: file.path, mediaType: file.mediaType, ...(file.durationMs ? { durationMs: file.durationMs } : {}), ...(a.sections ? { sections: a.sections } : {}) });
    else missing.push(a.title);
  }
  return { audios, missing };
}

export function supabaseEpisodeStore(admin: Db, opts: { afterAgentWrite?: () => void } = {}): EpisodeStore {
  return {
    async publish(agent, f, audios) {
      const { data, error } = await admin.rpc('publish_episode', {
        target_agent: agent.id,
        program_name: f.program,
        program_description: f.description,
        episode_title: f.title,
        episode_date: f.date,
        episode_summary: f.summary,
        episode_audios: audios,
        episode_script: f.script,
        episode_decision: f.decision,
      });
      if (error) throw error;
      const out = rowAs<{ programId: string; episodeId: string; created: boolean }>()(data);
      if (!out) throw new Error('publish_episode gave nothing');
      return { programId: out.programId, episodeId: out.episodeId, created: out.created === true };
    },
    async chatAudios(agent, titles) {
      const found = new Map<string, FoundAudio>();
      if (!titles.length) return found;
      const { data: threads, error: te } = await admin.from('threads').select('id').eq('agent_id', agent.id).eq('org_id', agent.orgId);
      if (te) throw te;
      const ids = (threads ?? []).map((t) => t.id);
      if (!ids.length) return found;
      const { data, error } = await admin
        .from('messages')
        .select('parts, created_at')
        .in('thread_id', ids)
        .eq('author_agent', agent.id)
        .contains('parts', JSON.stringify([{ type: 'audio' }]))
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      const wanted = new Set(titles);
      for (const m of data ?? []) {
        for (const p of Array.isArray(m.parts) ? (m.parts as Record<string, unknown>[]) : []) {
          if (p.type !== 'audio' || typeof p.title !== 'string' || typeof p.path !== 'string') continue;
          const title = audioTitle(p.title);
          // Newest first: the first one seen under a title is the one meant.
          if (wanted.has(title) && !found.has(title)) {
            found.set(title, { path: p.path, mediaType: typeof p.mediaType === 'string' ? p.mediaType : 'audio/mpeg', durationMs: typeof p.durationMs === 'number' && p.durationMs > 0 ? p.durationMs : null });
          }
        }
      }
      return found;
    },
    async announce(agent, threadId, text) {
      const now = new Date().toISOString();
      const { error } = await admin.from('messages').insert({
        thread_id: threadId,
        org_id: agent.orgId,
        author_kind: 'agent',
        author_agent: agent.id,
        author_name: agent.name,
        parts: [{ type: 'text', text }],
        state: 'done',
        ping: 'informa',
        finished_at: now,
      });
      if (error) throw error;
      const { error: touched } = await admin.from('threads').update({ last_message_at: now }).eq('id', threadId);
      if (touched) log.error('engine.chat.thread.touch.failed', { threadId, error: touched });
      opts.afterAgentWrite?.();
    },
  };
}

// The chat's tool.

export const PUBLISH_EPISODE = 'publicar_episodio';

const SPEC: ToolSpec = {
  name: PUBLISH_EPISODE,
  description:
    'Publica un episodio de uno de tus programas en Escuchar (dentro de Decisiones), con audios que ya has dejado en tu chat. ' +
    'Si el programa no existe, lo crea con este episodio. Publicar otra vez el mismo programa, fecha y título lo sustituye.',
  input_schema: {
    type: 'object',
    properties: {
      programa: { type: 'string', description: 'El nombre del programa (La Mesa).' },
      descripcion: { type: 'string', description: 'Una línea sobre el programa, si quieres ponerla o cambiarla.' },
      titulo: { type: 'string', description: 'El título del episodio.' },
      fecha: { type: 'string', description: 'El día del episodio, AAAA-MM-DD.' },
      resumen: { type: 'string', description: 'Lo que cuenta, en una o dos frases cortas (unos 120 caracteres): se lee debajo del título en la lista de episodios, donde más de tres líneas se cortan.' },
      audios: {
        type: 'object',
        description: 'Cada idioma y el título del audio en tu chat, el primero el principal: {"es": "La Mesa 2026-12-21 (ES)"}.',
        additionalProperties: { type: 'string' },
      },
      secciones: {
        type: 'object',
        description:
          'Las partes de cada audio, por idioma y en orden, para verlas y saltar entre ellas: {"es": [{"nombre": "La mesa", "tema": "Menos torneos esta semana", "inicio": 0}, {"nombre": "El envite", "tema": "Quién escribe a los organizadores", "inicio": 412.5}]}. ' +
          '`nombre` es el fijo de esa parte, igual en cada episodio (hasta 40 caracteres); `tema`, de qué va esta vez, en pocas palabras (hasta 50) y en el idioma del audio; `inicio`, el segundo del audio en que empieza, el primero 0. Pon solo tiempos medidos, nunca a ojo.',
        additionalProperties: {
          type: 'array',
          items: {
            type: 'object',
            properties: { nombre: { type: 'string' }, tema: { type: 'string' }, inicio: { type: 'number' } },
            required: ['nombre', 'inicio'],
          },
        },
      },
      guion: { type: 'string', description: 'La ruta del guion en el registro, si la hay.' },
      decision: { type: 'string', description: 'La decisión que pide al final: su fichero de por-decidir/, sin .yaml.' },
    },
    required: ['programa', 'titulo', 'fecha', 'resumen', 'audios'],
  },
};

/** What an agent reads in its system prompt about publishing. */
export const episodeLines = (): string[] => [
  `Si haces un programa de audio, publica cada episodio con ${PUBLISH_EPISODE}: así sale en Escuchar, dentro de Decisiones, con su lista de episodios, y no como un audio suelto.`,
];

/** The tool of one agent. */
export function episodeTools(store: EpisodeStore, agent: ChatAgent): AgentTools {
  const run = async (input: unknown): Promise<string> => {
    const f = readEpisodeFields(input);
    const { audios, missing } = matchAudios(f, await store.chatAudios(agent, f.audios.map((a) => a.title)));
    if (missing.length) throw new EpisodeRefusal(`No encuentro en tu chat ${missing.map((t) => `«${t}»`).join(', ')}: usa el título que tiene el audio en tu chat.`);
    const { created } = await store.publish(agent, f, audios);
    return created ? `Publicado: «${f.title}» en «${f.program}». Ya está en Decisiones, en Escuchar.` : `Sustituido: «${f.title}» en «${f.program}».`;
  };
  return {
    specs: [SPEC],
    accounts: [],
    stepFor: () => step('Publicando un episodio', 'files'),
    // Only Ghostaff changes: no approval card, as its trays.
    writes: (name) => name !== PUBLISH_EPISODE,
    actionFor: () => 'Publicar un episodio',
    async run(name, input) {
      if (name !== PUBLISH_EPISODE) return { content: `No existe la herramienta ${name}.`, isError: true };
      try {
        return { content: await run(input), isError: false };
      } catch (e) {
        if (e instanceof EpisodeRefusal) return { content: e.message, isError: true };
        log.error('engine.episodes.tool.failed', { error: e });
        return { content: 'No he podido publicar el episodio ahora. Dilo tal cual y no digas que está publicado.', isError: true };
      }
    },
  };
}
