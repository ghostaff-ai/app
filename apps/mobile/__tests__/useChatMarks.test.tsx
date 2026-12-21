import type { ChatMark } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { useChatMarks } from '@/lib/hooks/useChatMarks';

// Equipo's marks (chat-like-whatsapp.md, 2026-12-12): only the newest answer, for the organisation on screen, is kept.

const mockList = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { the: 'client' } }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ listChatMarks: (...a: unknown[]) => mockList(...a) }));

const mark = (agentId: string): ChatMark => ({ agentId, pinnedAt: '2026-12-12T10:00:00Z', unread: false, muted: null });

function deferred<T>() {
  let resolve: (v: T) => void = () => {};
  let reject: (e: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => mockList.mockReset());

describe('useChatMarks', () => {
  it('reads the organisation\'s marks', async () => {
    mockList.mockResolvedValueOnce([mark('a')]);
    const { result } = await renderHook(() => useChatMarks('o1'));
    await act(async () => result.current.reload());
    expect(mockList).toHaveBeenCalledWith({ the: 'client' }, 'o1');
    expect(result.current.marks).toEqual([mark('a')]);
    expect(result.current.failed).toBe(false);
  });

  it('drops an older answer that arrives after a newer one', async () => {
    const first = deferred<ChatMark[]>();
    const second = deferred<ChatMark[]>();
    mockList.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = await renderHook(() => useChatMarks('o1'));
    let a: Promise<void> = Promise.resolve();
    let b: Promise<void> = Promise.resolve();
    await act(async () => {
      a = result.current.reload();
      b = result.current.reload();
    });
    await act(async () => {
      second.resolve([mark('new')]);
      await b;
      first.resolve([mark('old')]);
      await a;
    });
    expect(result.current.marks).toEqual([mark('new')]);
  });

  it('keeps nothing of the last organisation once another is on screen, not even its late answer or failure', async () => {
    const late = deferred<ChatMark[]>();
    const failing = deferred<ChatMark[]>();
    mockList.mockResolvedValueOnce([mark('o1-a')]).mockReturnValueOnce(late.promise).mockReturnValueOnce(failing.promise);
    const { result, rerender } = await renderHook(({ org }: { org: string }) => useChatMarks(org), { initialProps: { org: 'o1' } });
    await act(async () => result.current.reload());
    expect(result.current.marks).toEqual([mark('o1-a')]);
    let stale: Promise<void> = Promise.resolve();
    let staleFail: Promise<void> = Promise.resolve();
    await act(async () => {
      stale = result.current.reload();
    });
    const oldReload = result.current.reload;
    await rerender({ org: 'o2' });
    expect(result.current.marks).toEqual([]);
    await act(async () => {
      staleFail = oldReload();
      late.resolve([mark('o1-late')]);
      failing.reject(new Error('offline'));
      await stale;
      await staleFail;
    });
    expect(result.current.marks).toEqual([]);
    expect(result.current.failed).toBe(false);
  });

  it('says when they could not be read', async () => {
    mockList.mockRejectedValueOnce(new Error('offline'));
    const { result } = await renderHook(() => useChatMarks('o1'));
    await act(async () => result.current.reload());
    expect(result.current.failed).toBe(true);
  });

  it('changes one chat\'s marks at once, and a read from before the change does not undo it', async () => {
    mockList.mockResolvedValueOnce([mark('a')]);
    const { result } = await renderHook(() => useChatMarks('o1'));
    await act(async () => result.current.reload());
    const stale = deferred<ChatMark[]>();
    mockList.mockReturnValueOnce(stale.promise);
    let reading: Promise<void> = Promise.resolve();
    await act(async () => {
      reading = result.current.reload();
    });
    await act(async () => {
      result.current.change('a', { pinnedAt: null, muted: 'always' });
      result.current.change(null, { unread: true });
    });
    expect(result.current.marks).toEqual([
      { agentId: 'a', pinnedAt: null, unread: false, muted: 'always' },
      { agentId: null, pinnedAt: null, unread: true, muted: null },
    ]);
    await act(async () => {
      stale.resolve([mark('a')]);
      await reading;
    });
    expect(result.current.marks[0]).toMatchObject({ agentId: 'a', muted: 'always' });
  });
});
