import { renderHook } from '@testing-library/react-native';
import { useCountScreens } from '@/lib/hooks/useCountScreens';

const mockTrack = jest.fn();
let mockPath = '/decisiones';
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({ trackScreen: (...a: unknown[]) => mockTrack(...a) }));

beforeEach(() => {
  mockPath = '/decisiones';
  mockTrack.mockReset().mockResolvedValue(undefined);
});

it('counts the screen of the active organisation', async () => {
  await renderHook(() => useCountScreens('org-1'));
  expect(mockTrack).toHaveBeenCalledWith({}, 'org-1', 'decisiones');
});

it('counts nothing before an organisation is open, nor on an uncounted path', async () => {
  await renderHook(() => useCountScreens(null));
  mockPath = '/bienvenida';
  await renderHook(() => useCountScreens('org-1'));
  expect(mockTrack).not.toHaveBeenCalled();
});

it('logs a visit that could not be counted and lets the screen go on', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockTrack.mockRejectedValue(new Error('offline'));
  await renderHook(() => useCountScreens('org-1'));
  await new Promise((r) => setTimeout(r, 0));
  expect(warn).toHaveBeenCalledWith('[usage] visit not counted', 'decisiones', expect.any(Error));
  warn.mockRestore();
});
