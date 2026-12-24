import { act, renderHook } from '@testing-library/react-native';
import { useGoToMessage } from '@/lib/hooks/useGoToMessage';

// Loading back to an old message takes a moment: what the person did meanwhile wins.
let arrive: Record<string, (there: boolean) => void> = {};
const reach = (id: string) => new Promise<boolean>((r) => (arrive[id] = r));
const open = async () => {
  arrive = {};
  const { result } = await renderHook(() => useGoToMessage(reach));
  await act(async () => result.current.setSearching(true));
  return result;
};

it('stays where it is when the search is closed before the message arrives', async () => {
  const result = await open();
  await act(async () => void result.current.pick('m1'));
  await act(async () => result.current.setSearching(false));
  await act(async () => arrive.m1!(true));
  expect(result.current.startAt).toBeUndefined();
});

it('goes to the last one picked', async () => {
  const result = await open();
  await act(async () => void result.current.pick('m1'));
  await act(async () => void result.current.pick('m2'));
  await act(async () => arrive.m1!(true));
  expect(result.current).toMatchObject({ searching: true, startAt: undefined });
  await act(async () => arrive.m2!(true));
  expect(result.current).toMatchObject({ searching: false, startAt: 'm2' });
});

describe('a quote or the pinned message', () => {
  const start = async (inList: string[]) => {
    arrive = {};
    const onError = jest.fn();
    const { result } = await renderHook(() => useGoToMessage(reach, undefined, onError));
    const went = jest.fn((id: string) => inList.includes(id));
    result.current.jumpRef.current = went;
    return { result, onError, went };
  };

  it('goes at once to one that is loaded', async () => {
    const { result, went } = await start(['m1']);
    await act(async () => result.current.jumpTo('m1'));
    expect(went).toHaveBeenCalledWith('m1');
    expect(arrive).toEqual({});
    expect(result.current.startAt).toBeUndefined();
  });

  it('loads the chat back to one that is not', async () => {
    const { result, onError } = await start([]);
    await act(async () => result.current.jumpTo('m1'));
    await act(async () => arrive.m1!(true));
    expect(result.current.startAt).toBe('m1');
    expect(onError).not.toHaveBeenCalled();
  });

  it('says so when it is no longer there', async () => {
    const { result, onError } = await start([]);
    await act(async () => result.current.jumpTo('m1'));
    await act(async () => arrive.m1!(false));
    expect(onError).toHaveBeenCalledWith('Ese mensaje ya no está en el chat.');
  });

  it('closes the search to go to it, whose list is not on screen', async () => {
    const { result, went } = await start(['m1']);
    await act(async () => result.current.setSearching(true));
    await act(async () => result.current.jumpTo('m1'));
    expect(went).not.toHaveBeenCalled();
    await act(async () => arrive.m1!(true));
    expect(result.current).toMatchObject({ searching: false, startAt: 'm1' });
  });
});
