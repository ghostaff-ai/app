import { describe, expect, it, vi } from 'vitest';
import { anthropicMaker } from '@ghostaff/harness';
import { CHAT_OPTIONS, harnessWriter } from '../src/harness/loop';
import { NO_TOOLS } from '../src/tools';

/** A client that answers each request with `text` and the usage given, and keeps what it was asked. */
function fakeClient(usage: Record<string, number>) {
  const requests: Array<Record<string, unknown>> = [];
  const client = {
    messages: {
      stream(req: Record<string, unknown>) {
        requests.push(req);
        return {
          async *[Symbol.asyncIterator]() {
            yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hecho.' } };
          },
          finalMessage: async () => ({ content: [{ type: 'text', text: 'Hecho.' }], stop_reason: 'end_turn', usage }),
        };
      },
    },
  };
  return { client, requests };
}

describe('a reply through the Messages API', () => {
  it("answers with the model it is given (an agent's own), and says so in its usage", async () => {
    const { client, requests } = fakeClient({ input_tokens: 1, output_tokens: 1 });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    let model: unknown;
    await harnessWriter(anthropicMaker(client as never, 'claude-sonnet-5-5', CHAT_OPTIONS))({
      system: 'sys',
      messages: [{ role: 'user', content: 'hola' }],
      tools: NO_TOOLS,
      onText: () => {},
      onTool: () => {},
      onUsage: (u) => {
        model = u.model;
      },
    });
    expect(requests[0]?.model).toBe('claude-sonnet-5-5');
    expect(model).toBe('claude-sonnet-5-5');
    await harnessWriter(anthropicMaker(client as never, 'claude-opus-5-5', CHAT_OPTIONS))({ system: 'sys', messages: [{ role: 'user', content: 'hola' }], tools: NO_TOOLS, onText: () => {}, onTool: () => {} });
    expect(requests[1]?.model).toBe('claude-opus-5-5');
  });

  it('asks for automatic prompt caching, and logs how much came from the cache', async () => {
    const { client, requests } = fakeClient({ input_tokens: 40, output_tokens: 10, cache_read_input_tokens: 12_000, cache_creation_input_tokens: 300 });
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    let tokens: unknown;
    await harnessWriter(anthropicMaker(client as never, 'claude-opus-5-5', CHAT_OPTIONS))({
      system: 'sys',
      messages: [{ role: 'user', content: 'Ana (mié 26 nov 2026, 10:30): hola' }],
      tools: NO_TOOLS,
      onText: () => {},
      onTool: () => {},
      onUsage: (u) => {
        tokens = u.tokens;
      },
    });
    expect(requests[0]?.cache_control).toEqual({ type: 'ephemeral' });
    expect(requests[0]?.system).toBe('sys');
    expect(tokens).toEqual({ input: 40, output: 10, cacheRead: 12_000, cacheWrite: 300 });
    expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({ severity: 'INFO', message: 'engine.chat.usage.recorded', cacheRead: 12_000, cacheWrite: 300, input: 40 });
    log.mockRestore();
  });

  it("sends a turn's photos as image blocks before its text, with the tools on too", async () => {
    const { client, requests } = fakeClient({ input_tokens: 1, output_tokens: 1 });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const tools = { ...NO_TOOLS, specs: [{ name: 'memory_view', description: 'd', input_schema: { type: 'object' as const, properties: {} } }] };
    await harnessWriter(anthropicMaker(client as never, 'claude-opus-5-5', CHAT_OPTIONS))({
      system: 'sys',
      messages: [
        { role: 'user', content: 'Ana: hola' },
        { role: 'assistant', content: 'Dime.' },
        { role: 'user', content: 'Ana: [Archivo: foto.jpg (image/jpeg, 55 kB)]', images: [{ mediaType: 'image/jpeg', data: 'AAAA' }] },
      ],
      tools,
      onText: () => {},
      onTool: () => {},
    });
    const messages = requests[0]?.messages as Array<{ role: string; content: unknown }>;
    expect(messages[0]).toEqual({ role: 'user', content: 'Ana: hola' });
    expect(messages[2]).toEqual({
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
        { type: 'text', text: 'Ana: [Archivo: foto.jpg (image/jpeg, 55 kB)]' },
      ],
    });
    expect((requests[0]?.tools as unknown[]).length).toBeGreaterThan(0);
    vi.restoreAllMocks();
  });

  it("sends a turn's PDFs as document blocks, after its photos and before its text", async () => {
    const { client, requests } = fakeClient({ input_tokens: 1, output_tokens: 1 });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await harnessWriter(anthropicMaker(client as never, 'claude-opus-5-5', CHAT_OPTIONS))({
      system: 'sys',
      messages: [
        {
          role: 'user',
          content: 'Ana: mira',
          images: [{ mediaType: 'image/jpeg', data: 'AAAA' }],
          documents: [{ mediaType: 'application/pdf', data: 'JVBERi0=', name: 'factura.pdf' }],
        },
      ],
      tools: NO_TOOLS,
      onText: () => {},
      onTool: () => {},
    });
    const messages = requests[0]?.messages as Array<{ role: string; content: unknown }>;
    expect(messages[0]).toEqual({
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
        { type: 'document', title: 'factura.pdf', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0=' } },
        { type: 'text', text: 'Ana: mira' },
      ],
    });
    vi.restoreAllMocks();
  });

  it('stopped (stop_reply), cancels the request in flight and runs no tool the model asked for', async () => {
    const stop = new AbortController();
    const asked: Array<{ signal?: AbortSignal }> = [];
    let ran = 0;
    const client = {
      messages: {
        stream(_req: Record<string, unknown>, opts?: { signal?: AbortSignal }) {
          asked.push(opts ?? {});
          return {
            async *[Symbol.asyncIterator]() {
              yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Miro ' } };
            },
            finalMessage: async () => ({ content: [{ type: 'tool_use', id: 't1', name: 'memory_view', input: {} }], stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 } }),
          };
        },
      },
    };
    const tools = {
      ...NO_TOOLS,
      specs: [{ name: 'memory_view', description: 'd', input_schema: { type: 'object' as const, properties: {} } }],
      run: async () => {
        ran++;
        return { content: 'ok', isError: false };
      },
    };
    await expect(
      harnessWriter(anthropicMaker(client as never, 'claude-opus-5-5', CHAT_OPTIONS))({
        system: 'sys',
        messages: [{ role: 'user', content: 'hola' }],
        tools,
        onText: () => stop.abort(),
        onTool: () => {},
        signal: stop.signal,
      }),
    ).rejects.toThrow();
    // The SDK cancels the HTTP request with this signal.
    expect(asked[0]?.signal).toBe(stop.signal);
    expect(asked).toHaveLength(1);
    expect(ran).toBe(0);
  });

  it('stopped, still reports what the request had used by then: its input, and its output so far', async () => {
    const stop = new AbortController();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const client = {
      messages: {
        stream() {
          return {
            async *[Symbol.asyncIterator]() {
              yield { type: 'message_start', message: { usage: { input_tokens: 900, output_tokens: 1, cache_read_input_tokens: 4000 } } };
              yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Miro ' } };
              yield { type: 'message_delta', usage: { output_tokens: 12 } };
              stop.abort();
              throw new Error('Request was aborted.');
            },
            finalMessage: async () => {
              throw new Error('never reached');
            },
          };
        },
      },
    };
    let tokens: unknown;
    await expect(
      harnessWriter(anthropicMaker(client as never, 'claude-opus-5-5', CHAT_OPTIONS))({ system: 's', messages: [{ role: 'user', content: 'hola' }], tools: NO_TOOLS, onText: () => {}, onTool: () => {}, onUsage: (u) => (tokens = u.tokens), signal: stop.signal }),
    ).rejects.toThrow();
    expect(tokens).toEqual({ input: 900, output: 12, cacheRead: 4000, cacheWrite: 0 });
    vi.restoreAllMocks();
  });
});

