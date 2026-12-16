import { AiFailure, type Answer, type Maker, type ToolResult } from '@ghostaff/harness';
import { NO_TOKENS } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { type Job, MAX_PICTURE_CHARS, RETRY_MS, runJob, type Session } from '../src/harness/loop';
import { endingOf, resultOf } from '../src/lib';
import { usedBy } from '../src/usage';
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
    expect(usedBy(r.last)?.tokens).toMatchObject({ input: 20, output: 2 });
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
    expect(usedBy(r.last)?.tokens).toMatchObject({ input: 520 });
  });

  it('keeps what it was told when it carried on, once it summarises', async () => {
    const before: Session = { id: ID, model: 'm', prompt: 'haz esto', saved: ['lo de antes'] };
    const r = await play([{ calls: ['Bash'], tokens: 500 }, { text: 'mis notas' }, { text: 'Hecho.' }], { contextLimit: 100, session: before, prompt: 'ahora pregunta antes' });
    expect(r.said[1]![0]).toMatch(/^haz esto[\s\S]*ahora pregunta antes[\s\S]*mis notas$/);
    expect(r.saved?.prompt).toBe('haz esto');
  });

  it('cuts a round’s results to the room left and summarises, so the summary can still be asked for', async () => {
    const run = async () => ({ content: 'x'.repeat(60_000), isError: false });
    const r = await play([{ calls: ['A', 'B', 'C', 'D'], tokens: 139_000 }, { text: 'mis notas' }, { text: 'Hecho.' }], { tools: { specs: [], run } });
    expect(r.ok).toBe(true);
    const given = r.said[0]!.filter((m) => (m as ToolResult).id) as ToolResult[];
    expect(given).toHaveLength(4);
    expect(given.reduce((n, g) => n + g.content.length, 0)).toBeLessThan(41_000 * 2.5 + 400);
    expect(r.said[1]![0]).toContain('mis notas');
  });

  it('starts over from its notes when its pictures weigh too much, and says which it leaves out', async () => {
    const picture = { mediaType: 'image/png' as const, data: 'x'.repeat(MAX_PICTURE_CHARS * 0.8) };
    const run = async () => ({ content: 'foto', isError: false, images: [picture] });
    const r = await play([{ calls: ['A', 'B', 'C'] }, { text: 'mis notas' }, { text: 'Hecho.' }], { tools: { specs: [], run } });
    const given = r.said[0]!.filter((m) => (m as ToolResult).id) as ToolResult[];
    expect(given.map((g) => g.images?.length ?? 0)).toEqual([1, 1, 0]);
    expect(given[2]!.content).toContain('sin enseñar');
    expect(r.said[1]![0]).toContain('mis notas');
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
