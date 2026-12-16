// Ghostaff's own harness (docs/decisions/own-harness.md): the loop between a model and its tools. It asks the
// model, runs the tool it picked, gives back the result and asks again, until the model answers or runs out of
// rounds. Which AI answers is a Maker behind it (anthropic.ts, openai.ts): it translates to that maker's API and
// nothing else. What an agent may do is not here either: `tools` already holds its permissions and approvals.

import { addTokens, NO_TOKENS, type TokenUsage } from '@ghostaff/shared';
import { CHAT_EFFORT, type ModelTurn, type Writer } from '../chat';
import { log } from '../log';
import type { ToolSpec } from '../tools';

/** How many times one reply may go back to the model after running tools. */
export const MAX_TOOL_ROUNDS = 8;

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  /** The model wrote an input that cannot be read: the tool does not run and the model is told. */
  unreadable?: true;
}

export interface ToolResult {
  id: string;
  content: string;
  isError: boolean;
}

/** What the model said in one round, once it has finished. Its text went out through `onText` as it came. */
export interface Answer {
  calls: ToolCall[];
  /** The maker's safety stop: the model would not answer. */
  refused: boolean;
  tokens: TokenUsage;
}

/** One reply's conversation with a model, kept in the maker's own shape. */
export interface Conversation {
  /**
   * One request. `onSpent` hears what it has used so far, as the maker tells it, so a reply stopped halfway
   * still counts. Throws what the maker's library throws, or an AiFailure.
   */
  ask(on: { onText: (t: string) => void; onSpent: (t: TokenUsage) => void; signal?: AbortSignal }): Promise<Answer>;
  /** The results of every call of the last answer, for the next `ask`. */
  giveResults(results: ToolResult[]): void;
}

/** An AI maker's model. */
export interface Maker {
  model: string;
  start(req: { system: string; messages: ModelTurn[]; tools: ToolSpec[] }): Conversation;
}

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
      onUsage?.({ model: maker.model, effort: CHAT_EFFORT, tokens: used, limits: null });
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
