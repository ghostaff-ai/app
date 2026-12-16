// The chat's loop of Ghostaff's own harness (docs/decisions/own-harness.md), between a model and its tools. It
// asks the model, runs the tool it picked, gives back the result and asks again, until the model answers or runs
// out of rounds. Which AI answers is a Maker behind it (packages/harness). What an agent may do is not here:
// `tools` already holds its permissions and approvals.

import type { Maker, MakerOptions, ToolResult } from '@ghostaff/harness';
import { addTokens, NO_TOKENS } from '@ghostaff/shared';
import { CHAT_EFFORT, type Writer } from '../chat';
import { log } from '../log';

/** What a chat reply asks of any maker. */
export const CHAT_OPTIONS: MakerOptions = { effort: CHAT_EFFORT, maxTokens: 8000 };

/** The model agents talk with on an OpenAI key; ENGINE_OPENAI_CHAT_MODEL overrides it. */
export const OPENAI_CHAT_MODEL = process.env.ENGINE_OPENAI_CHAT_MODEL || 'gpt-6.2-sol';

/** How many times one reply may go back to the model after running tools. */
export const MAX_TOOL_ROUNDS = 8;

/**
 * A Writer on any maker's model.
 *
 * Its text is the model's raw deltas, as every writer's: the reply separates the
 * text before and after a tool (paragraphAfterTools in chat.ts).
 *
 * Stopped (`signal`), the request in flight is cancelled, so the model stops
 * generating and nothing more is billed, and no tool the model asked for runs.
 * What it had used by then still goes to `onUsage` before the writer throws, so costs don't under-report.
 */
export function harnessWriter(maker: Maker): Writer {
  return async ({ system, messages, tools, onText, onTool, onUsage, signal }) => {
    const conversation = maker.start({ system, messages, tools: tools.specs });
    let used = NO_TOKENS;
    /** What the request in flight has used so far. */
    let inFlight = NO_TOKENS;
    const done = () => {
      log.info('engine.chat.usage.recorded', { model: maker.model, ...used });
      onUsage?.({ model: maker.model, effort: maker.effort, tokens: used, limits: null });
    };
    try {
      for (let round = 0; ; round++) {
        signal?.throwIfAborted();
        inFlight = NO_TOKENS;
        const answer = await conversation.ask({ onText, onSpent: (t) => (inFlight = t), ...(signal ? { signal } : {}) });
        inFlight = NO_TOKENS;
        used = addTokens(used, answer.tokens);
        if (answer.refused) onText('\n\nEsto no puedo hacerlo.');
        if (answer.refused || answer.calls.length === 0) return done();
        if (round >= MAX_TOOL_ROUNDS) {
          onText('\n\nHe llegado al límite de pasos para una respuesta. Dime si sigo.');
          return done();
        }
        const results: ToolResult[] = [];
        for (const call of answer.calls) {
          signal?.throwIfAborted();
          if (call.unreadable) {
            results.push({ id: call.id, content: 'La entrada no es un JSON válido: vuelve a llamar a la herramienta.', isError: true });
            continue;
          }
          onTool(call.name, call.input);
          const outcome = await tools.run(call.name, call.input);
          results.push({ id: call.id, content: outcome.content, isError: outcome.isError });
        }
        conversation.giveResults(results);
      }
    } catch (e) {
      if (signal?.aborted) {
        used = addTokens(used, inFlight);
        done();
      }
      throw e;
    }
  };
}
