// OpenAI behind the harness's loop, through the Responses API with an organisation's key. `store: false`:
// OpenAI keeps no conversation, so each request carries the whole of it, the model's own reasoning included
// (encrypted, which is how it comes back to it). It tells what an answer used only once it ends, so a reply
// stopped halfway counts its finished rounds and not the one that was cut.

import { createHash } from 'node:crypto';
import type { TokenUsage } from '@ghostaff/shared';
import OpenAI, { OpenAIError } from 'openai';
import type { ResponseInputItem, ResponseUsage } from 'openai/resources/responses/responses';
import { AiFailure, type Maker, type MakerOptions, type ModelTurn, type ToolResult } from './maker';

/** Whether an agent's own model is one of OpenAI's. */
export const isOpenAiModel = (model: string | null | undefined) => !!model?.startsWith('gpt-');

/** OpenAI caps a tool's name at 64 characters: a longer one is cut, with a hash of the whole so two never meet. */
const MAX_NAME = 64;
const shortName = (name: string) =>
  name.length <= MAX_NAME ? name : `${name.slice(0, MAX_NAME - 9)}_${createHash('sha256').update(name).digest('hex').slice(0, 8)}`;

/** A turn's photos, then its PDFs, then its text. */
function messageOf(m: ModelTurn): ResponseInputItem {
  if (!m.images?.length && !m.documents?.length) return { role: m.role, content: m.content };
  return {
    role: m.role,
    content: [
      ...(m.images ?? []).map((i) => ({ type: 'input_image' as const, detail: 'auto' as const, image_url: `data:${i.mediaType};base64,${i.data}` })),
      ...(m.documents ?? []).map((d) => ({ type: 'input_file' as const, filename: d.name, file_data: `data:${d.mediaType};base64,${d.data}` })),
      { type: 'input_text' as const, text: m.content },
    ],
  };
}

/** OpenAI counts cached tokens inside its input; ours are apart, as Anthropic's. */
export function tokensOf(u: ResponseUsage | null | undefined): TokenUsage {
  const cacheRead = u?.input_tokens_details?.cached_tokens ?? 0;
  const cacheWrite = u?.input_tokens_details?.cache_write_tokens ?? 0;
  return { input: Math.max(0, (u?.input_tokens ?? 0) - cacheRead - cacheWrite), output: u?.output_tokens ?? 0, cacheRead, cacheWrite };
}

/** A key with no credit left answers 429 as a busy one does, but waiting does not fix it: the owner has to. */
function failureOf(code: string | null | undefined, message: string): AiFailure {
  if (code === 'insufficient_quota') return new AiFailure('refused', message);
  return new AiFailure(code === 'rate_limit_exceeded' ? 'limited' : 'failed', message);
}

function inputOf(json: string): { input: unknown; unreadable?: true } {
  try {
    return { input: json.trim() ? JSON.parse(json) : {} };
  } catch {
    return { input: {}, unreadable: true };
  }
}

/** A tool's result; OpenAI has no field for a failure, so it is said. */
function resultOf(r: ToolResult): ResponseInputItem {
  const text = r.isError ? `Error: ${r.content}` : r.content;
  if (!r.images?.length) return { type: 'function_call_output', call_id: r.id, output: text };
  return {
    type: 'function_call_output',
    call_id: r.id,
    output: [{ type: 'input_text', text }, ...r.images.map((i) => ({ type: 'input_image' as const, detail: 'auto' as const, image_url: `data:${i.mediaType};base64,${i.data}` }))],
  };
}

export function openaiMaker(client: OpenAI, model: string, { effort, maxTokens }: MakerOptions): Maker {
  return {
    model,
    effort,
    start({ system, messages, tools, saved }) {
      const history = [...((saved ?? []) as ResponseInputItem[]), ...messages.map(messageOf)];
      const named = new Map(tools.map((t) => [shortName(t.name), t.name]));
      return {
        async ask({ onText, onSpent, signal }) {
          try {
            const stream = await client.responses.create(
              {
                model,
                instructions: system,
                input: history,
                max_output_tokens: maxTokens,
                reasoning: { effort },
                include: ['reasoning.encrypted_content'],
                store: false,
                stream: true,
                ...(tools.length
                  ? { tools: tools.map((t) => ({ type: 'function' as const, name: shortName(t.name), description: t.description, parameters: { ...t.input_schema }, strict: false })) }
                  : {}),
              },
              signal ? { signal } : undefined,
            );
            let refused = false;
            for await (const event of stream) {
              if (event.type === 'response.output_text.delta') onText(event.delta);
              else if (event.type === 'response.refusal.delta') refused = true;
              else if (event.type === 'error') throw failureOf(event.code, event.message);
              else if (event.type === 'response.failed') throw failureOf(event.response.error?.code, event.response.error?.message ?? 'the response failed');
              else if (event.type === 'response.completed' || event.type === 'response.incomplete') {
                const { output, usage, incomplete_details } = event.response;
                const tokens = tokensOf(usage);
                onSpent(tokens);
                // Cut short (too long, or filtered), a call may be half written: none of them runs.
                const whole = event.type === 'response.completed';
                if (whole) history.push(...(output as ResponseInputItem[]));
                return {
                  calls: whole ? output.flatMap((o) => (o.type === 'function_call' ? [{ id: o.call_id, name: named.get(o.name) ?? o.name, ...inputOf(o.arguments) }] : [])) : [],
                  refused: refused || incomplete_details?.reason === 'content_filter',
                  cut: !whole,
                  tokens,
                };
              }
            }
            signal?.throwIfAborted();
            throw new AiFailure('failed', 'OpenAI closed the answer before it ended');
          } catch (e) {
            // Before the answer it comes with a status, in the middle of it without one: the code says it in both.
            if (e instanceof OpenAI.APIError && (e.code === 'insufficient_quota' || e.code === 'rate_limit_exceeded')) throw failureOf(e.code, e.message);
            // The answer broke off: an error in the middle of the stream comes with no status.
            if (e instanceof OpenAIError && !(e instanceof OpenAI.APIUserAbortError) && (e as { status?: unknown }).status === undefined) throw new AiFailure('failed', e.message);
            throw e;
          }
        },
        giveResults(results) {
          history.push(...results.map(resultOf));
        },
        say(text) {
          history.push({ role: 'user', content: text });
        },
        saved: () => history,
      };
    },
  };
}
