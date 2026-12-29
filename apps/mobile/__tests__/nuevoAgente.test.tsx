import { type AgentDraft, describeError } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import NuevoAgente from '@/app/(app)/nuevo-agente';

// «Nuevo agente» (agent-builder.md, slice 2): the first words open the draft's conversation, and
// «Que empiece» waits for a name and instructions, then starts the agent and opens its chat.

let mockParams: { draft?: string } = {};
let mockDraft: AgentDraft | null | undefined;
const mockCreate = jest.fn();
const mockStart = jest.fn();
const mockHello = jest.fn();
const mockReload = jest.fn();
let mockMessages: Array<{ id: string; authorKind: string; state: string; parts: unknown[] }> = [];
let mockTeam: unknown[] = [];
const mockReloadTeam = jest.fn();
const mockTry = jest.fn();
const mockExpectReply = jest.fn();
const mockEngine = { url: 'https://mockEngine', token: async () => 't' };

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn(), replace: jest.fn(), setParams: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => {},
}));
jest.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', role: 'owner', name: 'Taller', kind: 'company' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }) }));
jest.mock('@/lib/push/PushProvider', () => ({ usePush: () => ({ setOnScreen: () => {} }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => mockEngine }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [{ id: 'm', name: 'Dirección', ghost: 'secretaria', isMain: true }, ...mockTeam], loading: false, reload: mockReloadTeam }) }));
jest.mock('@/lib/hooks/useAgentDraft', () => ({ useAgentDraft: () => ({ draft: mockDraft, error: null, reload: mockReload }) }));
jest.mock('@/lib/hooks/useAccountAsks', () => ({ useAccountAsks: () => ({}) }));
jest.mock('@/lib/hooks/useGuideCards', () => ({ useGuideCards: () => ({}) }));
jest.mock('@/lib/hooks/useMessageActions', () => ({
  useMessageActions: (o: { send: (t: string) => Promise<void> }) => ({ send: o.send, itemProps: () => ({}), pinnedBar: null, overlays: null, above: null, prefill: null }),
}));
jest.mock('@/lib/hooks/useChat', () => ({
  letAgentAnswer: jest.fn(),
  writingReply: () => null,
  useMembers: () => ({ members: [] }),
  useDraftChat: () => ({ loading: false, messages: mockMessages, reactions: [], actions: {}, pinned: null, error: null, send: jest.fn(), expectReply: mockExpectReply }),
}));
jest.mock('@/components/chat/ChatList', () => ({ ChatList: () => null }));
jest.mock('@/components/chat/Wallpaper', () => ({ Wallpaper: () => null }));
jest.mock('@/components/chat/Composer', () => {
  const { Pressable, Text } = require('react-native');
  return {
    Composer: ({ onSend, prefill }: { onSend: (t: string) => Promise<void>; prefill?: { text: string } | null }) => (
      <Pressable accessibilityRole="button" onPress={() => void onSend(prefill?.text ?? 'Lee las facturas')}>
        <Text>Enviar</Text>
      </Pressable>
    ),
  };
});
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    createAgentDraft: (...a: unknown[]) => mockCreate(...a),
    startAgentDraft: (...a: unknown[]) => mockStart(...a),
    agentHello: (...a: unknown[]) => mockHello(...a),
    tryAgentDraft: (...a: unknown[]) => mockTry(...a),
  }),
);

const draft = (over: Partial<AgentDraft> = {}): AgentDraft => ({
  id: 'd1',
  orgId: 'o',
  threadId: 't1',
  createdBy: 'u',
  agentId: null,
  name: null,
  ghost: 'base',
  department: null,
  description: null,
  task: null,
  accounts: null,
  routines: [],
  trial: null,
  status: 'open',
  createdAt: '',
  updatedAt: '',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockMessages = [];
  mockTeam = [];
  mockCreate.mockResolvedValue(draft());
  mockStart.mockResolvedValue({ agentId: 'a9' });
  mockHello.mockResolvedValue({ threadId: 't9' });
  mockTry.mockResolvedValue({ ran: true });
});

it('opens the draft’s conversation with the example the owner picked', async () => {
  mockParams = {};
  await render(<NuevoAgente />);
  expect(screen.getByText('¿Qué quieres que haga?')).toBeOnTheScreen();
  await act(async () => {
    fireEvent.press(screen.getByTestId('example-Finanzas'));
  });
  await act(async () => {
    fireEvent.press(screen.getByText('Enviar'));
  });
  expect(mockCreate).toHaveBeenCalledWith({}, 'o', expect.stringContaining('facturas al día'));
  expect(router.setParams).toHaveBeenCalledWith({ draft: 'd1' });
});

it('waits for a name and instructions before «Que empiece»', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft({ name: 'Facturas' });
  await render(<NuevoAgente />);
  expect(screen.getByText('Cuando tenga nombre e instrucciones')).toBeOnTheScreen();
  expect(screen.getByTestId('draft-start')).toBeDisabled();
  expect(screen.getByTestId('draft-try')).toBeDisabled();
});

it('«Probar» asks the engine for a trial, and the card shows what it would have done', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft({ name: 'Facturas', task: 'Lees las facturas.' });
  const view = await render(<NuevoAgente />);
  await act(async () => {
    fireEvent.press(screen.getByTestId('draft-try'));
  });
  expect(mockTry).toHaveBeenCalledWith(mockEngine, 'd1');
  expect(mockStart).not.toHaveBeenCalled();
  // The trial's answer arrives with the draft, live: the card opens on it.
  mockDraft = draft({ name: 'Facturas', task: 'Lees las facturas.', trial: { text: 'Hoy leería tres facturas.', ranAt: '2026-12-09T09:00:00Z' } });
  await act(async () => {
    view.rerender(<NuevoAgente />);
  });
  expect(screen.getByText('Hoy leería tres facturas.')).toBeOnTheScreen();
});

it('says why a trial could not run, next to the buttons', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft({ name: 'Facturas', task: 'Lees las facturas.' });
  mockTry.mockRejectedValue(new Error('the conversation is answering'));
  await render(<NuevoAgente />);
  await act(async () => {
    fireEvent.press(screen.getByTestId('draft-try'));
  });
  expect(screen.getByText(describeError(new Error('the conversation is answering')).text)).toBeOnTheScreen();
  expect(screen.getByTestId('draft-try')).not.toBeDisabled();
  expect(mockStart).not.toHaveBeenCalled();
});

it('starts the agent, lets it say hello and opens its chat', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft({ name: 'Facturas', task: 'Lees las facturas.' });
  await render(<NuevoAgente />);
  await act(async () => {
    fireEvent.press(screen.getByTestId('draft-start'));
  });
  expect(mockStart).toHaveBeenCalledWith(mockEngine, 'd1');
  expect(mockHello).toHaveBeenCalledWith(mockEngine, 'a9');
  expect(router.replace).toHaveBeenCalledWith('/chat/a9');
});

it('adjusts an agent that already works: itself on top, and nothing to start', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft({ status: 'started', agentId: 'a9', name: 'Facturas' });
  mockTeam = [{ id: 'a9', orgId: 'o', name: 'Cobros', ghost: 'finanzas', description: 'Lleva los cobros', isMain: false }];
  await render(<NuevoAgente />);
  // As it is now, not as it was drafted.
  expect(screen.getByText('Cobros')).toBeOnTheScreen();
  expect(screen.getByText(/no se hace hasta que lo apruebes/)).toBeOnTheScreen();
  expect(screen.queryByTestId('draft-start')).toBeNull();
  expect(screen.queryByTestId('draft-try')).toBeNull();
  fireEvent.press(screen.getByTestId('adjusted-agent'));
  expect(router.push).toHaveBeenCalledWith('/agente/a9/ajustes');
});

it('reads the agent again when a change of it is approved, and when it is put back', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft({ status: 'started', agentId: 'a9' });
  mockTeam = [{ id: 'a9', orgId: 'o', name: 'Cobros', ghost: 'finanzas', isMain: false }];
  const card = (status: string, undoneBy?: string) => [{ id: 'm2', authorKind: 'agent', state: 'done', parts: [{ type: 'action', actionId: 'x', label: 'Cambiar a Cobros', preview: '', status, undoneBy }] }];
  mockMessages = card('pending');
  const view = await render(<NuevoAgente />);
  expect(mockReloadTeam).not.toHaveBeenCalled();
  mockMessages = card('done');
  await act(async () => {
    view.rerender(<NuevoAgente />);
  });
  expect(mockReloadTeam).toHaveBeenCalledTimes(1);
  mockMessages = card('done', 'Ana');
  await act(async () => {
    view.rerender(<NuevoAgente />);
  });
  expect(mockReloadTeam).toHaveBeenCalledTimes(2);
});

it('says when the agent it became is no longer in the team', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft({ status: 'started', agentId: null });
  await render(<NuevoAgente />);
  expect(screen.getByText('Este agente ya no está en el equipo')).toBeOnTheScreen();
});

it('reads the draft again each time the main agent finishes a reply', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft();
  mockMessages = [{ id: 'm1', authorKind: 'person', state: 'done', parts: [] }];
  const view = await render(<NuevoAgente />);
  expect(mockReload).not.toHaveBeenCalled();
  mockMessages = [...mockMessages, { id: 'm2', authorKind: 'agent', state: 'working', parts: [] }];
  await act(async () => {
    view.rerender(<NuevoAgente />);
  });
  expect(mockReload).not.toHaveBeenCalled();
  mockMessages = [mockMessages[0]!, { id: 'm2', authorKind: 'agent', state: 'done', parts: [] }];
  await act(async () => {
    view.rerender(<NuevoAgente />);
  });
  expect(mockReload).toHaveBeenCalledTimes(1);
});

it('reads the conversation again while the main agent’s first answer is awaited', async () => {
  mockParams = { draft: 'd1' };
  mockDraft = draft();
  mockMessages = [{ id: 'm1', authorKind: 'person', state: 'done', parts: [] }];
  const view = await render(<NuevoAgente />);
  expect(mockExpectReply).toHaveBeenCalledTimes(1);
  await act(async () => {
    view.rerender(<NuevoAgente />);
  });
  expect(mockExpectReply).toHaveBeenCalledTimes(1);
});
