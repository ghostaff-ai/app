import { act, renderHook } from '@testing-library/react-native';
import { FLOW_WORD_MS, useFlowingText } from '@/components/chat/working/useFlowingText';

// The words of a reply flow in at a reading pace (agent-working-look.md,
// decision 3), catching up when much arrives at once; a reply that was
// already finished, or a phone that asks for less motion, shows it whole.

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe('useFlowingText', () => {
  it('shows a reply that was not live whole, with no caret', async () => {
    const { result } = await renderHook(() => useFlowingText('uno dos tres', { live: false, working: false }));
    expect(result.current).toEqual({ shown: 'uno dos tres', caret: false });
  });

  it('shows it whole when the phone asks for less motion', async () => {
    const { result } = await renderHook(() => useFlowingText('uno dos tres', { live: true, working: true, still: true }));
    expect(result.current.shown).toBe('uno dos tres');
  });

  it('lets a live reply in word by word, with the caret at its end', async () => {
    const { result } = await renderHook(() => useFlowingText('uno dos tres cuatro', { live: true, working: true }));
    expect(result.current.shown).toBe('');
    await advance(FLOW_WORD_MS * 2);
    expect(result.current.shown).toBe('uno dos ');
    expect(result.current.caret).toBe(true);
    await advance(FLOW_WORD_MS * 2);
    expect(result.current.shown).toBe('uno dos tres cuatro');
  });

  it('carries on from where it was as more text arrives', async () => {
    const { result, rerender } = await renderHook(({ text }: { text: string }) => useFlowingText(text, { live: true, working: true }), {
      initialProps: { text: 'uno dos' },
    });
    await advance(FLOW_WORD_MS * 2);
    expect(result.current.shown).toBe('uno dos');
    await rerender({ text: 'uno dos tres' });
    await advance(FLOW_WORD_MS);
    expect(result.current.shown).toBe('uno dos tres');
  });

  it('catches up within a second when much arrives at once', async () => {
    const { result } = await renderHook(() => useFlowingText(words(200), { live: true, working: true }));
    await advance(1000);
    expect(result.current.shown).toBe(words(200));
  });

  it('drops the caret once the reply is finished and all of it shows', async () => {
    const { result, rerender } = await renderHook(({ working }: { working: boolean }) => useFlowingText('uno dos', { live: true, working }), {
      initialProps: { working: true },
    });
    await advance(FLOW_WORD_MS * 2);
    expect(result.current.caret).toBe(true);
    await rerender({ working: false });
    expect(result.current).toEqual({ shown: 'uno dos', caret: false });
  });
});
