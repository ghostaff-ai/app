import type { ChatMessage, Reaction } from '@ghostaff/shared';
import { act, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import Chat from '@/app/(app)/chat/[agent]';
import General from '@/app/(app)/general';

// A long chat stays light (docs/ops/smoothness/long-chat.md): a message is drawn again only when something about
// it changed. Someone typing, the box growing, a reply being written or a reaction elsewhere leave it alone. The
// screens are mounted whole, since what breaks it is a new function or list they hand down on each render.

const mockDrawn = jest.fn();
jest.mock('@/components/chat/Bubble', () => {
  const actual = jest.requireActual('@/components/chat/Bubble');
  return {
    ...actual,
    Bubble: (p: { accessibilityLabel?: string }) => {
      mockDrawn(p.accessibilityLabel);
      return actual.Bubble(p);
    },
  };
});

type MockItem = { key: string };
type MockRow = { item: MockItem; extraData: unknown; renderItem: (p: { item: MockItem }) => ReactNode };
// The list, as LegendList draws: a row again only when its item or `extraData` changes, whatever `renderItem` is.
jest.mock('@legendapp/list/react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Row = React.memo(
    ({ item, renderItem }: MockRow) => renderItem({ item }),
    (a: MockRow, b: MockRow) => a.item === b.item && a.extraData === b.extraData,
  );
  return {
    LegendList: React.forwardRef(({ data, renderItem, extraData }: { data: MockItem[] } & Omit<MockRow, 'item'>, _ref: unknown) => (
      <View>{data.map((item) => <Row key={item.key} item={item} extraData={extraData} renderItem={renderItem} />)}</View>
    )),
  };
});

const mockAgent = { id: 'dir', orgId: 'o', name: 'Dirección', slug: 'direccion', ghost: 'base', isMain: true, accounts: null, role: 'main' };
const msg = (n: number, over: Partial<ChatMessage> = {}): ChatMessage =>
  ({ id: `m${n}`, threadId: 't', authorKind: 'person', authorUserId: 'bea', authorAgentId: null, authorName: 'Bea', parts: [{ type: 'text', text: `mensaje ${n}` }], state: 'done', steps: [], createdAt: new Date(Date.parse('2026-12-07T10:00:00Z') + n * 1000).toISOString(), ...over }) as ChatMessage;
const reply = (text: string, over: Partial<ChatMessage> = {}) =>
  msg(50, { id: 'reply', authorKind: 'agent', authorUserId: null, authorAgentId: 'dir', authorName: 'Dirección', state: 'working', parts: [{ type: 'text', text }], ...over });
let mockHistory = [msg(1), msg(2, { authorUserId: 'ana', authorName: 'Ana' }), msg(3, { authorKind: 'agent', authorUserId: null, authorAgentId: 'dir', authorName: 'Dirección' }), msg(4)];

let mockArrives: (m: ChatMessage) => void = () => {};
let mockLive: () => void = () => {};
let mockReacts: (r: Reaction, removed: boolean) => void = () => {};
let mockTypes: (others: { userId: string; name: string; kind: string }[]) => void = () => {};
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
  Stack: { Screen: () => null },
  useFocusEffect: (f: () => void) => require('react').useEffect(f, [f]),
  useLocalSearchParams: () => ({ agent: 'dir' }),
}));
jest.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));
jest.mock('@/components/agent/AgentPage', () => ({ AgentPage: () => null }));
jest.mock('@/components/agent/SwapPanes', () => ({ SwapPanes: ({ chat }: { chat: ReactNode }) => chat, useSwapDrag: () => null }));
jest.mock('@/components/chat/Composer', () => ({ Composer: () => null, ReadOnlyComposer: () => null }));
jest.mock('@/lib/share/incoming', () => ({ useIncomingShare: () => ({ share: null, clear: () => {} }), refusedLine: () => '' }));
// These two live in settings.ts, which loads after the fake is asked for: given here.
jest.mock('@ghostaff/shared/services', () => ({
  ...require('@/test/fakeServices').fakeServices({ listAgentPhotoDays: async () => [],
    listAgents: async () => [mockAgent],
    listMembers: async () => [{ userId: 'ana', displayName: 'Ana', role: 'owner' }, { userId: 'bea', displayName: 'Bea', role: 'member' }],
    myAgentLevels: async () => ({ dir: 'talk' }),
    listThreads: async (_c: unknown, _o: string, agentId?: string) => [{ id: 't', kind: agentId ? 'agent' : 'general', agentId: agentId ?? null }],
    listConnections: async () => [],
    listRoutines: async () => [],
    listWaysIn: async () => [],
    offerInterview: async () => {},
    getThread: async () => ({ id: 't', agentId: 'dir', kind: 'agent', pinnedMessage: null }),
    // A copy each time, as each answer of the database is.
    listMessages: async () => structuredClone(mockHistory),
    myReadMark: async () => null,
    markThreadRead: async () => {},
    readByAllUntil: async () => '2026-12-08T10:00:00Z',
    listReactions: async () => [],
    subscribeToReactions: (_c: unknown, _t: string, on: typeof mockReacts) => {
      mockReacts = on;
      return () => {};
    },
    subscribeToThread: (_c: unknown, _t: string, on: typeof mockArrives, live: () => void) => {
      mockArrives = on;
      mockLive = live;
      return () => {};
    },
    joinTyping: (_c: unknown, _t: string, _me: unknown, on: typeof mockTypes) => {
      mockTypes = on;
      return { say: () => {}, leave: () => {} };
    },
  }),
  isMainAgent: (a: { isMain?: boolean }) => !!a.isMain,
  agentJob: () => 'Dirige',
}));

const settle = () => act(async () => {});

describe.each([
  ['General', General],
  ["an agent's chat", Chat],
])('%s draws again only what changed', (_name, Screen) => {
  const open = async () => {
    await render(<Screen />);
    await settle();
    await settle();
    expect(screen.getAllByText(/mensaje \d/).length).toBeGreaterThanOrEqual(mockHistory.length);
    mockDrawn.mockClear();
  };

  it('nothing while someone types, or the box below grows', async () => {
    await open();
    await act(async () => mockTypes([{ userId: 'bea', name: 'Bea', kind: 'typing' }]));
    await act(async () => mockTypes([]));
    const dock = screen.getByTestId('chat-dock');
    for (const height of [60, 90, 120]) await act(async () => dock.props.onLayout({ nativeEvent: { layout: { height } } }));
    expect(mockDrawn).not.toHaveBeenCalled();
  });

  it('nothing when it is read again and nothing changed', async () => {
    await open();
    await act(async () => mockLive());
    await act(async () => mockArrives(structuredClone(mockHistory[0]!)));
    expect(mockDrawn).not.toHaveBeenCalled();
  });

  it('only the message edited meanwhile, when it is read again', async () => {
    await open();
    const before = mockHistory;
    mockHistory = before.map((m) => (m.id === 'm1' ? { ...m, parts: [{ type: 'text', text: 'mensaje 1 bis' }], editedAt: '2026-12-07T11:00:00Z' } : m));
    await act(async () => mockLive());
    mockHistory = before;
    expect(mockDrawn.mock.calls.map(([label]) => label)).toEqual([expect.stringMatching(/^Bea: mensaje 1 bis/)]);
  });

  it('only the reply, while it is written', async () => {
    await open();
    await act(async () => mockArrives(reply('Voy')));
    mockDrawn.mockClear();
    await act(async () => mockArrives(reply('Voy a')));
    await act(async () => mockArrives(reply('Voy a mirarlo')));
    expect(mockDrawn).toHaveBeenCalled();
    expect(new Set(mockDrawn.mock.calls.map(([label]) => label.split(':')[0]))).toEqual(new Set(['Dirección']));
    expect(mockDrawn.mock.calls.every(([label]) => label.includes('Voy'))).toBe(true);
  });

  it('only the message that got a reaction, and it shows', async () => {
    await open();
    await act(async () => mockReacts({ messageId: 'm1', userId: 'bea', emoji: '👍' }, false));
    expect(mockDrawn.mock.calls.map(([label]) => label)).toEqual([expect.stringMatching(/^Bea: mensaje 1\./)]);
    expect(screen.getByLabelText('👍 1')).toBeOnTheScreen();
    mockDrawn.mockClear();
    await act(async () => mockReacts({ messageId: 'm4', userId: 'bea', emoji: '❤️' }, false));
    expect(mockDrawn.mock.calls.map(([label]) => label)).toEqual([expect.stringMatching(/^Bea: mensaje 4\./)]);
  });
});
