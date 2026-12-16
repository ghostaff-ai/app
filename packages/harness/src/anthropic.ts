// Claude behind the harness's loop, through the Messages API: an organisation's Anthropic key, or Claude on its
// Google Cloud (both clients have the same shape).
//
// Cached automatically: a turn's prefix (tools, system, the summary, the messages so far) repeats from one
// request to the next until the summary is rewritten (context.ts), so each request pays full price only for
// what is new. The log line per reply shows how much was read from the cache.

import Anthropic, { AnthropicError } from '@anthropic-ai/sdk';
import type { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import { NO_TOKENS, tokensFromUsage } from '@ghostaff/shared';
import { AiFailure, type Answer, type Maker, type MakerOptions, type ModelTurn, type ToolResult } from './maker';

/** A turn's photos, then its PDFs, then its text. */
function messageOf(m: ModelTurn): Anthropic.MessageParam {
  if (!m.images?.length && !m.documents?.length) return { role: m.role, content: m.content };
  return {
    role: m.role,
    content: [
      ...(m.images ?? []).map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.mediaType, data: i.data } })),
      ...(m.documents ?? []).map((d) => ({ type: 'document' as const, title: d.name, source: { type: 'base64' as const, media_type: d.mediaType, data: d.data } })),
      { type: 'text' as const, text: m.content },
    ],
  };
}

function resultOf(r: ToolResult): Anthropic.ToolResultBlockParam {
  const content = r.images?.length
    ? [{ type: 'text' as const, text: r.content }, ...r.images.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.mediaType, data: i.data } }))]
    : r.content;
  return { type: 'tool_result', tool_use_id: r.id, content, is_error: r.isError };
}

/**
 * Whether Anthropic says the key has no money left: its credit is spent, or it reached the spending limit its
 * owner set. It comes as a 402, or as a 400 told apart only by its words.
 */
function outOfCredit(e: unknown): e is InstanceType<typeof Anthropic.APIError> {
  if (!(e instanceof Anthropic.APIError)) return false;
  return e.status === 402 || (e.status === 400 && /credit balance is too low|reached your specified (API )?usage limits/i.test(e.message));
}

/** The answer broke off: an error in the middle of the stream, or its end before time. It comes with no status. */
const brokeOff = (e: unknown): e is AnthropicError =>
  e instanceof AnthropicError && !(e instanceof Anthropic.APIUserAbortError) && (e as { status?: unknown }).status === undefined;

export function anthropicMaker(client: Anthropic | AnthropicVertex, model: string, { effort, maxTokens }: MakerOptions): Maker {
  return {
    model,
    effort,
    start({ system, messages, tools, saved }) {
      const history = [...((saved ?? []) as Anthropic.MessageParam[]), ...messages.map(messageOf)];
      const answerOf = (final: Anthropic.Message): Answer => {
        const asks = final.stop_reason === 'tool_use';
        // What it said stays for a later `say`; a call cut halfway is not a call, and is left out with the rest.
        const cut = final.stop_reason === 'max_tokens' || final.stop_reason === 'model_context_window_exceeded';
        if (asks || (!cut && final.content.length)) history.push({ role: 'assistant', content: final.content });
        return {
          calls: asks ? final.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [])) : [],
          refused: final.stop_reason === 'refusal',
          cut,
          tokens: tokensFromUsage(final.usage),
        };
      };
      return {
        async ask({ onText, onSpent, signal }) {
          const stream = client.messages.stream(
            {
              model,
              max_tokens: maxTokens,
              cache_control: { type: 'ephemeral' },
              system,
              messages: history,
              ...(tools.length ? { tools: tools as Anthropic.Tool[] } : {}),
              output_config: { effort },
            },
            signal ? { signal } : undefined,
          );
          let spent = NO_TOKENS;
          try {
            for await (const event of stream) {
              if (event.type === 'message_start') onSpent((spent = tokensFromUsage(event.message.usage)));
              else if (event.type === 'message_delta') onSpent((spent = { ...spent, output: event.usage.output_tokens ?? spent.output }));
              else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') onText(event.delta.text);
            }
            return answerOf(await stream.finalMessage());
          } catch (e) {
            if (outOfCredit(e)) throw new AiFailure('refused', e.message);
            throw brokeOff(e) ? new AiFailure('failed', e.message) : e;
          }
        },
        giveResults(results) {
          history.push({ role: 'user', content: results.map(resultOf) });
        },
        say(text) {
          history.push({ role: 'user', content: text });
        },
        saved: () => history,
      };
    },
  };
}
