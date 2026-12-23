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
