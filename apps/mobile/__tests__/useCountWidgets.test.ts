import type { AgentPhoto } from '@ghostaff/shared';
import { renderHook } from '@testing-library/react-native';
import { useCountWidgets } from '@/lib/hooks/useCountWidgets';

const mockTrack = jest.fn(async (..._: unknown[]) => {});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({ trackEvent: (...a: unknown[]) => mockTrack(...a) }));

const photo = (n: number) => ({ blocks: Array(n).fill({}), proposal: null }) as unknown as AgentPhoto;

it('counts an agent’s widgets each time they come on screen, and an empty page never', async () => {
  const { rerender } = await renderHook(({ p, shown }: { p: AgentPhoto | null; shown: boolean }) => useCountWidgets('o', 'a', p, shown, 'phone'), { initialProps: { p: null, shown: true } });
  await rerender({ p: photo(0), shown: true });
  await rerender({ p: photo(2), shown: false });
  expect(mockTrack).not.toHaveBeenCalled();
  await rerender({ p: photo(2), shown: true });
  await rerender({ p: photo(3), shown: true });
  expect(mockTrack.mock.calls).toEqual([[{}, 'o', 'widgets_viewed', { place: 'phone' }]]);
  await rerender({ p: photo(3), shown: false });
  await rerender({ p: photo(3), shown: true });
  expect(mockTrack).toHaveBeenCalledTimes(2);
});
