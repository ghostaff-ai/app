import { AiFailure, type Answer, type Maker, type ToolResult } from '@ghostaff/harness';
import { NO_TOKENS } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { type Job, RETRY_MS, runJob, type Session } from '../src/harness/loop';
import { endingOf, resultOf, usageOf } from '../src/lib';
import { hitLimit, sessionIdOf } from '../src/resume';

// What the loop decides, with a scripted model; the real makers and the program are in harnessProgram.test.ts.

type Step = { text?: string; calls?: string[]; tokens?: number; refused?: boolean; cut?: boolean } | { fail: unknown };
const ID = '40000000-0000-4000-8000-000000000001';

async function play(steps: Step[], over: Partial<Job> = {}) {
  const said: unknown[][] = [];
  const events: Record<string, any>[] = [];
  const waits: number[] = [];
  let saved: Session | null = null;
  const maker: Maker = {
    model: 'm',
    effort: 'high',
    start({ messages, saved: before }) {
      const history: unknown[] = [...(before ?? []), ...messages.map((m) => m.content)];
      said.push(history);
      return {
        async ask({ onText }): Promise<Answer> {
          const step = steps.shift() ?? { text: 'de más' };
          if ('fail' in step) throw step.fail;
          if (step.text) onText(step.text);
          const calls = (step.calls ?? []).map((name, i) => ({ id: `c${i}`, name, input: {} }));
          if (!step.cut) history.push({ said: step.text ?? '', calls: calls.length });
          return { calls, refused: !!step.refused, cut: !!step.cut, tokens: { ...NO_TOKENS, input: step.tokens ?? 10, output: 1 } };
        },
        giveResults: (r: ToolResult[]) => void history.push(...r),
        say: (t) => void history.push(t),
        saved: () => history,
      };
    },
  };
  const ok = await runJob({
    maker,
    system: 's',
    prompt: 'haz esto',
    tools: { specs: [], run: async (name) => ({ content: `${name} hecho`, isError: false }) },
    maxTurns: 10,
    sessionId: ID,
    cwd: '/r',
    emit: (e) => events.push(e),
    save: (s) => (saved = s),
    wait: async (ms) => void waits.push(ms),
    ...over,
  });
  const last = JSON.stringify(events.at(-1));
  return { ok, events, said, waits, last, saved: saved as Session | null };
}

describe('a long job’s loop', () => {
  it('works until it has no more to do, in the lines the runner reads from Claude Code', async () => {
    const r = await play([{ text: 'Miro.', calls: ['Read', 'Grep'] }, { text: 'Hecho.' }]);
    expect(r.ok).toBe(true);
    expect(sessionIdOf(JSON.stringify(r.events[0]))).toBe(ID);
    expect(r.events.map((e) => e.type)).toEqual(['system', 'assistant', 'user', 'assistant', 'result']);
    expect(resultOf(r.last)).toEqual({ ok: true, text: 'Hecho.' });
    expect(endingOf(r.last)).toEqual({ turns: 2, ending: 'success' });
    expect(usageOf(r.last).usage).toMatchObject({ input_tokens: 20, output_tokens: 2 });
  });

  it('stops at its turns with every call answered, so it can be carried on', async () => {
    const r = await play([{ calls: ['Bash'] }, { calls: ['Bash'] }], { maxTurns: 2 });
    expect(r.ok).toBe(false);
    expect(endingOf(r.last)).toEqual({ turns: 2, ending: 'error_max_turns' });
    expect(r.saved?.saved.at(-1)).toMatchObject({ content: 'Bash hecho' });
    const next = await play([{ text: 'Ya.' }], { session: r.saved, prompt: 'sigue' });
    expect(next.said[0]!.slice(0, -1)).toEqual([...r.saved!.saved, 'sigue']);
    expect(next.saved?.prompt).toBe('haz esto');
  });

  it('summarises a conversation that grows too long and goes on from its notes, the job told again', async () => {
    const r = await play([{ calls: ['Bash'], tokens: 500 }, { text: 'mis notas' }, { text: 'Hecho.' }], { contextLimit: 100 });
    expect(r.ok).toBe(true);
    expect(r.said).toHaveLength(2);
    expect(r.said[1]![0]).toMatch(/^haz esto[\s\S]*mis notas$/);
    expect(resultOf(r.last).text).toBe('Hecho.');
    expect(usageOf(r.last).usage).toMatchObject({ input_tokens: 520 });
  });

  it('asks again when the maker is busy or down, and at the end says it is a limit', async () => {
    const busy = { fail: new AiFailure('limited', 'busy') };
    const passes = await play([busy, { fail: Object.assign(new Error('x'), { status: 503 }) }, { text: 'Hecho.' }]);
    expect(passes.ok).toBe(true);
    expect(passes.waits).toEqual(RETRY_MS.slice(0, 2));
    const stays = await play(Array.from({ length: RETRY_MS.length + 1 }, () => busy));
    expect(stays.ok).toBe(false);
    expect(hitLimit(null, stays.last)).toBe(true);
  });

  it('does not ask again what the maker refuses', async () => {
    for (const fail of [Object.assign(new Error('bad'), { status: 400 }), new AiFailure('refused', 'sin saldo')]) {
      const r = await play([{ fail }]);
      expect(r).toMatchObject({ ok: false, waits: [] });
    }
  });

  it('goes on after a cut answer, not for ever, and ends at a refusal', async () => {
    expect((await play([{ text: 'a', cut: true }, { text: 'Hecho.' }])).ok).toBe(true);
    const cuts = await play(Array.from({ length: 9 }, () => ({ text: 'a', cut: true })));
    expect(cuts.ok).toBe(false);
    expect(endingOf(cuts.last).turns).toBe(3);
    expect(resultOf((await play([{ refused: true }])).last).ok).toBe(false);
  });

  it('stopped halfway through its tools, runs no more of them and leaves every call answered', async () => {
    const stop = new AbortController();
    const ran: string[] = [];
    const r = await play([{ calls: ['Uno', 'Dos'] }], {
      signal: stop.signal,
      tools: {
        specs: [],
        run: async (name) => {
          ran.push(name);
          stop.abort();
          return { content: name, isError: false };
        },
      },
    });
    expect(r.ok).toBe(false);
    expect(ran).toEqual(['Uno']);
    expect(r.saved?.saved.slice(-2)).toMatchObject([{ content: 'Uno' }, { isError: true }]);
  });
});
