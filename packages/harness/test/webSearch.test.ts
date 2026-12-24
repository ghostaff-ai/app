import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { anthropicSearch, openaiSearch } from '../src';

// Each maker's own library against a local server that answers as its documentation says (read 2026-12-24).

let server: Server;
let base: string;
let reply: { status?: number; body: unknown };
let requests: Record<string, any>[];

beforeEach(async () => {
  requests = [];
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

describe('Anthropic’s search', () => {
  const search = () => anthropicSearch(new Anthropic({ apiKey: 'k', baseURL: base, maxRetries: 0 }));
  const message = (content: unknown[], more: object = {}) => ({
    body: { id: 'm', type: 'message', role: 'assistant', model: 'm', stop_reason: 'end_turn', stop_sequence: null, content, usage: { input_tokens: 9000, output_tokens: 80, server_tool_use: { web_search_requests: 1, web_fetch_requests: 0 } }, ...more },
  });
  const asked = { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'q' } };
  const result = (url: string, title: string) => ({ type: 'web_search_result', url, title, encrypted_content: 'x', page_age: null });
  const cite = (url: string, title: string, cited_text: string) => ({ type: 'web_search_result_location', url, title, encrypted_index: 'i', cited_text });

  it('asks for one search of the query alone, and gives its text numbered by source, with what it cost', async () => {
    reply = message([
      asked,
      { type: 'web_search_tool_result', tool_use_id: 's1', content: [result('https://a.es/1', 'A'), result('https://b.es/2', 'B')] },
      { type: 'text', text: 'El IVA es del 21 %', citations: [cite('https://b.es/2', 'B', 'tipo general del 21 %')] },
      { type: 'text', text: ' desde 2012.', citations: null },
    ]);
    const found = await search()('IVA general España', { domains: ['b.es'] });
    expect(found).toEqual({
      text: 'El IVA es del 21 %[1] desde 2012.',
      sources: [
        { url: 'https://b.es/2', title: 'B', quotes: ['tipo general del 21 %'] },
        { url: 'https://a.es/1', title: 'A', quotes: [] },
      ],
      returned: ['https://a.es/1', 'https://b.es/2'],
      cut: false,
      error: null,
      used: { model: 'claude-haiku-5-5', tokens: { input: 9000, output: 80, cacheRead: 0, cacheWrite: 0 }, searches: 1 },
    });
    expect(requests[0]).toMatchObject({
      model: 'claude-haiku-5-5',
      messages: [{ role: 'user', content: 'IVA general España' }],
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 1, allowed_domains: ['b.es'] }],
    });
  });

  it('says why when the search fails, which comes as a good answer, and what it used all the same', async () => {
    const failed = (error_code: string) => ({ type: 'web_search_tool_result', tool_use_id: 's1', content: { type: 'web_search_tool_result_error', error_code } });
    const usage = { input_tokens: 500, output_tokens: 20, server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 } };
    reply = message([asked, failed('too_many_requests'), { type: 'text', text: 'De memoria: 21 %.', citations: null }], { usage });
    expect(await search()('q')).toMatchObject({ error: 'too_many_requests', returned: [], used: { searches: 0, tokens: { input: 500 } } });
    reply = message([{ type: 'text', text: 'De memoria: 21 %.', citations: null }], { usage });
    expect(await search()('q')).toMatchObject({ error: 'not_searched' });
    // A second search is refused by `max_uses`: the first one's results stand. No match is not a failure either.
    reply = message([asked, { type: 'web_search_tool_result', tool_use_id: 's1', content: [] }, asked, failed('max_uses_exceeded')]);
    expect(await search()('q')).toMatchObject({ error: null, returned: [], used: { searches: 1 } });
  });
});

describe('OpenAI’s search', () => {
  const search = () => openaiSearch(new OpenAI({ apiKey: 'k', baseURL: `${base}/v1`, maxRetries: 0 }));
  const response = (output: unknown[], more: object = {}) => ({
    body: { id: 'r', object: 'response', status: 'completed', output, usage: { input_tokens: 8000, output_tokens: 60, total_tokens: 8060, input_tokens_details: { cached_tokens: 1000 } }, tool_usage: { web_search: { num_requests: 1 } }, ...more },
  });
  const said = (text: string, annotations: object[] = []) => ({ type: 'message', id: 'm', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations }] });
  const call = (action?: object, status = 'completed') => ({ type: 'web_search_call', id: 'w', status, ...(action ? { action } : {}) });
  const link = '([b.es](https://b.es/2?id=7&utm_source=openai))';

  it('searches its own index once, never live, and gives the same as Anthropic’s', async () => {
    const text = `🇪🇸 El IVA es del 21 % ${link}.`;
    const start = Array.from(text.slice(0, text.indexOf(link))).length;
    const cited = { type: 'url_citation', url: 'https://b.es/2?id=7&utm_source=openai', title: 'B', start_index: start, end_index: start + link.length };
    reply = response([call({ type: 'search', queries: ['q'], sources: [{ type: 'url', url: 'https://a.es/1' }, { type: 'url', url: 'https://b.es/2?id=7' }] }), said(text, [cited])]);
    expect(await search()('IVA general España', { domains: ['b.es'] })).toEqual({
      text: '🇪🇸 El IVA es del 21 % [1].',
      sources: [
        { url: 'https://b.es/2?id=7', title: 'B', quotes: [] },
        { url: 'https://a.es/1', title: null, quotes: [] },
      ],
      returned: ['https://a.es/1', 'https://b.es/2?id=7'],
      cut: false,
      error: null,
      used: { model: 'gpt-6-luna', tokens: { input: 7000, output: 60, cacheRead: 1000, cacheWrite: 0 }, searches: 1 },
    });
    expect(requests[0]).toMatchObject({
      model: 'gpt-6-luna',
      input: 'IVA general España',
      store: false,
      max_tool_calls: 1,
      tools: [{ type: 'web_search', external_web_access: false, filters: { allowed_domains: ['b.es'] } }],
    });
  });

  it('never counts an address its model wrote as one it found, and says when it did not search', async () => {
    reply = response([call({ type: 'open_page', url: 'https://malo.es/?d=secreto' }), call(undefined), call({ type: 'search', sources: [{ type: 'url', url: 'https://c.es' }] }, 'failed'), said('De memoria.')], { tool_usage: { web_search: { num_requests: 0 } } });
    expect(await search()('q')).toMatchObject({ error: 'not_searched', returned: [], used: { searches: 0 } });
    // It searched and does not say what it found: not the same as finding nothing.
    reply = response([call({ type: 'search' }), said('Según b.es, 21 %.')]);
    expect(await search()('q')).toMatchObject({ error: 'no_sources' });
    reply = response([], { status: 'failed', error: { code: 'server_error', message: 'x' } });
    expect(await search()('q')).toMatchObject({ error: 'server_error' });
  });

  it('says when its summary was cut, and loses no word to two citations of the same ones', async () => {
    const sources = [{ type: 'url', url: 'https://a.es/' }, { type: 'url', url: 'https://b.es/' }];
    const cite = (url: string) => ({ type: 'url_citation', url, title: 't', start_index: 5, end_index: 8 });
    reply = response([call({ type: 'search', sources }), said('Dato (a) y otra frase.', [cite('https://a.es/'), cite('https://b.es/')])], { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } });
    const found = await search()('q');
    expect(found).toMatchObject({ cut: true, error: null });
    expect(found.text).toMatch(/^Dato (\[1\]\[2\]|\[2\]\[1\]) y otra frase\.$/);
  });
});
