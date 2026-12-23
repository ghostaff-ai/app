// A link opened signed out, from the phone to its screen: how it is heard (cold and warm) and when it is opened.
import { act, renderHook } from '@testing-library/react-native';
import { useHeldLink, useNoteLinks } from '@/lib/hooks/useOpenedLink';
import { forgetLink, type Stage } from '@/lib/openedLink';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
let mockLaunchUrl: string | null = null;
let mockArrives: (e: { url: string }) => void;
jest.mock('expo-linking', () => ({
  getLinkingURL: () => mockLaunchUrl,
  addEventListener: (_: string, f: typeof mockArrives) => {
    mockArrives = f;
    return { remove: () => {} };
  },
}));

type At = { stage: Stage | null; who: string | null };
const open = (at: At) =>
  renderHook(
    ({ stage, who }: At) => {
      useNoteLinks();
      useHeldLink(stage, who);
    },
    { initialProps: at },
  );

beforeEach(() => {
  forgetLink();
  mockPush.mockClear();
  mockLaunchUrl = null;
});

it('opens the link that started the app, once they are in', async () => {
  mockLaunchUrl = 'ghostaff://decision/d1';
  const { rerender } = await open({ stage: null, who: null });
  await rerender({ stage: 'out', who: null });
  await rerender({ stage: 'loading', who: 'ana' });
  expect(mockPush).not.toHaveBeenCalled();
  await rerender({ stage: 'in', who: 'ana' });
  expect(mockPush.mock.calls).toEqual([['/decision/d1']]);
});

it('opens one that arrives while the app waits on the sign-in', async () => {
  const { rerender } = await open({ stage: 'out', who: null });
  await act(async () => mockArrives({ url: 'ghostaff://decision/d1' }));
  // Google's own way back to the app doesn't take its place.
  await act(async () => mockArrives({ url: 'com.googleusercontent.apps.1:/oauth2redirect?code=c' }));
  await rerender({ stage: 'in', who: 'ana' });
  expect(mockPush.mock.calls).toEqual([['/decision/d1']]);
});

it('leaves the router alone with someone already in', async () => {
  mockLaunchUrl = 'ghostaff://decision/d1';
  const { rerender } = await open({ stage: null, who: null });
  await rerender({ stage: 'loading', who: 'ana' });
  await rerender({ stage: 'in', who: 'ana' });
  await act(async () => mockArrives({ url: 'ghostaff://decision/d2' }));
  // Nor later: they sign out, and someone comes in.
  await rerender({ stage: 'out', who: null });
  await rerender({ stage: 'in', who: 'bea' });
  expect(mockPush).not.toHaveBeenCalled();
});
