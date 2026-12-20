import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain node, no types: the image runs it without tsx.
import { gateDecision } from '../src/browserGate.mjs';
import { createDesk } from '../src/handoffDesk';

const GATE = join(__dirname, '../src/browserGate.mjs');
const REFUSAL = 'La persona tiene el navegador. Espera a que termine.';
const open: Array<{ close(): void }> = [];
afterEach(() => open.splice(0).forEach((s) => s.close()));

describe('what the gate holds', () => {
  it('holds tools/call and nothing else', () => {
    expect(gateDecision('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{}}')).toEqual({ call: true, id: 3 });
    expect(gateDecision('{"jsonrpc":"2.0","id":1,"method":"initialize"}')).toEqual({ call: false, id: 1 });
    expect(gateDecision('{"jsonrpc":"2.0","id":2,"method":"tools/list"}').call).toBe(false);
    expect(gateDecision('{"jsonrpc":"2.0","method":"notifications/initialized"}').call).toBe(false);
    expect(gateDecision('not json').call).toBe(false);
  });
});

/** A stand-in for playwright-mcp: logs each line it gets to `log` and answers every request with its method. */
function fakeChild(dir: string): { file: string; log: string } {
  const file = join(dir, 'fake-mcp');
  const log = join(dir, 'seen.log');
  writeFileSync(
    file,
    `#!/usr/bin/env node
const fs = require('node:fs');
require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => {
  fs.appendFileSync(${JSON.stringify(log)}, l + '\\n');
  const m = JSON.parse(l);
  if (m.params?.name === 'hang') return;
  if (m.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { saw: m.method, args: process.argv.slice(2) } }) + '\\n');
});
`,
  );
  chmodSync(file, 0o755);
  return { file, log };
}

/** Runs the gate around the fake child, sends `lines`, and returns what came back (one object per answer). */
async function through(gateUrl: string | undefined, lines: string[], expected: number) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  const child = fakeChild(dir);
  const env = { ...process.env };
  delete env.GHOSTAFF_GATE;
  if (gateUrl !== undefined) env.GHOSTAFF_GATE = gateUrl;
  const p = spawn('node', [GATE, child.file, '--flag'], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const answers: any[] = [];
  let buf = '';
  const got = new Promise<void>((resolve) => {
    p.stdout.on('data', (d) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        answers.push(JSON.parse(buf.slice(0, i)));
        buf = buf.slice(i + 1);
      }
      if (answers.length >= expected) resolve();
    });
  });
  for (const l of lines) p.stdin.write(`${l}\n`);
  await got;
  p.stdin.end();
  await new Promise((r) => p.on('close', r));
  let seen: string[] = [];
  try {
    seen = readFileSync(child.log, 'utf8').split('\n').filter(Boolean);
  } catch {}
  return { answers, seen };
}

const call = (id: number) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'browser_click' } });
const init = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' });
const list = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' });

describe('the browser gate', () => {
  it('a call while not held reaches the child and its answer comes back unchanged', async () => {
    const desk = createDesk();
    const gate = await desk.serveGate();
    open.push(gate);
    const { answers, seen } = await through(gate.url, [call(7)], 1);
    expect(answers[0]).toEqual({ jsonrpc: '2.0', id: 7, result: { saw: 'tools/call', args: ['--flag'] } });
    expect(seen).toHaveLength(1);
    // the call ended: a hand-off can take the tab at once
    await desk.hold(1_000);
  });

  it('a call during the hand-off never reaches Playwright', async () => {
    const desk = createDesk();
    const gate = await desk.serveGate();
    open.push(gate);
    await desk.hold(0);
    const { answers, seen } = await through(gate.url, [call(7)], 1);
    expect(answers[0]).toEqual({ jsonrpc: '2.0', id: 7, result: { content: [{ type: 'text', text: REFUSAL }], isError: true } });
    expect(seen).toEqual([]);
  });

  it('refuses when the root cannot be reached', async () => {
    const { answers, seen } = await through('http://127.0.0.1:9', [call(7)], 1);
    expect(answers[0].result).toEqual({ content: [{ type: 'text', text: REFUSAL }], isError: true });
    expect(seen).toEqual([]);
  });

  it('refuses when there is no gate address at all', async () => {
    const { answers, seen } = await through(undefined, [call(7)], 1);
    expect(answers[0].result.isError).toBe(true);
    expect(seen).toEqual([]);
  });

  it('initialize and tools/list pass even while held', async () => {
    const desk = createDesk();
    const gate = await desk.serveGate();
    open.push(gate);
    await desk.hold(0);
    const { answers, seen } = await through(gate.url, [init, list], 2);
    expect(answers.map((a) => a.result.saw).sort()).toEqual(['initialize', 'tools/list']);
    expect(seen).toHaveLength(2);
  });

  it('a cancelled call closes its ticket, so a hand-off does not wait for it', async () => {
    const desk = createDesk();
    const gate = await desk.serveGate();
    open.push(gate);
    const dir = mkdtempSync(join(tmpdir(), 'gate-'));
    const child = fakeChild(dir);
    const p = spawn('node', [GATE, child.file], { env: { ...process.env, GHOSTAFF_GATE: gate.url }, stdio: ['pipe', 'pipe', 'inherit'] });
    p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'hang' } })}\n`);
    for (let i = 0; i < 100 && !existsSync(child.log); i++) await new Promise((r) => setTimeout(r, 20));
    p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 9 } })}\n`);
    const t0 = Date.now();
    await desk.hold(5_000);
    expect(Date.now() - t0).toBeLessThan(2_500);
    p.stdin.end();
    await new Promise((r) => p.on('close', r));
  });
});
