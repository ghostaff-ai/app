import { TEXTS } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { useActionError } from '@/lib/hooks/useActionError';

let mockBack: () => void = () => {};
jest.mock('@/lib/connection', () => ({ useOnBack: (f: () => void) => (mockBack = f) }));

it('forgets that there was no connection once it is back, and nothing else', async () => {
  const { result } = await renderHook(() => useActionError());
  await act(async () => result.current[1](TEXTS.network));
  expect(result.current[0]).toBe(TEXTS.network);
  await act(async () => mockBack());
  expect(result.current[0]).toBeNull();
  await act(async () => result.current[1]('No puedes escribir en esta conversación.'));
  await act(async () => mockBack());
  expect(result.current[0]).toBe('No puedes escribir en esta conversación.');
});
