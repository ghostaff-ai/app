import { act, screen } from '@testing-library/react-native';
import { router, Stack, usePathname } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { lazy, Suspense } from 'react';
import { Text } from 'react-native';
import TabsLayout from '@/app/(app)/(tabs)/_layout';
import Decisiones from '@/app/(app)/(tabs)/decisiones';
import { clearCache, setCacheOwner } from '@/lib/cache';
import { useAgentsNow } from '@/lib/hooks/usePlan';
import { useTeam } from '@/lib/hooks/useTeam';

// What the tabs' layout reads for the number on Decisiones, with the real router: the tabs stay mounted under a
// chat, so a chat that opens over them must read nothing for it, and coming back to a tab must read once, since what
// was answered meanwhile may not have said so. Equipo and Plan stand here as the hooks their screens read the
// decisions with; Decisiones is the real screen.

const mockDecisions = jest.fn<Promise<unknown[]>, unknown[]>();
const mockTrayItems = jest.fn<Promise<number>, unknown[]>();
let mockDesktop = false;
/** The space the person is in, which tells who draws it when it changes. */
const mockOrg = {
  id: 'o1',
  listeners: new Set<() => void>(),
  set(id: string) {
    this.id = id;
    this.listeners.forEach((f) => f());
  },
  use(): string {
    return jest.requireActual('react').useSyncExternalStore(
      (f: () => void) => {
        mockOrg.listeners.add(f);
        return () => mockOrg.listeners.delete(f);
      },
      () => mockOrg.id,
    );
  },
};
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listOpenDecisions: (...a: unknown[]) => mockDecisions(...a),
      countTrayItems: (...a: unknown[]) => mockTrayItems(...a),
      listHeldQuestions: async () => [],
      listPendingActions: async () => [],
      listPhotoProposals: async () => [],
      listMySnoozes: async () => ({}),
      listMyActionSnoozes: async () => ({}),
      listAskedDecisions: async () => new Set(),
      listTrays: async () => [],
      listPrograms: async () => [],
      listWorkingAgents: async () => new Set(),
    },
    { real: ['sortInbox'] },
  ),
);
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => mockDesktop }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: mockOrg.use(), name: 'Órdago', kind: 'company', role: 'member' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }) }));
jest.mock('@/lib/push/PushProvider', () => ({ usePush: () => ({ setOnScreen: () => {}, leaveScreen: () => {} }) }));
jest.mock('@/components/SpacesMenu', () => ({ SpacesMenu: () => null, SpaceButton: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null, useConnections: () => ({ items: [], loaded: true, error: null, reload: mockNothing }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [], ready: true, reload: mockNothing }) }));
jest.mock('@/lib/hooks/useChat', () => ({
  useThreads: () => ({ threads: [], reload: mockNothing }),
  useMembers: () => ({ members: [], ready: true, reload: mockNothing }),
  useMyLevels: () => ({ levels: {}, ready: true }),
}));
jest.mock('@/lib/hooks/useFirstHello', () => ({ useFirstHello: () => {} }));
const mockNothing = async () => {};

const Equipo = () => {
  useTeam({ withStatus: true });
  return <Text>Equipo aquí</Text>;
};
const PlanScreen = () => {
  useAgentsNow(mockOrg.use());
  return <Text>Plan aquí</Text>;
};
// Its code arrives after the path has changed, as a tab's does on the web the first time.
const planCode = () => lazy(() => new Promise<{ default: typeof PlanScreen }>((r) => setTimeout(() => r({ default: PlanScreen }), 20)));
let PlanCode = planCode();
const Plan = () => (
  <Suspense>
    <PlanCode />
  </Suspense>
);
const routes = {
  _layout: () => <Stack />,
  '(app)/_layout': { unstable_settings: { anchor: '(tabs)' }, default: () => <Stack /> },
  '(app)/(tabs)/_layout': TabsLayout,
  '(app)/(tabs)/index': Equipo,
  '(app)/(tabs)/decisiones': Decisiones,
  '(app)/(tabs)/plan': Plan,
  '(app)/(tabs)/empresa/_layout': () => <Stack />,
  '(app)/(tabs)/empresa/index': () => <Text>Empresa aquí</Text>,
  '(app)/(tabs)/empresa/cuenta': () => <Text>Cuenta aquí</Text>,
  '(app)/chat/[agent]': function Chat() {
    return <Text>Chat en {usePathname()}</Text>;
  },
};

/** Lets every read land; the router testing library runs on fake timers. */
const settle = () => act(async () => void (await jest.advanceTimersByTimeAsync(50)));
/** Runs `move` and gives how many times each was read for it. */
async function reads(move: () => unknown) {
  mockDecisions.mockClear();
  mockTrayItems.mockClear();
  await act(async () => void (await move()));
  await settle();
  return { decisions: mockDecisions.mock.calls.length, trays: mockTrayItems.mock.calls.length };
}
const open = (initialUrl: string) => reads(() => renderRouter(routes, { initialUrl }));

beforeEach(async () => {
  mockDesktop = false;
  mockOrg.id = 'o1';
  PlanCode = planCode();
  mockDecisions.mockReset().mockResolvedValue([]);
  mockTrayItems.mockReset().mockResolvedValue(0);
  setCacheOwner(null);
  await clearCache();
  setCacheOwner('u');
});

it('reads both once as the app opens', async () => {
  expect(await open('/')).toEqual({ decisions: 1, trays: 1 });
});

it('reads nothing when a chat opens over any tab, and once on the way back to it', async () => {
  await open('/');
  for (const tab of ['/', '/decisiones', '/plan', '/empresa'] as const) {
    if (tab !== '/') await reads(() => router.navigate(tab));
    expect([tab, await reads(() => router.push('/chat/a1'))]).toEqual([tab, { decisions: 0, trays: 0 }]);
    expect(screen.getByText('Chat en /chat/a1')).toBeOnTheScreen();
    expect([tab, await reads(() => router.back())]).toEqual([tab, { decisions: 1, trays: 1 }]);
    expect(screen).toHavePathname(tab);
  }
});

it('reads once on the first visit to each tab, and on the next', async () => {
  await open('/');
  for (const tab of ['/plan', '/decisiones', '/empresa', '/', '/plan', '/decisiones', '/empresa'] as const)
    expect([tab, await reads(() => router.navigate(tab))]).toEqual([tab, { decisions: 1, trays: 1 }]);
});

it('reads nothing for a page over Empresa, and both again back on it', async () => {
  await open('/empresa');
  expect(await reads(() => router.push('/empresa/cuenta'))).toEqual({ decisions: 0, trays: 0 });
  expect(await reads(() => router.back())).toEqual({ decisions: 1, trays: 1 });
});

it('shows on the bar what came to wait while a chat was open', async () => {
  await open('/empresa');
  expect(screen.queryByTestId('tab-dot-decisiones')).toBeNull();
  await reads(() => router.push('/chat/a1'));
  mockTrayItems.mockResolvedValue(2);
  await reads(() => router.back());
  expect(screen.getByRole('tab', { name: 'Decisiones, 2 te esperan' })).toBeOnTheScreen();
});

it('counts another space’s when the space changes with the tab the same', async () => {
  await open('/empresa');
  expect(await reads(() => mockOrg.set('o2'))).toEqual({ decisions: 1, trays: 1 });
  expect(mockTrayItems).toHaveBeenLastCalledWith(expect.anything(), 'o2');
});

it('counts nothing on a desktop, where the sidebar does', async () => {
  mockDesktop = true;
  expect(await open('/empresa')).toEqual({ decisions: 0, trays: 0 });
  expect(await reads(() => router.push('/chat/a1'))).toEqual({ decisions: 0, trays: 0 });
  expect(await reads(() => router.back())).toEqual({ decisions: 0, trays: 0 });
});
