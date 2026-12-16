// The long jobs' loop of Ghostaff's own harness (docs/decisions/own-harness.md): one job from its prompt to its
// last word, on any maker's model (packages/harness). It takes Claude Code's place in the runner, so it says what
// happens in Claude Code's own stream-json: the runner, the transcript and `ghostaff leer` read both alike.

import { type Answer, AiFailure, type Conversation, failureKind, type Maker, type ToolResult } from '@ghostaff/harness';
import { addTokens, NO_TOKENS, type TokenUsage } from '@ghostaff/shared';
import type { JobTools } from './tools';

/** A conversation as it is kept between two processes of one run (session.ts). */
export interface Session {
  id: string;
  model: string;
  /** The first thing the job was asked, told again when the conversation is summarised. */
  prompt: string;
  saved: unknown[];
}

export interface Job {
  maker: Maker;
  system: string;
  /** What to do now: the job, or what it carries on with when there is a `session`. */
  prompt: string;
  tools: JobTools;
  maxTurns: number;
  /** An earlier conversation of this job to carry on. */
  session?: Session | null;
  sessionId: string;
  cwd: string;
  /** One event of the stream, as Claude Code would write it. */
  emit(event: Record<string, unknown>): void;
  save(session: Session): void;
  signal?: AbortSignal;
  /** The most tokens the conversation may reach before it is summarised. */
  contextLimit?: number;
  wait?(ms: number): Promise<void>;
}

/** Well under the 200,000 tokens of the smallest model agents run on: one more round, with its results, still fits. */
export const CONTEXT_LIMIT = 140_000;
/** How long to wait before asking again after the maker failed for a reason of its own; past the last, the job ends. */
export const RETRY_MS = [2_000, 10_000, 30_000, 60_000];
/** Answers cut for length one after another before the job ends: it is not getting anywhere. */
const MAX_CUTS = 3;

const CUT = 'Tu respuesta se ha cortado por larga y lo que ibas a hacer no se ha hecho. Sigue desde donde estabas, en pasos más pequeños.';
const SUMMARISE = `La conversación se está haciendo demasiado larga y va a empezar de nuevo con lo que escribas ahora. No uses ninguna herramienta. Escribe, para ti, todo lo que necesitas para seguir sin repetir trabajo: qué has hecho, qué has comprobado y con qué resultado, qué ficheros, ramas, enlaces e identificadores exactos importan, qué te dijeron que no hicieras y qué falta por hacer, en orden.`;
const carriedOn = (prompt: string, summary: string) =>
  `${prompt}\n\n---\n\nYa llevas parte de este trabajo hecho. La conversación era demasiado larga y sigue desde estas notas tuyas:\n\n${summary}`;

const usageFor = (t: TokenUsage) => ({ input_tokens: t.input, output_tokens: t.output, cache_read_input_tokens: t.cacheRead, cache_creation_input_tokens: t.cacheWrite });
const sizeOf = (t: TokenUsage) => t.input + t.output + t.cacheRead + t.cacheWrite;
const statusOf = (e: unknown): number | undefined => {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
};

/** Whether asking again may work: the maker is busy or failed, or the connection did; never what it refuses. */
function passing(e: unknown): boolean {
  if (failureKind(e) === 'limited') return true;
  if (e instanceof AiFailure) return e.kind === 'failed';
  const status = statusOf(e);
  return status !== undefined ? status >= 500 : e instanceof Error && /connection|network|socket|terminated|timeout|fetch failed/i.test(`${e.name} ${e.message}`);
}

/** The HTTP status the runner reads to tell a limit (429) or a refused account (401) from a failed job. */
function apiStatus(e: unknown): number | undefined {
  const kind = failureKind(e);
  if (kind === 'limited') return 429;
  if (kind === 'refused') return 401;
  return statusOf(e);
}

/** Runs the job; true when it finished. The last event is always a `result`. */
export async function runJob(job: Job): Promise<boolean> {
  const { maker, system, tools, emit, signal } = job;
  const limit = job.contextLimit ?? CONTEXT_LIMIT;
  const wait = job.wait ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const first = job.session?.prompt ?? job.prompt;
  const common = { session_id: job.sessionId };
  const start = (content: string, saved?: unknown[]) => maker.start({ system, tools: tools.specs, messages: [{ role: 'user', content }], ...(saved ? { saved } : {}) });

  let conversation = start(job.prompt, job.session?.saved);
  let used = NO_TOKENS;
  let turns = 0;
  let cuts = 0;
  let said = '';

  const result = (subtype: string, more: Record<string, unknown>) => {
    job.save({ id: job.sessionId, model: maker.model, prompt: first, saved: conversation.saved() });
    emit({ type: 'result', subtype, num_turns: turns, usage: usageFor(used), ...common, ...more });
  };

  /** One answer, asked again while the maker's failure may pass. */
  const ask = async (c: Conversation): Promise<{ answer: Answer; text: string }> => {
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      let text = '';
      let spent = NO_TOKENS;
      try {
        const answer = await c.ask({ onText: (t) => (text += t), onSpent: (t) => (spent = t), ...(signal ? { signal } : {}) });
        used = addTokens(used, answer.tokens);
        return { answer, text };
      } catch (e) {
        used = addTokens(used, spent);
        const ms = RETRY_MS[attempt];
        if (signal?.aborted || ms === undefined || !passing(e)) throw e;
        emit({ type: 'system', subtype: 'api_retry', attempt: attempt + 1, error_status: apiStatus(e) ?? null, ...common });
        await wait(ms);
      }
    }
  };

  emit({ type: 'system', subtype: 'init', cwd: job.cwd, model: maker.model, tools: tools.specs.map((t) => t.name), harness: 'ghostaff', ...common });
  try {
    for (;;) {
      const { answer, text } = await ask(conversation);
      turns++;
      said = text.trim() || said;
      const content = [
        ...(text ? [{ type: 'text', text }] : []),
        ...answer.calls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input })),
      ];
      emit({ type: 'assistant', message: { role: 'assistant', model: maker.model, content, usage: usageFor(answer.tokens) }, ...common });

      if (answer.refused) {
        result('error_during_execution', { is_error: true, result: text.trim() || 'El modelo se ha negado a seguir con este trabajo.' });
        return false;
      }
      if (answer.cut) {
        if (++cuts >= MAX_CUTS) {
          result('error_during_execution', { is_error: true, result: 'Las respuestas del modelo se cortaban por largas una y otra vez.' });
          return false;
        }
        conversation.say(CUT);
      } else if (answer.calls.length === 0) {
        // What it says last is the run's summary: an empty one stays what it had said before it.
        result('success', { is_error: false, result: said });
        return true;
      } else {
        cuts = 0;
        const results: ToolResult[] = [];
        for (const call of answer.calls) {
          // Every call gets its result, even when the job is being stopped: without one, no maker carries it on.
          const outcome = signal?.aborted
            ? { content: 'No se ha hecho: el trabajo se ha parado.', isError: true }
            : call.unreadable
              ? { content: 'La entrada no es un JSON válido: vuelve a llamar a la herramienta.', isError: true }
              : await tools.run(call.name, call.input, signal);
          results.push({ id: call.id, ...outcome });
        }
        conversation.giveResults(results);
        emit({
          type: 'user',
          message: {
            role: 'user',
            content: results.map((r) => ({
              type: 'tool_result',
              tool_use_id: r.id,
              is_error: r.isError,
              // A picture is told, not kept: one page's would fill the transcript.
              content: r.images?.length ? `${r.content}\n[${r.images.length} imagen(es)]` : r.content,
            })),
          },
          ...common,
        });
      }

      // After the results, so a conversation that stops here can be carried on.
      if (turns >= job.maxTurns) {
        result('error_max_turns', { is_error: true });
        return false;
      }

      if (sizeOf(answer.tokens) > limit) {
        conversation.say(SUMMARISE);
        const { answer: notes, text: summary } = await ask(conversation);
        if (notes.refused || notes.cut || !summary.trim()) throw new AiFailure('failed', 'the conversation got too long and the model did not summarise it');
        conversation = start(carriedOn(first, summary.trim()));
        emit({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'auto', pre_tokens: sizeOf(answer.tokens) }, summary: summary.trim(), ...common });
      }
    }
  } catch (e) {
    const status = apiStatus(e);
    const why = e instanceof Error ? e.message : String(e);
    result('error_during_execution', { is_error: true, result: signal?.aborted ? 'Se ha parado a medias.' : `API Error: ${why}`, ...(status !== undefined ? { api_error_status: status } : {}) });
    return false;
  }
}
