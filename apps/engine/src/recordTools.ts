// The chat hand's tools over the organisation's record (docs/plans/ongoing/every-agent-answers-in-chat.md,
// «The chat hand's tools», PR 3): `listar_registro`, `leer_registro` and `buscar_en_registro`, read only,
// over the engine's copy of the record (`record_files`, recordFiles.ts). A chat turn reads the record's
// files without a clone or a container: a question a run took a minute to answer takes a few seconds.
//
// They read what a run of the agent can read, the whole record, since every run clones it whole. Writing
// the record from chat stays the memory tools' (memory.ts); anything else, or a file the copy keeps
// without text (a binary, or over 1 MB), is deep work (`trabajar_a_fondo`, delegation.ts).

import { madridDay } from './memory';
import { type AgentTools, step, type ToolSpec, WORKING } from './tools';
import { log } from './log';

/** A direct entry of a folder of the copy: a file, or a subfolder with what it holds however deep. */
export interface RecordEntry {
  name: string;
  folder: boolean;
  /** 1 for a file; for a folder, the files under it. */
  files: number;
  /** Bytes: the file's, or the sum of the folder's. */
  size: number;
  updatedAt: string;
  /** False for a file the copy keeps without its text, and a folder holding one. */
  hasText: boolean;
}

/** The copy, read for one organisation with the service role. */
export interface RecordReader {
  /** A folder's direct contents (`folder` empty for the root, or ending in `/`), folders first, `max` at most. */
  listFolder(orgId: string, folder: string, max: number): Promise<RecordEntry[]>;
  /** A file; null when the copy has no such file. */
  readFile(orgId: string, path: string): Promise<{ content: string | null; size: number; updatedAt: string } | null>;
  /** The lines containing `needle` literally, in any case, under `folder`, by path and line, `max` at most. */
  search(orgId: string, needle: string, folder: string, max: number): Promise<Array<{ path: string; lineNo: number; line: string }>>;
  /** Which of `paths` the copy holds as files of this organisation (recordSources.ts checks an answer's sources with it). */
  existing(orgId: string, paths: string[]): Promise<string[]>;
}

export const LIST_TOOL = 'listar_registro';
export const READ_TOOL = 'leer_registro';
export const SEARCH_TOOL = 'buscar_en_registro';

/** The most entries a listing shows. */
const LIST_MAX = 300;
/** The most lines a search returns. */
const SEARCH_MAX = 60;
/** The most characters of a file one read returns (about 8K tokens); past it, where to read on. */
export const READ_BUDGET = 30_000;

const SPECS: ToolSpec[] = [
  {
    name: LIST_TOOL,
    description:
      'Lista una carpeta del registro de la organización (sus ficheros, como están en git): sus subcarpetas con cuántos ficheros tienen, y sus ficheros con tamaño y fecha. ' +
      'Sin `carpeta`, la raíz. Un nivel cada vez.',
    input_schema: { type: 'object', properties: { carpeta: { type: 'string', description: 'Por ejemplo `contabilidad` o `agentes/finanzas`; vacío para la raíz.' } } },
  },
  {
    name: READ_TOOL,
    description:
      'Lee un fichero de texto del registro. Si es largo, lee hasta donde cabe y te dice en qué línea seguir; con `desde` y `hasta` lees solo esas líneas (por ejemplo, las que te dio buscar_en_registro). ' +
      'Antes de leer entero un fichero grande, busca en él.',
    input_schema: {
      type: 'object',
      properties: {
        ruta: { type: 'string', description: 'La ruta del fichero, por ejemplo `contabilidad/2026.beancount`.' },
        desde: { type: 'integer', description: 'La primera línea que leer, contando desde 1.' },
        hasta: { type: 'integer', description: 'La última línea que leer.' },
      },
      required: ['ruta'],
    },
  },
  {
    name: SEARCH_TOOL,
    description:
      'Busca un texto en los ficheros del registro, sin distinguir mayúsculas, tal cual (sin comodines): devuelve cada línea que lo contiene con su fichero y número de línea. ' +
      'Usa un texto corto y concreto (un nombre, una cuenta, una fecha como 2026-11) y, si sabes dónde está, una `carpeta`.',
    input_schema: {
      type: 'object',
      properties: {
        texto: { type: 'string', description: 'Lo que buscar, dos caracteres o más.' },
        carpeta: { type: 'string', description: 'Solo dentro de esta carpeta; vacío para todo el registro.' },
      },
      required: ['texto'],
    },
  },
];

const STEPS: Record<string, string> = {
  [LIST_TOOL]: 'Mirando el registro',
  [READ_TOOL]: 'Leyendo el registro',
  [SEARCH_TOOL]: 'Buscando en el registro',
};

/** A failure the model hears, in words it can act on. */
export class RecordRefusal extends Error {}

/** A path the model gave, as the copy keeps it: no leading or trailing slash, never climbing out. Null for the root. */
export function cleanPath(raw: unknown, key: string): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw new RecordRefusal(`\`${key}\` es un texto.`);
  const parts = raw.trim().replace(/\\/g, '/').split('/').filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) throw new RecordRefusal('Las rutas son dentro del registro, sin `..`.');
  return parts.length ? parts.join('/') : null;
}

/** A folder as the copy's functions take it: empty for the root, else ending in `/`. */
const folderOf = (raw: unknown) => {
  const p = cleanPath(raw, 'carpeta');
  return p === null ? '' : `${p}/`;
};

/** Bytes for a person: 820 B, 12 KB, 1,2 MB. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}

const lineArg = (input: Record<string, unknown>, key: string): number | null => {
  const v = input[key];
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) throw new RecordRefusal(`\`${key}\` es un número de línea, 1 o más.`);
  return n;
};

/**
 * Lines `from`..`to` of a text (1-based, inclusive), cut at `budget` characters on a line's end: what
 * fits, and the last line given. A first line longer than the budget is cut inside it.
 */
export function cutLines(text: string, from: number, to: number | null, budget = READ_BUDGET): { text: string; first: number; last: number; total: number; cutInLine: boolean } {
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
  const total = lines.length;
  const end = Math.min(to ?? total, total);
  const out: string[] = [];
  let used = 0;
  for (let i = from; i <= end; i++) {
    const line = lines[i - 1]!;
    if (out.length && used + line.length + 1 > budget) break;
    if (!out.length && line.length > budget) return { text: line.slice(0, budget), first: from, last: i, total, cutInLine: true };
    out.push(line);
    used += line.length + 1;
  }
  return { text: out.join('\n'), first: from, last: from + out.length - 1, total, cutInLine: false };
}

/**
 * The record tools of one agent's turn in one organisation. `deep` says whether it has `trabajar_a_fondo`,
 * for what the copy cannot give.
 */
export function recordTools(reader: RecordReader, ctx: { orgId: string; deep: boolean }): AgentTools {
  const names = new Set(SPECS.map((s) => s.name));
  const noText = ctx.deep
    ? 'La copia del registro que lees desde el chat no tiene su texto (es binario o pasa de 1 MB): para verlo, usa trabajar_a_fondo.'
    : 'La copia del registro que lees desde el chat no tiene su texto (es binario o pasa de 1 MB): desde aquí no se puede leer.';

  const run = async (name: string, input: Record<string, unknown>): Promise<string> => {
    switch (name) {
      case LIST_TOOL: {
        const folder = folderOf(input.carpeta);
        const entries = await reader.listFolder(ctx.orgId, folder, LIST_MAX + 1);
        if (!entries.length) {
          return folder
            ? `No hay nada en \`${folder}\`. Mira la carpeta de arriba con ${LIST_TOOL}, o busca con ${SEARCH_TOOL}.`
            : 'El registro está vacío, o todavía no se ha copiado.';
        }
        const shown = entries.slice(0, LIST_MAX);
        const lines = shown.map((e) =>
          e.folder
            ? `- ${folder}${e.name}/ (${e.files} fichero${e.files === 1 ? '' : 's'}, ${sizeOf(e.size)}, el último cambio el ${madridDay(e.updatedAt)})`
            : `- ${folder}${e.name} (${sizeOf(e.size)}, cambiado el ${madridDay(e.updatedAt)})${e.hasText ? '' : ', sin texto en la copia'}`,
        );
        return [
          `${folder ? `\`${folder}\`` : 'La raíz del registro'}:`,
          ...lines,
          ...(entries.length > LIST_MAX ? [`Y hay más que no caben aquí: busca con ${SEARCH_TOOL} en esta carpeta.`] : []),
        ].join('\n');
      }
      case READ_TOOL: {
        const path = cleanPath(input.ruta, 'ruta');
        if (path === null) throw new RecordRefusal(`Falta \`ruta\`: la de un fichero. Para ver una carpeta, usa ${LIST_TOOL}.`);
        const from = lineArg(input, 'desde') ?? 1;
        const to = lineArg(input, 'hasta');
        if (to !== null && to < from) throw new RecordRefusal('`hasta` no puede ser menor que `desde`.');
        const file = await reader.readFile(ctx.orgId, path);
        if (!file) return `No existe el fichero \`${path}\` en el registro. Si es una carpeta, míralo con ${LIST_TOOL}; si no sabes dónde está, busca con ${SEARCH_TOOL}.`;
        const about = `${sizeOf(file.size)}, cambiado el ${madridDay(file.updatedAt)}`;
        if (file.content === null) return `\`${path}\` (${about}). ${noText}`;
        const cut = cutLines(file.content, from, to);
        if (from > cut.total) return `\`${path}\` tiene ${cut.total} línea${cut.total === 1 ? '' : 's'}: no hay línea ${from}.`;
        const whole = cut.first === 1 && cut.last === cut.total && !cut.cutInLine;
        const head = whole ? `\`${path}\` (${about}), entero:` : `\`${path}\` (${about}), líneas ${cut.first}–${cut.last} de ${cut.total}:`;
        const tail = cut.cutInLine
          ? `\n…(la línea ${cut.last} sigue y no cabe: busca en ella con ${SEARCH_TOOL})`
          : cut.last < Math.min(to ?? cut.total, cut.total)
            ? `\n…(sigue en la línea ${cut.last + 1}: léela con desde=${cut.last + 1})`
            : '';
        return `${head}\n${cut.text}${tail}`;
      }
      case SEARCH_TOOL: {
        const needle = typeof input.texto === 'string' ? input.texto.trim() : '';
        if (needle.length < 2) throw new RecordRefusal('Dame un `texto` de dos caracteres o más.');
        const folder = folderOf(input.carpeta);
        const found = await reader.search(ctx.orgId, needle, folder, SEARCH_MAX + 1);
        const where = folder ? `en \`${folder}\`` : 'en el registro';
        if (!found.length) return `Nada ${where} con «${needle}». Prueba con otro texto, más corto, o mira las carpetas con ${LIST_TOOL}.`;
        return [
          `${Math.min(found.length, SEARCH_MAX)} línea${found.length === 1 ? '' : 's'} ${where} con «${needle}» (fichero:línea):`,
          ...found.slice(0, SEARCH_MAX).map((f) => `${f.path}:${f.lineNo}: ${f.line.trim()}`),
          ...(found.length > SEARCH_MAX ? ['Y hay más: afina el texto o la carpeta.'] : []),
        ].join('\n');
      }
      default:
        throw new RecordRefusal(`No existe la herramienta ${name}.`);
    }
  };

  return {
    specs: SPECS,
    accounts: [],
    stepFor: (name) => step(STEPS[name] ?? WORKING.text, 'files'),
    // Read only: nothing changes, so no approval card.
    writes: (name) => !names.has(name),
    actionFor: (name) => STEPS[name] ?? name,
    async run(name, input) {
      if (!names.has(name)) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      try {
        return { content: await run(name, input as Record<string, unknown>), isError: false };
      } catch (e) {
        if (e instanceof RecordRefusal) return { content: e.message, isError: true };
        log.error('engine.record.tool.failed', { tool: name, error: e });
        return { content: 'No he podido leer el registro ahora. Dilo tal cual y no supongas lo que dice.', isError: true };
      }
    },
  };
}
