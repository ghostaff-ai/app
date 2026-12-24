import type { ChatMessage } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import Chat from '@/app/(app)/chat/[agent]';
import General from '@/app/(app)/general';
import { clearCache } from '@/lib/cache';

// A chat opens with its latest messages (CHAT_PAGE); scrolling up brings the ones before, to its first, in General
// and in an agent's chat alike. The screens are mounted whole: what was missing was the screen asking for them.

const start = Date.parse('2026-12-01T00:00:00Z');
const mockMsg = (n: number): ChatMessage =>
  ({ id: `m${n}`, threadId: 't', authorKind: 'person', authorUserId: 'bea', authorAgentId: null, authorName: 'Bea', parts: [{ type: 'text', text: `mensaje ${n}` }], state: 'done', steps: [], createdAt: new Date(start + n * 60_000).toISOString() }) as ChatMessage;
const mockAll = Array.from({ length: 700 }, (_, n) => mockMsg(n));

/** What the screen hands the list: its rows, and what to do at the top. Nothing is drawn. */
let mockListProps: { data: { key: string }[]; onStartReached?: () => void; maintainVisibleContentPosition?: unknown };
const mockGoes = jest.fn();
jest.mock('@legendapp/list/react-native', () => {
  const React = require('react');
  return {
    LegendList: React.forwardRef((props: typeof mockListProps, ref: unknown) => {
      React.useImperativeHandle(ref, () => ({ scrollToIndex: ({ index }: { index: number }) => mockGoes(props.data[index]!.key), scrollToEnd: () => {} }));
      mockListProps = props;
      return null;
    }),
  };
});
const shown = () => mockListProps.data.map((r) => r.key).filter((k) => /^m\d+$/.test(k));

let mockParams: Record<string, string> = {};
let mockPinned: string | null = null;
let mockLevels: () => Promise<Record<string, string>> = async () => ({ dir: 'talk' });
afterEach(() => {
  mockPinned = null;
  mockLevels = async () => ({ dir: 'talk' });
  clearCache();
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } } }), accessToken: async () => 't' }));
jest.mock('@/lib/org/ActiveOrgContext', () => {
  const active = { id: 'o', name: 'Órdago', role: 'owner', kind: 'company' };
  return { useActiveOrg: () => ({ active }) };
});
jest.mock('@/lib/push/PushProvider', () => {
  const setOnScreen = () => {};
  return { usePush: () => ({ permission: 'granted', setOnScreen, ask: async () => {} }) };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), setParams: jest.fn() },
  Stack: { Screen: ({ options }: { options: { headerRight: () => ReactNode } }) => options.headerRight() },
  useFocusEffect: (f: () => void) => require('react').useEffect(f, [f]),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));
// The menu as its buttons: the agent's chat has its search there.
jest.mock('@/components/chat/ChatMenu', () => {
  const { Pressable } = require('react-native');
  return { ChatMenu: ({ items }: { items: { key: string; title: string; onPress: () => void }[] }) => items.map((i) => <Pressable key={i.key} accessibilityLabel={i.title} onPress={i.onPress} />) };
});
jest.mock('@/components/agent/AgentPage', () => ({ AgentPage: () => null }));
jest.mock('@/components/agent/SwapPanes', () => ({ SwapPanes: ({ chat }: { chat: ReactNode }) => chat, useSwapDrag: () => null }));
jest.mock('@/components/chat/Composer', () => {
  const { Text } = require('react-native');
  return { Composer: () => <Text>escribe</Text>, ReadOnlyComposer: () => <Text>Solo lectura</Text>, UnknownComposer: jest.requireActual('@/components/chat/Composer').UnknownComposer };
});
jest.mock('@/lib/share/incoming', () => ({ useIncomingShare: () => ({ share: null, clear: () => {} }), refusedLine: () => '' }));
// The last two live in settings.ts, which loads after the fake is asked for: given here.
jest.mock('@ghostaff/shared/services', () => ({
  ...require('@/test/fakeServices').fakeServices({
    listAgents: async () => [{ id: 'dir', orgId: 'o', name: 'Dirección', slug: 'direccion', ghost: 'base', isMain: true, accounts: null, role: 'main' }],
    listMembers: async () => [{ userId: 'ana', displayName: 'Ana', role: 'owner' }],
    myAgentLevels: () => mockLevels(),
    listThreads: async (_c: unknown, _o: string, agentId?: string) => [{ id: 't', kind: agentId ? 'agent' : 'general', agentId: agentId ?? null }],
    listConnections: async () => [],
    listRoutines: async () => [],
    listWaysIn: async () => [],
    offerInterview: async () => {},
    getThread: async () => ({ id: 't', agentId: 'dir', kind: 'agent', pinnedMessage: mockPinned }),
    getMessage: async (_c: unknown, _t: string, id: string) => mockAll.find((m) => m.id === id) ?? null,
    listMessages: async (_c: unknown, _t: string, limit = 300, before: string | null = null) => mockAll.filter((m) => !before || m.createdAt <= before).slice(-limit),
    listMessagesBackTo: async (_c: unknown, _t: string, id: string, before: string) => mockAll.filter((m) => m.createdAt >= mockAll.find((x) => x.id === id)!.createdAt && m.createdAt <= before),
    searchMessages: async (_c: unknown, _t: string, query: string, from: { createdAt: string }) => ({ found: mockAll.filter((m) => m.createdAt <= from.createdAt && `mensaje ${m.id.slice(1)}` === query), next: null }),
    myReadMark: async () => null,
    markThreadRead: async () => {},
    readByAllUntil: async () => null,
    listReactions: async () => [],
    subscribeToReactions: () => () => {},
    subscribeToThread: () => () => {},
    joinTyping: () => ({ say: () => {}, leave: () => {} }),
  }),
  isMainAgent: (a: { isMain?: boolean }) => !!a.isMain,
  agentJob: () => 'Dirige',
}));

const open = async (Screen: () => ReactNode, params: Record<string, string> = {}) => {
  mockParams = { agent: 'dir', ...params };
  await render(<Screen />);
  for (let i = 0; i < 3; i++) await act(async () => {});
};
const reachTop = () => act(async () => mockListProps.onStartReached?.());

it.each([
  ['General', General],
  ["an agent's chat", Chat],
])('%s goes back to its first message as the person scrolls up', async (_name, Screen) => {
  await open(Screen);
  expect(shown()).toHaveLength(300);
  await reachTop();
  await reachTop();
  expect(shown()).toEqual(mockAll.map((m) => m.id));
  expect(mockListProps.onStartReached).toBeUndefined();
});

it("an agent's chat opened at an old message goes on back from it", async () => {
  await open(Chat, { m: 'm200' });
  expect(shown()).toEqual(mockAll.slice(171).map((m) => m.id));
  await reachTop();
  expect(shown()).toEqual(mockAll.map((m) => m.id));
});

it.each([
  ['General', General],
  ["an agent's chat", Chat],
])('%s opens at an old message found in its search, with no gap, and once', async (_name, Screen) => {
  await open(Screen);
  mockGoes.mockClear();
  jest.useFakeTimers();
  const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
  await fireEvent.press(screen.getByLabelText('Buscar en el chat'));
  await fireEvent.changeText(screen.getByPlaceholderText('Buscar en el chat'), 'mensaje 120');
  await pass(300);
  await fireEvent.press(screen.getByText('mensaje 120'));
  await pass(500);
  expect(screen.queryByTestId('chat-search')).toBeNull();
  expect(shown()).toEqual(mockAll.slice(91).map((m) => m.id));
  expect(mockGoes.mock.calls).toEqual([['m120']]);

  await fireEvent.press(screen.getByLabelText('Buscar en el chat'));
  await fireEvent.press(screen.getByLabelText('Cerrar la búsqueda'));
  await pass(500);
  expect(mockGoes).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});

it.each([
  ['General', General],
  ["an agent's chat", Chat],
])('%s shows a pinned message older than what it loads, and goes to it', async (_name, Screen) => {
  mockPinned = 'm50';
  await open(Screen);
  expect(shown()).toHaveLength(300);
  mockGoes.mockClear();
  jest.useFakeTimers();
  await fireEvent.press(screen.getByLabelText('Mensaje fijado de Bea: mensaje 50'));
  await act(async () => void (await jest.advanceTimersByTimeAsync(500)));
  expect(shown()).toEqual(mockAll.slice(21).map((m) => m.id));
  expect(mockGoes.mock.calls).toEqual([['m50']]);
  jest.useRealTimers();
});

describe('who may write in an agent\'s chat', () => {
  it('does not say «Solo lectura» when it could not be read, and asks again', async () => {
    mockLevels = async () => {
      throw new TypeError('Failed to fetch');
    };
    await open(Chat);
    expect(screen.queryByText('Solo lectura')).toBeNull();
    expect(screen.getByText('No hemos podido comprobar si puedes escribir aquí.')).toBeTruthy();
    mockLevels = async () => ({ dir: 'talk' });
    await fireEvent.press(screen.getByText('Reintentar'));
    await act(async () => {});
    expect(screen.getByText('escribe')).toBeTruthy();
  });

  it('says neither while it is being read', async () => {
    mockLevels = () => new Promise(() => {});
    await open(Chat);
    expect(screen.queryByText('Solo lectura')).toBeNull();
    expect(screen.queryByText('escribe')).toBeNull();
    expect(screen.queryByText('Reintentar')).toBeNull();
  });

  it('says «Solo lectura» to whoever may only read', async () => {
    mockLevels = async () => ({ dir: 'read' });
    await open(Chat);
    expect(screen.getByText('Solo lectura')).toBeTruthy();
  });
});

it('going to one of the first messages asks for no more above, which would move the list as it lands', async () => {
  await open(Chat, { m: 'm6' });
  expect(shown()).toEqual(mockAll.map((m) => m.id));
  expect(mockListProps.onStartReached).toBeUndefined();
});

it('holds the first message on screen, so a transcript opened while reading back grows down', async () => {
  await open(Chat);
  expect(mockListProps.maintainVisibleContentPosition).toEqual({ data: true, size: true, anchor: 'start' });
});
