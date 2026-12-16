// Claude behind the harness's loop, through the Messages API: an organisation's Anthropic key, or Claude on its
// Google Cloud (both clients have the same shape).
//
// Cached automatically: a turn's prefix (tools, system, the summary, the messages so far) repeats from one
// request to the next until the summary is rewritten (context.ts), so each request pays full price only for
// what is new. The log line per reply shows how much was read from the cache.

import Anthropic from '@anthropic-ai/sdk';
import type { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import { NO_TOKENS, tokensFromUsage } from '@ghostaff/shared';
import { AiFailure, CHAT_EFFORT, type ModelTurn } from '../chat';
import type { Maker } from './loop';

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

/**
 * Whether Anthropic says the key has no money left: its credit is spent, or it reached the spending limit its
 * owner set. It comes as a 402, or as a 400 told apart only by its words.
 */
function outOfCredit(e: unknown): e is InstanceType<typeof Anthropic.APIError> {
  if (!(e instanceof Anthropic.APIError)) return false;
  return e.status === 402 || (e.status === 400 && /credit balance is too low|reached your specified (API )?usage limits/i.test(e.message));
}

export function anthropicMaker(client: Anthropic | AnthropicVertex, model: string): Maker {
  return {
    model,
    start({ system, messages, tools }) {
      const history = messages.map(messageOf);
      return {
        async ask({ onText, onSpent, signal }) {
          const stream = client.messages.stream(
            {
              model,
              max_tokens: 8000,
              cache_control: { type: 'ephemeral' },
              system,
              messages: history,
              ...(tools.length ? { tools: tools as Anthropic.Tool[] } : {}),
              output_config: { effort: CHAT_EFFORT },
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
          } catch (e) {
            throw outOfCredit(e) ? new AiFailure('refused', e.message) : e;
          }
          const final = await stream.finalMessage();
          const asks = final.stop_reason === 'tool_use';
          if (asks) history.push({ role: 'assistant', content: final.content });
          return {
            calls: asks ? final.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [])) : [],
            refused: final.stop_reason === 'refusal',
            tokens: tokensFromUsage(final.usage),
          };
        },
        giveResults(results) {
          history.push({ role: 'user', content: results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.id, content: r.content, is_error: r.isError })) });
        },
      };
    },
  };
}
