import { describe, expect, it } from 'vitest';
import { type OwnRun, takeNothingWhy, withoutWork } from '../src/nothingToDo';

const run = (over: Partial<OwnRun> = {}): OwnRun => ({ origin: 'schedule', state: 'done', nothing_why: null, noteworthy: false, pushed_code: false, pushed_work: false, decisions_opened: 0, ...over });
const short = (over: Partial<OwnRun> = {}) => run({ nothing_why: 'no_approved_work', ...over });
const times = (n: number, r: OwnRun) => Array.from({ length: n }, () => r);

describe('an agent left without work', () => {
  it('is one most of whose own runs found nothing, its reasons beside what they left', () => {
    // Ghostaff's Desarrollo, 16 to 22 December 2026: one run in seventeen pushed code, and files in the record say nothing.
    expect(withoutWork([...times(13, short()), short({ pushed_work: true }), short({ nothing_why: 'waiting_outside' }), short({ nothing_why: 'all_done' }), run({ pushed_code: true, pushed_work: true, noteworthy: true })])).toEqual({
      ownRuns: 17,
      foundNothing: 16,
      reasons: { no_approved_work: 14, waiting_outside: 1, all_done: 1 },
      contradicted: 0,
      left: { code: 1, filesOnly: 1, decisions: 0, told: 1 },
    });
  });

  it('does not take a run’s word when it left code or a decision', () => {
    expect(withoutWork([short(), short(), short({ pushed_code: true }), short({ decisions_opened: 1 })])).toMatchObject({ foundNothing: 2, contradicted: 2 });
    expect(withoutWork(times(4, short({ pushed_code: true })))).toBeNull();
  });

  it('is not one that worked more than half the time, had a single empty run, or finished everything', () => {
    expect(withoutWork([...times(2, short()), ...times(3, run())])).toBeNull();
    expect(withoutWork([...times(2, short()), ...times(2, run())])).not.toBeNull();
    expect(withoutWork([short()])).toBeNull();
    expect(withoutWork(times(5, short({ nothing_why: 'all_done' })))).toBeNull();
  });

  it('counts only the runs it made on its own that finished, and none that gave no reason', () => {
    expect(withoutWork([...times(3, short({ origin: 'person' })), ...times(3, short({ state: 'failed' })), short()])).toBeNull();
    expect(withoutWork([short({ origin: 'fill' }), short()])).not.toBeNull();
    expect(withoutWork(times(9, run()))).toBeNull();
    expect(withoutWork([])).toBeNull();
  });
});

describe('the reason a run ends with', () => {
  const quiet = (why: string | null) => ({ text: 'SIN NOVEDAD', why });
  it.each([
    ['SIN NOVEDAD\n<sin_trabajo>all_done</sin_trabajo>', quiet('all_done')],
    ['SIN NOVEDAD <sin_trabajo>all_done</sin_trabajo>', quiet('all_done')],
    ['SIN NOVEDAD\nMotivo: `<sin_trabajo>all_done</sin_trabajo>`', quiet('all_done')],
    ['<sin_trabajo>all_done</sin_trabajo>\n<nivel>informa</nivel>', quiet('all_done')],
    // Badly closed: never posted as it came.
    ['SIN NOVEDAD\n<sin_trabajo>no_approved_work', quiet('no_approved_work')],
    ['SIN NOVEDAD\n<sin_trabajo>no_approved_work</sin_trabajo', quiet('no_approved_work')],
    ['SIN NOVEDAD\n<sin_trabajo>no_approved_work<sin_trabajo>', quiet('no_approved_work')],
    ['SIN NOVEDAD\n<sin_trabajo>Ana dice que se va</sin_trabajo>', quiet(null)],
  ])('leaves nothing to tell in %j', (said, out) => {
    expect(takeNothingWhy(said)).toEqual(out);
  });

  it('takes only its own line, never news that names the tag', () => {
    const news = 'He arreglado cómo se lee `<sin_trabajo>`.\n\nPR 900 abierto: falta tu sí.';
    expect(takeNothingWhy(`${news}\n<sin_trabajo>waiting_person</sin_trabajo>`)).toEqual({ text: news, why: 'waiting_person' });
    expect(takeNothingWhy(news)).toEqual({ text: news, why: null });
  });
});
