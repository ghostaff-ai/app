import type { ImportPlan } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { BUSY_WAITS_MS, bringTexts, bringVoices } from '@/lib/bringChat';

const item = (n: number) => ({ key: `telegram:user1:${n}`, at: '2026-03-01T10:00:00.000Z', author: null, name: 'Ana' });
const texts = (n: number): ImportPlan['texts'] => Array.from({ length: n }, (_, i) => ({ ...item(i), text: 'x' }));
const voices = (n: number): ImportPlan['voices'] => Array.from({ length: n }, (_, i) => ({ ...item(i), file: `${i}.ogg`, durationMs: 1000 }));
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('bringing an export into General', () => {
  it('sends the texts in batches the database takes, in order', async () => {
    const sizes: number[] = [];
    const progress: number[] = [];
    await bringTexts(texts(1100), async (b) => sizes.push(b.length), { alive: () => true, onProgress: (d) => progress.push(d) });
    expect(sizes).toEqual([500, 500, 100]);
    expect(progress).toEqual([500, 1000, 1100]);
  });

  it('stops where it is when the person leaves', async () => {
    let here = true;
    const send = jest.fn(async () => {
      here = false;
    });
    await bringTexts(texts(1100), send, { alive: () => here, onProgress: () => {} });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('brings every voice note once, three at a time, and goes on past one that fails', async () => {
    let now = 0;
    let most = 0;
    const sent: string[] = [];
    const res = await bringVoices(
      voices(10),
      async (v) => {
        most = Math.max(most, ++now);
        sent.push(v.file);
        await tick();
        now -= 1;
        if (v.file === '4.ogg') throw new EngineError('bad_audio', 422, 'no');
      },
      { alive: () => true, onProgress: () => {} },
    );
    expect(res).toEqual({ failed: 1 });
    expect(most).toBe(3);
    expect(new Set(sent).size).toBe(10);
    expect(sent).toHaveLength(10);
  });

  it.each([
    ['the connection went', new EngineError('unreachable', 0, 'x')],
    ['they reached the hour’s limit', new EngineError('too_many', 429, 'x')],
  ])('stops when %s', async (_why, error) => {
    const send = jest.fn(async () => {
      await tick();
      throw error;
    });
    await expect(bringVoices(voices(50), send, { alive: () => true, onProgress: () => {} })).rejects.toBe(error);
    expect(send.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('waits and sends a note again while the transcription service is busy, without counting it as failed', async () => {
    const tries = new Map<string, number>();
    const waits: number[] = [];
    const res = await bringVoices(
      voices(4),
      async (v) => {
        const n = (tries.get(v.file) ?? 0) + 1;
        tries.set(v.file, n);
        await tick();
        if (n <= 2) throw new EngineError('provider_busy', 503, 'x');
      },
      { alive: () => true, onProgress: () => {}, wait: async (ms) => void waits.push(ms) },
    );
    expect(res).toEqual({ failed: 0 });
    expect([...tries.values()]).toEqual([3, 3, 3, 3]);
    expect([...waits].sort((a, b) => a - b)).toEqual([15_000, 15_000, 15_000, 15_000, 30_000, 30_000, 30_000, 30_000]);
  });

  it('counts a note as failed once the service stays busy past every wait', async () => {
    const send = jest.fn(async () => {
      await tick();
      throw new EngineError('provider_busy', 503, 'x');
    });
    const waits: number[] = [];
    await expect(bringVoices(voices(1), send, { alive: () => true, onProgress: () => {}, wait: async (ms) => void waits.push(ms) })).resolves.toEqual({ failed: 1 });
    expect(send).toHaveBeenCalledTimes(BUSY_WAITS_MS.length + 1);
    expect(waits).toEqual(BUSY_WAITS_MS);
  });

  it('stops when several in a row fail, whatever it is', async () => {
    const send = jest.fn(async () => {
      await tick();
      throw new EngineError('provider_unavailable', 502, 'x');
    });
    await expect(bringVoices(voices(50), send, { alive: () => true, onProgress: () => {} })).rejects.toMatchObject({ status: 502 });
    expect(send.mock.calls.length).toBeLessThan(10);
  });
});
