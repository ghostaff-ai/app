// «Lo que aún no sabe» (docs/plans/ongoing/agent-memory.md, decision 18): the main agent keeps the list of the key
// things its organisation's team should know (packages/shared/src/record/keyKnowledge.ts), and the app draws the
// ring «Sabe X de Y cosas clave» from it. No fixed checklist: the main agent picks the items, from what the
// organisation does and from what people asked that the record didn't hold, and keeps them current.
//
// It writes the list whole with `guardar_claves`, one commit on the record like any memory write (memory.ts
// commitMemory), so the file is always in the shape the app reads; the memory's own tools refuse to edit it. A known
// thing names the record's files that cover it, each checked in the record's copy as an answer's sources are
// (recordSources.ts). When: after a question it couldn't answer from the record, and in its weekly review of the
// team, which reads what people asked this week that the record didn't hold (teamReview.ts).

import {
  KEY_CHANGE_MAX,
  KEY_FILES_MAX,
  KEY_ITEMS_MAX,
  KEY_KNOWLEDGE_FILE,
  KEY_REASON_MAX,
  KEY_TITLE_MAX,
  type KeyItem,
  oneLine,
  writeKeyKnowledge,
} from '@ghostaff/shared/record';
import { MAX_MEMORY_CHARS } from '@ghostaff/shared';
import { log } from './log';
import { commitMemory, COMPANY_STORE, type MemoryDeps } from './memory';
import { cleanPath, type RecordReader, RecordRefusal } from './recordTools';
import type { RecordRepo } from './recordSync';
import { type AgentTools, step, type ToolOutcome, type ToolSpec } from './tools';

export const KEYS_TOOL = 'guardar_claves';

const fail = (content: string): ToolOutcome => ({ content, isError: true });

/** YYYY-MM-DD in Madrid. */
const madridDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

export function keysToolSpec(): ToolSpec {
  return {
    name: KEYS_TOOL,
    description:
      `Guarda entera la lista de lo que hay que saber de la organización (${KEY_KNOWLEDGE_FILE} en la memoria de la empresa): las cosas clave que el equipo necesita saber para trabajar bien, de 3 a ${KEY_ITEMS_MAX}, ` +
      'cada una con por qué importa y si ya la sabe (con los ficheros del registro que la cubren) o aún falta. La lista la eliges tú según lo que hace la organización y lo que la gente pregunta, no es una plantilla. ' +
      'Sustituye la anterior: pasa siempre todas las cosas, también las que no cambian.',
    input_schema: {
      type: 'object',
      properties: {
        claves: {
          type: 'array',
          description: `De 1 a ${KEY_ITEMS_MAX}.`,
          items: {
            type: 'object',
            properties: {
              titulo: { type: 'string', description: `Corto, como lo diría una persona del equipo («Cómo facturáis»), ${KEY_TITLE_MAX} caracteres como mucho.` },
              por_que: { type: 'string', description: `Por qué lo necesita el equipo, en una frase de ${KEY_REASON_MAX} caracteres como mucho.` },
              sabe: { type: 'boolean', description: 'true si el registro ya lo cubre; false si aún falta.' },
              archivos: { type: 'array', items: { type: 'string' }, description: `Si sabe: de 1 a ${KEY_FILES_MAX} rutas del registro que lo cubren, tal cual. Si falta: vacío.` },
            },
            required: ['titulo', 'por_que', 'sabe'],
          },
        },
        cambio: { type: 'string', description: 'Qué has cambiado y por qué, en una frase («Añadí “Cómo facturáis” al ver facturas en el correo»).' },
      },
      required: ['claves', 'cambio'],
    },
  };
}

/** What the main agent is told of the list. */
export const KEYS_LINES = [
  `Llevas la lista de lo que hay que saber de la organización (${KEY_KNOWLEDGE_FILE}, en la memoria de la empresa): las cosas clave que tu equipo necesita saber, y cuáles el registro aún no tiene. La gente la ve en Cerebro como «Sabe X de Y cosas clave». Se cambia solo con ${KEYS_TOOL}.`,
  `Si no existe todavía y ya sabes a qué se dedica la organización, hazla. Cuando no puedas contestar algo con el registro y sea algo que el equipo debería saber, añádelo como pendiente; cuando aprendas algo que estaba pendiente, márcalo como sabido con sus ficheros. Solo cosas que importan para trabajar, no curiosidades.`,
];

interface RawItem {
  titulo?: unknown;
  por_que?: unknown;
  sabe?: unknown;
  archivos?: unknown;
}

/** The list as the call gives it, each field checked; a refusal says what to fix. */
function itemsOf(input: unknown): { items: Array<KeyItem & { given: string[] }>; change: string } {
  const raw = typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as { claves?: unknown; cambio?: unknown }) : {};
  if (!Array.isArray(raw.claves) || raw.claves.length === 0) throw new RecordRefusal('`claves` es una lista con al menos una cosa.');
  if (raw.claves.length > KEY_ITEMS_MAX) throw new RecordRefusal(`Como mucho ${KEY_ITEMS_MAX} cosas: quédate con las que más importan.`);
  if (typeof raw.cambio !== 'string' || !raw.cambio.trim()) throw new RecordRefusal('Di en `cambio` qué has cambiado, en una frase.');
  const seen = new Set<string>();
  const items = raw.claves.map((c: RawItem, n) => {
    const at = `La cosa ${n + 1}`;
    if (typeof c !== 'object' || c === null) throw new RecordRefusal(`${at} no es un objeto.`);
    if (typeof c.titulo !== 'string' || !oneLine(c.titulo, KEY_TITLE_MAX)) throw new RecordRefusal(`${at} no tiene \`titulo\`.`);
    const title = oneLine(c.titulo, KEY_TITLE_MAX);
    const key = title.toLocaleLowerCase('es');
    if (seen.has(key)) throw new RecordRefusal(`«${title}» está dos veces: júntalas.`);
    seen.add(key);
    if (typeof c.por_que !== 'string' || !oneLine(c.por_que, KEY_REASON_MAX)) throw new RecordRefusal(`«${title}» no tiene \`por_que\`.`);
    if (typeof c.sabe !== 'boolean') throw new RecordRefusal(`«${title}»: \`sabe\` es true o false.`);
    if (c.archivos !== undefined && c.archivos !== null && !Array.isArray(c.archivos)) throw new RecordRefusal(`«${title}»: \`archivos\` es una lista de rutas.`);
    const given = [...new Set(((c.archivos ?? []) as unknown[]).map((p) => cleanPath(p, 'archivos')).filter((p): p is string => p !== null))];
    if (c.sabe && !given.length) throw new RecordRefusal(`«${title}» dice que lo sabe: pasa en \`archivos\` los ficheros del registro que lo cubren, o márcalo como pendiente.`);
    if (given.length > KEY_FILES_MAX) throw new RecordRefusal(`«${title}»: como mucho ${KEY_FILES_MAX} ficheros.`);
    return { title, reason: oneLine(c.por_que, KEY_REASON_MAX), known: c.sabe, files: c.sabe ? given : [], given: c.sabe ? given : [] };
  });
  return { items, change: oneLine(raw.cambio, KEY_CHANGE_MAX) };
}

/** The main agent's tool to keep the list, in one organisation. */
export function keyKnowledgeTools(
  deps: Pick<MemoryDeps, 'store' | 'now'>,
  repo: RecordRepo,
  reader: Pick<RecordReader, 'existing'>,
  ctx: { orgId: string; agentName: string },
): AgentTools {
  const run = async (input: unknown): Promise<ToolOutcome> => {
    let parsed: ReturnType<typeof itemsOf>;
    try {
      parsed = itemsOf(input);
    } catch (e) {
      if (e instanceof RecordRefusal) return fail(e.message);
      throw e;
    }
    const wanted = [...new Set(parsed.items.flatMap((i) => i.given))];
    const held = new Set(wanted.length ? await reader.existing(ctx.orgId, wanted) : []);
    const absent = wanted.filter((p) => !held.has(p));
    if (absent.length) return fail(`Estos ficheros no están en el registro: ${absent.join(', ')}. Búscalos con buscar_en_registro y pasa las rutas de verdad, o marca esa cosa como pendiente.`);
    const now = (deps.now ?? (() => new Date()))();
    const text = writeKeyKnowledge({ reviewedOn: madridDate(now), lastChange: parsed.change, items: parsed.items.map(({ given: _, ...i }) => i) });
    if (text.length > MAX_MEMORY_CHARS) return fail(`La lista quedaría en ${text.length} caracteres y el máximo es ${MAX_MEMORY_CHARS}: acorta los motivos, cita menos ficheros o quita lo que menos importa.`);
    const saved = await commitMemory(deps, repo, { orgId: ctx.orgId, place: COMPANY_STORE }, KEY_KNOWLEDGE_FILE, () => text, {
      message: `memoria: lo que hay que saber (${ctx.agentName})`,
      by: ctx.agentName,
    });
    if (!saved) return fail('El registro ha cambiado mientras guardaba; inténtalo otra vez.');
    const known = parsed.items.filter((i) => i.known).length;
    return { content: `Guardada la lista: sabe ${known} de ${parsed.items.length} cosas clave.`, isError: false };
  };
  return {
    specs: [keysToolSpec()],
    accounts: [],
    stepFor: () => step('Repasando lo que hay que saber', 'memory'),
    // Nothing outside Ghostaff changes, as with any memory write: no approval card.
    writes: () => false,
    actionFor: (name) => name,
    async run(name, input) {
      if (name !== KEYS_TOOL) return fail(`No existe la herramienta ${name}.`);
      try {
        return await run(input);
      } catch (e) {
        log.error('engine.memory.keys.failed', { error: e });
        return fail('No he podido guardar la lista ahora. Dilo tal cual y no digas que está guardada.');
      }
    },
  };
}
