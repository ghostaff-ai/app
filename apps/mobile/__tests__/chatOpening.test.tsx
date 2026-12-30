import type { ChatMessage } from '@ghostaff/shared';
import { act, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import Chat from '@/app/(app)/chat/[agent]';

// What opening an agent's chat reads, with its page mounted out of sight beside it (AgentPage.tsx): each thing once,
// though the history arrives later; again as the chat moves. The screen is mounted whole, since what breaks it is the
// key or the props it hands down.

const mockPageDrawn = jest.fn();
jest.mock('@/components/photo/Widgets', () => ({
  Widgets: () => {
    mockPageDrawn();
    return null;
  },
}));
jest.mock('@/components/collection/CollectionView', () => ({ AgentCollections: () => null }));
jest.mock('@/components/ghost/GhostViewer', () => ({ GhostViewer: () => null }));
jest.mock('@/components/agent/SwapPanes', () => ({
  SwapPanes: ({ chat, widgets }: { chat: ReactNode; widgets: ReactNode }) => (
    <>
      {widgets}
      {chat}
    </>
  ),
  useSwapDrag: () => null,
}));
jest.mock('@/components/chat/ChatList', () => ({ ChatList: () => null }));
jest.mock('@/components/chat/Composer', () => ({ Composer: () => null, ReadOnlyComposer: () => null, UnknownComposer: () => null }));
jest.mock('@/lib/share/incoming', () => ({ useIncomingShare: () => ({ share: null, clear: () => {} }), refusedLine: () => '' }));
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

const mockReads = jest.fn();
let mockHistory: (ms: ChatMessage[]) => void = () => {};
let mockArrives: (m: ChatMessage) => void = () => {};
let mockTypes: (others: { userId: string; name: string; kind: string }[]) => void = () => {};
jest.mock('@ghostaff/shared/services', () => {
  const read = (name: string, answer: unknown) => async () => {
    mockReads(name);
    return answer;
  };
  return {
    ...require('@/test/fakeServices').fakeServices({ listAgentPhotoDays: async () => [],
      listAgents: async () => [{ id: 'dir', orgId: 'o', name: 'Dirección', slug: 'direccion', department: 'direccion', ghost: 'base', isMain: true, accounts: null, role: 'main' }],
      listMembers: async () => [{ userId: 'ana', displayName: 'Ana', role: 'owner' }],
      myAgentLevels: async () => ({ dir: 'talk' }),
      listThreads: async () => [{ id: 't', kind: 'agent', agentId: 'dir' }],
      listConnections: async () => [],
      listRoutines: async () => [],
      getInterview: read('interview', { status: 'done', covered: [] }),
      listWaysIn: read('ways', []),
      getAgentPhoto: read('photo', null),
      listAgentRuns: read('runs', []),
      listEndedRuns: read('ended', []),
      listWorkingAgents: read('working', new Set()),
      listCollections: read('collections', []),
      listOpenDecisions: read('decisions', []),
      listHeldQuestions: async () => [],
      listPendingActions: async () => [],
      listPhotoProposals: async () => [],
      offerInterview: async () => {},
      getThread: async () => ({ id: 't', agentId: 'dir', kind: 'agent', pinnedMessage: null }),
      listMessages: () => new Promise((done) => (mockHistory = done)),
      myReadMark: async () => null,
      markThreadRead: async () => {},
      readByAllUntil: async () => null,
      listReactions: async () => [],
      subscribeToReactions: () => () => {},
      subscribeToThread: (_c: unknown, _t: string, on: typeof mockArrives) => {
        mockArrives = on;
        return () => {};
      },
      joinTyping: (_c: unknown, _t: string, _me: unknown, on: typeof mockTypes) => {
        mockTypes = on;
        return { say: () => {}, leave: () => {} };
      },
    }, { real: ['sortInbox'] }),
    isMainAgent: (a: { isMain?: boolean }) => !!a.isMain,
    agentJob: () => 'Dirige',
  };
});

const msg = (id: string, over: Partial<ChatMessage> = {}): ChatMessage =>
  ({ id, threadId: 't', authorKind: 'person', authorUserId: 'ana', authorAgentId: null, authorName: 'Ana', parts: [{ type: 'text', text: id }], state: 'done', steps: [], createdAt: '2026-12-07T10:00:00Z', ...over }) as ChatMessage;
const reply = (over: Partial<ChatMessage>) => msg('r', { authorKind: 'agent', authorUserId: null, authorAgentId: 'dir', authorName: 'Dirección', createdAt: '2026-12-07T10:01:00Z', ...over });
const ALL = ['interview', 'ways', 'photo', 'runs', 'working', 'collections', 'decisions'];
const reads = () => Object.fromEntries(ALL.map((name) => [name, mockReads.mock.calls.filter(([n]) => n === name).length]));
// The inbox reads itself once more as the screen mounts: here the agent, and so its page, is known only after that read.
const each = (n: number) => ({ ...Object.fromEntries(ALL.map((name) => [name, n])), decisions: n + 1 });
const settle = async () => {
  for (let i = 0; i < 3; i++) await act(async () => {});
};
const open = async (history: ChatMessage[]) => {
  mockReads.mockClear();
  await render(<Chat />);
  await settle();
  await act(async () => mockHistory(history));
  await settle();
  expect(screen.getByTestId('agent-page')).toBeOnTheScreen();
};

it('each thing once, its history arriving later', async () => {
  await open([msg('m1')]);
  expect(reads()).toEqual(each(1));
});

it('again when a reply starts and when it finishes, not as it is written', async () => {
  await open([msg('m1')]);
  await act(async () => mockArrives(reply({ state: 'working', parts: [{ type: 'text', text: 'Voy' }] })));
  await act(async () => mockArrives(reply({ state: 'working', parts: [{ type: 'text', text: 'Voy a verlo' }] })));
  expect(reads()).toEqual(each(2));
  await act(async () => mockArrives(reply({ parts: [{ type: 'text', text: 'Voy a verlo. Hecho' }] })));
  expect(reads()).toEqual(each(3));
});

it('again on the first message of an empty chat', async () => {
  await open([]);
  expect(reads()).toEqual(each(1));
  await act(async () => mockArrives(msg('m1')));
  expect(reads()).toEqual(each(2));
});

it('draws the page beside it for nothing that isn’t its own', async () => {
  await open([msg('m1')]);
  mockPageDrawn.mockClear();
  await act(async () => mockTypes([{ userId: 'bea', name: 'Bea', kind: 'typing' }]));
  await act(async () => mockTypes([]));
  expect(mockPageDrawn).not.toHaveBeenCalled();
});
