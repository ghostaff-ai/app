import { growthOf } from '@ghostaff/shared';
import { fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { GrowthLine } from '@/components/growth/GrowthLine';
import { useGrowthGain } from '@/lib/hooks/useGrowth';

// The «+1» in Dirección's chat (direccion-goes-after-you.md, decision 8): only what grew while it is open, until the person writes again.

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices());

const of = (notes: number, routines = 0) => growthOf({ notes, accounts: 0, ways: 0, agents: 0, routines, rules: 0 });
type Props = { org: string; growth: ReturnType<typeof of> | null; answered: boolean; turn: string };
const watch = (initialProps: Props) => renderHook((p: Props) => useGrowthGain(p.org, p.growth, p.answered, p.turn), { initialProps });

it('says nothing of what was there on opening, nor of what grew since the phone last kept it', async () => {
  const { result, rerender } = await watch({ org: 'o', growth: of(2), answered: false, turn: 'm1' });
  await rerender({ org: 'o', growth: of(9), answered: true, turn: 'm1' });
  expect(result.current).toBeNull();
});

it('tells what grew and the level it reached, until the person writes again', async () => {
  const { result, rerender } = await watch({ org: 'o', growth: of(2), answered: true, turn: 'm1' });
  await rerender({ org: 'o', growth: of(3), answered: true, turn: 'm1' });
  expect(result.current).toEqual({ gains: [{ measure: 'knows', by: 1 }], level: 3 });
  await rerender({ org: 'o', growth: of(3), answered: true, turn: 'm2' });
  expect(result.current).toBeNull();
  await rerender({ org: 'o', growth: of(4), answered: true, turn: 'm2' });
  expect(result.current).toEqual({ gains: [{ measure: 'knows', by: 1 }], level: null });
});

it('never takes one space’s growth for another’s', async () => {
  const { result, rerender } = await watch({ org: 'o', growth: of(2), answered: true, turn: 'm1' });
  await rerender({ org: 'p', growth: of(8), answered: true, turn: 'm1' });
  expect(result.current).toBeNull();
});

it('names the bar and the level, and opens where they come from', async () => {
  await render(<GrowthLine gain={{ gains: [{ measure: 'does', by: 1 }], level: 4 }} />);
  fireEvent.press(screen.getByText('+1 en «Lo que hace solo» · Nivel 4'));
  expect(router.push).toHaveBeenCalledWith('/empresa/memoria');
});
