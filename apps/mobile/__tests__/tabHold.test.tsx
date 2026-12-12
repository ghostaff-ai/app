import * as Haptics from 'expo-haptics';
import { renderHook } from '@testing-library/react-native';
import { useTabHold } from '@/lib/tabHold';

// The native module stands in here: it says which tab was held, by its label.
let mockListener: ((e: { label: string }) => void) | null = null;
const mockStart = jest.fn();
const mockRemove = jest.fn();
jest.mock('@/modules/tab-hold', () => ({
  tabHold: {
    start: () => mockStart(),
    addListener: (_: string, l: (e: { label: string }) => void) => {
      mockListener = l;
      return { remove: () => mockRemove() };
    },
  },
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));

describe('useTabHold', () => {
  it('starts listening, and calls back only for its own tab, with a tap of the phone', async () => {
    const onHold = jest.fn();
    const { unmount, rerender } = await renderHook(({ label }: { label: string }) => useTabHold(label, onHold), { initialProps: { label: 'Empresa' } });
    expect(mockStart).toHaveBeenCalledTimes(1);
    mockListener!({ label: 'Equipo' });
    expect(onHold).not.toHaveBeenCalled();
    mockListener!({ label: 'Empresa' });
    expect(onHold).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    // In a personal space the tab is called Perfil.
    await rerender({ label: 'Perfil' });
    mockListener!({ label: 'Perfil' });
    expect(onHold).toHaveBeenCalledTimes(2);
    await unmount();
    expect(mockRemove).toHaveBeenCalled();
  });
});
