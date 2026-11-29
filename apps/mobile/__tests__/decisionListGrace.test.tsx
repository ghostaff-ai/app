import { TEXTS } from '@ghostaff/shared';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { LIST_GRACE_MS, useDecided } from '@/lib/hooks/useDecisions';

const mockDecided = jest.fn();
jest.mock('@ghostaff/shared/services', () => ({
  listDecidedDecisions: () => mockDecided(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));

afterEach(() => {
  jest.useRealTimers();
  mockDecided.mockReset();
});

describe('a list of decisions that never loads', () => {
  it('stops spinning after the grace and offers a reload that works', async () => {
    jest.useFakeTimers();
    mockDecided.mockReturnValueOnce(new Promise(() => undefined)).mockResolvedValue([]);
    const { result } = await renderHook(() => useDecided('org1'));
    expect(result.current.loading).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(LIST_GRACE_MS);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe(TEXTS.timeout);

    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.error).toBeNull();
    expect(mockDecided).toHaveBeenCalledTimes(2);
  });

  it('says a database refusal in Spanish, not as it came', async () => {
    mockDecided.mockRejectedValue({ message: 'TypeError: Network request failed', code: '' });
    const { result } = await renderHook(() => useDecided('org1'));
    await waitFor(() => expect(result.current.error).toBe(TEXTS.network));
  });
});
