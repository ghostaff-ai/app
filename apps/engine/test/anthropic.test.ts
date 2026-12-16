import Anthropic from '@anthropic-ai/sdk';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { failureKind } from '../src/chat';
import { anthropicMaker } from '@ghostaff/harness';
import { CHAT_OPTIONS, harnessWriter } from '../src/harness/loop';
import { NO_TOOLS } from '../src/tools';

// Anthropic's own library against a local server, so how its errors come back is the library's, not a fake's.

let server: Server;
let answer: { status: number; error: { type: string; message: string } };

beforeEach(async () => {
  server = createServer((req, res) => {
    req.resume();
    res.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: answer.error }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

describe('what Anthropic’s refusals mean for the account', () => {
  const invalid = (message: string) => ({ status: 400, error: { type: 'invalid_request_error', message } });
  it.each([
    // The next account answers, and this one waits at the end of the order until it is tried again.
    ['a key whose credit is spent', invalid('Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'), 'refused'],
    ['a key at the spending limit its owner set', invalid('You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.'), 'refused'],
    ['a billing problem', { status: 402, error: { type: 'billing_error', message: 'no' } }, 'refused'],
    ['a request it cannot read', invalid('messages: at least one message is required'), 'failed'],
    ['too many requests', { status: 429, error: { type: 'rate_limit_error', message: 'no' } }, 'limited'],
  ])('%s', async (_name, refusal, kind) => {
    answer = refusal;
    const client = new Anthropic({ apiKey: 'sk-test', baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, maxRetries: 0 });
    const error = await harnessWriter(anthropicMaker(client, 'm', CHAT_OPTIONS))({
      system: 's',
      messages: [{ role: 'user', content: 'hola' }],
      tools: NO_TOOLS,
      onText: () => {},
      onTool: () => {},
    }).then(() => null, (e: unknown) => e);
    expect(error).toBeTruthy();
    expect(failureKind(error)).toBe(kind);
  });
});
