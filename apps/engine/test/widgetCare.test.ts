import { describe, expect, it } from 'vitest';
import { CROWDED, widgetLine, widgetNeed, widgetsNow, type WidgetsNow } from '../src/widgetCare';

const now = new Date('2026-12-17T08:00:00Z');
const has = (over: Partial<WidgetsNow> = {}): WidgetsNow => ({ count: 3, updatedAt: '2026-12-16T08:00:00Z', proposing: false, unstyled: false, ...over });

describe('what an agent’s widgets need', () => {
  it('is nothing with a few, up to date', () => {
    expect(widgetNeed(has(), now)).toBeNull();
    expect(widgetLine(has(), now)).toBeNull();
    expect(widgetNeed(has({ updatedAt: '2026-12-10T08:00:00Z' }), now)).toBeNull();
  });

  it('is the first one, a refresh, a second one or a tidy-up', () => {
    expect(widgetNeed(null, now)).toBe('none_yet');
    expect(widgetNeed(has({ count: 0 }), now)).toBe('none_yet');
    expect(widgetNeed(has({ updatedAt: '2026-12-10T07:59:59Z' }), now)).toBe('out_of_date');
    expect(widgetNeed(has({ count: 1 }), now)).toBe('only_one');
    expect(widgetNeed(has({ count: CROWDED }), now)).toBe('too_many');
    expect(widgetLine(has({ updatedAt: '2026-12-02T08:00:00Z' }), now)).toContain('2026-12-02');
    expect(widgetLine(has({ count: 11 }), now)).toContain('11 widgets');
  });

  it('waits for the person while one it proposed waits for them', () => {
    expect(widgetNeed(has({ count: 0, proposing: true }), now)).toBeNull();
    expect(widgetNeed(has({ count: 1, proposing: true }), now)).toBeNull();
    // Old numbers are old all the same.
    expect(widgetNeed(has({ updatedAt: '2026-12-01T08:00:00Z', proposing: true }), now)).toBe('out_of_date');
  });

  it('asks for a look of its own, last of all, while some widget has none (widget-look.md)', () => {
    expect(widgetNeed(has({ unstyled: true }), now)).toBe('unstyled');
    expect(widgetLine(has({ unstyled: true }), now)).toContain('`aspecto`');
    expect(widgetNeed(has({ unstyled: true, updatedAt: '2026-12-01T08:00:00Z' }), now)).toBe('out_of_date');
    const row = { drawn_proposal: null, updated_at: '2026-12-16T08:00:00Z' };
    expect(widgetsNow({ ...row, drawn_blocks: [{ kind: 'figure', look: { size: 'small' } }, { kind: 'list' }] }).unstyled).toBe(true);
    expect(widgetsNow({ ...row, drawn_blocks: [{ kind: 'figure', look: { size: 'small' } }] }).unstyled).toBe(false);
  });
});
