// The sources of an answer from the record (docs/plans/ongoing/agent-memory.md, decision 17, «Pregunta»): when an
// agent answers from the organisation's record, it calls `citar_fuentes` with the files the answer comes from, and
// says what the record doesn't hold when it doesn't hold the answer. The reply's writer (chat.ts) checks each path
// against the record's copy (`record_files`), drops what isn't there, and puts the rest under its text as a
// `sources` part the app opens file by file. A tool, like `dibujar` (messageBlocks.ts), rather than paths parsed out
// of its prose: the call is checked whole, and a wrong path comes back to the model while it is still writing.
//
// Each cited answer to a person is also kept in `record_questions`, so the main agent can later see what people
// asked and what the record didn't hold (decision 18, «Lo que aún no sabe»).

import { MESSAGE_SOURCES, type SourcesPart } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { log } from './log';
import { cleanPath, type RecordReader, RecordRefusal } from './recordTools';
import { type AgentTools, step, type ToolOutcome, type ToolSpec } from './tools';

export const SOURCES_TOOL = 'citar_fuentes';

/** The longest «what the record doesn't hold» kept. */
export const MISSING_MAX = 300;

const fail = (content: string): ToolOutcome => ({ content, isError: true });

export function sourcesToolSpec(): ToolSpec {
  return {
    name: SOURCES_TOOL,
    description:
      `Pone debajo de tu mensaje los ficheros del registro de los que sale tu respuesta, hasta ${MESSAGE_SOURCES}, para que quien pregunta los abra. ` +
      'Solo ficheros que has leído o encontrado en este turno, con su ruta tal cual (por ejemplo `contabilidad/2026.beancount`; una nota de la memoria de la empresa está en `memoria/empresa/`). ' +
      'Si el registro no tiene la respuesta, o solo una parte, di en `falta` qué no está, en una frase. Una vez por mensaje.',
    input_schema: {
      type: 'object',
      properties: {
        archivos: { type: 'array', items: { type: 'string' }, description: `Las rutas, de 0 a ${MESSAGE_SOURCES}.` },
        falta: { type: 'string', description: 'Lo que el registro no tiene para contestar, en una frase; vacío si lo tiene todo.' },
      },
    },
  };
}

/** The tool for an agent's set of tools. It only works inside a reply, which intercepts it (chat.ts). */
export const SOURCES_TOOLS: AgentTools = {
  specs: [sourcesToolSpec()],
  accounts: [],
  accountProviders: [],
  stepFor: () => step('Citando las fuentes', 'files'),
  writes: () => false,
  actionFor: (name) => name,
  run: async () => fail('Las fuentes solo se citan en un mensaje de una conversación.'),
};

/** What an agent reading the record is told about citing it. */
export const SOURCES_LINE =
  `Cuando contestes con lo que dice el registro, llama a ${SOURCES_TOOL} con los ficheros de los que sale la respuesta: salen debajo de tu mensaje y se abren. ` +
  `Si el registro no lo tiene, dilo claro en tu texto («No lo tengo en el registro») y llama a ${SOURCES_TOOL} con lo que falta en \`falta\`; nunca lo inventes.`;

/**
 * One `citar_fuentes` call as a part of the message, each path checked in the organisation's copy; `already` is the
 * message's sources, if it has them. A path the copy doesn't hold is dropped, and the model is told which.
 */
export async function citeSources(
  reader: Pick<RecordReader, 'existing'>,
  orgId: string,
  input: unknown,
  already: SourcesPart | undefined,
): Promise<{ part?: SourcesPart; outcome: ToolOutcome }> {
  if (already) return { outcome: fail('Ya hay fuentes en este mensaje: una vez por mensaje, con todos los ficheros juntos.') };
  const raw = typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as { archivos?: unknown; falta?: unknown }) : {};
  if (raw.archivos !== undefined && !Array.isArray(raw.archivos)) return { outcome: fail('`archivos` es una lista de rutas.') };
  if (raw.falta !== undefined && raw.falta !== null && typeof raw.falta !== 'string') return { outcome: fail('`falta` es un texto.') };
  const given = (raw.archivos ?? []) as unknown[];
  if (given.length > MESSAGE_SOURCES) return { outcome: fail(`Como mucho ${MESSAGE_SOURCES} ficheros: quédate con los que más cuenten.`) };
  let paths: string[];
  try {
    paths = [...new Set(given.map((p) => cleanPath(p, 'archivos')).filter((p): p is string => p !== null))];
  } catch (e) {
    if (e instanceof RecordRefusal) return { outcome: fail(e.message) };
    throw e;
  }
  // Cut by characters, never inside one: the database counts them the same way.
  const missing = typeof raw.falta === 'string' ? [...raw.falta.trim().replace(/\s+/g, ' ')].slice(0, MISSING_MAX).join('').trim() : '';
  if (!paths.length && !missing) return { outcome: fail('Pasa `archivos` con al menos una ruta, o `falta` con lo que el registro no tiene.') };
  let held: Set<string>;
  try {
    held = new Set(paths.length ? await reader.existing(orgId, paths) : []);
  } catch (e) {
    log.error('engine.record.sources.check.failed', { error: e });
    return { outcome: fail('No he podido comprobar las fuentes ahora. Di de qué ficheros sale en tu texto.') };
  }
  const kept = paths.filter((p) => held.has(p));
  const dropped = paths.filter((p) => !held.has(p));
  if (!kept.length && !missing) {
    return { outcome: fail(`Ninguna de esas rutas está en el registro (${dropped.join(', ')}). Búscalas con buscar_en_registro y vuelve a llamarme con las de verdad.`) };
  }
  const part: SourcesPart = { type: 'sources', paths: kept, ...(missing ? { missing } : {}) };
  const said = [
    kept.length ? `Fuentes debajo de tu mensaje: ${kept.join(', ')}.` : 'Debajo de tu mensaje sale que el registro no lo tiene.',
    dropped.length ? `No están en el registro, y no salen: ${dropped.join(', ')}. No las cites en tu texto.` : '',
  ];
  return { part, outcome: { content: said.filter(Boolean).join(' '), isError: false } };
}

/** One answer to a person with its sources, as `record_questions` keeps it. */
export interface RecordQuestion {
  orgId: string;
  agentId: string;
  replyId: string;
  /** The person's message it answers, when there is one. */
  askedId: string | null;
  askedBy: string | null;
  sources: string[];
  missing: string | null;
}

/** Where cited answers are kept, with the service role. */
export interface QuestionStore {
  record(q: RecordQuestion): Promise<void>;
}

export function supabaseQuestionStore(db: SupabaseClient): QuestionStore {
  return {
    async record(q) {
      const { error } = await db.from('record_questions').upsert(
        {
          org_id: q.orgId,
          agent_id: q.agentId,
          reply_id: q.replyId,
          asked_id: q.askedId,
          asked_by: q.askedBy,
          sources: q.sources,
          missing: q.missing,
        },
        { onConflict: 'reply_id' },
      );
      if (error) throw error;
    },
  };
}
