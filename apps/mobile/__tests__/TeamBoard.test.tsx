import type { Agent, AgentPhoto, AgentRun, ChatMark, ChatThread, Decision, OrgMember } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import { useEffect } from 'react';
import { TeamBoard } from '@/components/team/TeamBoard';
import { draftKey, saveDraft } from '@/lib/drafts';

type Space = { id: string; slug: string; name: string; kind: 'company'; role: 'owner' | 'member'; displayName: string };

const agent = (id: string, name: string, ghost: Agent['ghost'], department: Agent['department'], isMain = false): Agent =>
  ({ id, orgId: 'o', name, ghost, department, isMain, description: null, task: '', runner: 'chat' }) as unknown as Agent;

let mockTeam: {
  active: Space | null;
  agents: { items: Agent[]; loading: boolean; error: string | null };
  threads: ChatThread[];
  members: OrgMember[];
  decisions: Decision[];
  working: Set<string>;
  noAi: boolean;
  owner: boolean;
  reload: () => void;
  reloadThreads: () => void;
};

let mockDesktop = false;
jest.mock('@/components/SpacesMenu', () => ({ SpaceButton: () => null }));
jest.mock('@/lib/tabs', () => ({ useTabScreenTop: () => 0, useTabBarSpace: () => 0 }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => mockDesktop }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/components/chat/Avatar', () => ({ Avatar: () => null }));
jest.mock('@/lib/hooks/useTeam', () => ({ useTeam: () => mockTeam }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
jest.mock('@/lib/hooks/useTeamCards', () => ({ useTeamCards: () => mockCards }));
// The drafts left half made have their own test (OpenDrafts.test.tsx).
jest.mock('@/components/team/OpenDrafts', () => ({ OpenDrafts: () => null }));
jest.mock('@/lib/supabase', () => ({ supabase: { the: 'client' } }));
jest.mock('@/lib/haptics', () => ({ tap: jest.fn() }));
const mockCount = jest.fn();
jest.mock('@/lib/usage', () => ({ count: (...a: unknown[]) => mockCount(...a) }));
jest.mock('@/lib/hooks/useChatMarks', () => ({ useChatMarks: () => mockMarks }));
const mockPin = jest.fn(async (..._a: unknown[]) => {});
const mockMute = jest.fn(async (..._a: unknown[]) => {});
const mockUnread = jest.fn(async (..._a: unknown[]) => {});
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    { setChatPinned: (...a: unknown[]) => mockPin(...a), setChatMute: (...a: unknown[]) => mockMute(...a), setChatUnread: (...a: unknown[]) => mockUnread(...a) },
    { real: 'all' },
  ),
);

let mockMarks: { marks: ChatMark[]; failed: boolean; reload: jest.Mock; change: jest.Mock };
const mark = (agentId: string | null, m: Partial<ChatMark>): ChatMark => ({ agentId, pinnedAt: null, unread: false, muted: null, ...m });

let mockCards: { photos: Map<string, AgentPhoto>; runs: Map<string, AgentRun>; failed: boolean; loaded: boolean; reload: () => Promise<void> };

const photo = (agentId: string, blocks: AgentPhoto['blocks']): AgentPhoto => ({ agentId, blocks, proposal: null, archived: [], skipped: [], updatedAt: '2026-12-09T00:00:00Z', error: null, settings: { order: [], widgets: [] } }) as AgentPhoto;

const space: Space = { id: 'o', slug: 'ordago', name: 'Órdago', kind: 'company', role: 'owner', displayName: 'Jaime' };
const secretaria = agent('s', 'Secretaría', 'secretaria', 'direccion', true);
const cuentas = agent('c', 'Cuentas', 'finanzas', 'finanzas');
const redes = agent('r', 'Redes', 'redes', 'marketing');
const general: ChatThread = {
  id: 'g',
  kind: 'general',
  agentId: null,
  title: 'General',
  createdAt: '2026-11-27T08:00:00Z',
  lastMessageAt: '2026-11-27T09:00:00Z',
  lastAuthor: 'Álvaro',
  lastText: 'hola',
  lastVoiceMs: null,
  unread: true,
  following: true,
};

beforeEach(() => {
  mockDesktop = false;
  jest.mocked(useFocusEffect).mockReset();
  jest.mocked(router.push).mockClear();
  mockCards = { photos: new Map(), runs: new Map(), failed: false, loaded: true, reload: jest.fn(async () => {}) };
  mockMarks = { marks: [], failed: false, reload: jest.fn(async () => {}), change: jest.fn() };
  mockPin.mockClear();
  mockMute.mockClear();
  mockUnread.mockClear();
  jest.mocked(require('@/lib/haptics').tap).mockClear();
  mockTeam = {
    active: space,
    agents: { items: [secretaria, cuentas, redes], loading: false, error: null },
    threads: [general],
    members: [
      { userId: 'u1', displayName: 'Jaime', role: 'owner' },
      { userId: 'u2', displayName: 'Álvaro', role: 'owner' },
    ],
    decisions: [{ id: 'd1', answer: null, question: '¿Pago la factura de bunq?', createdOn: '2026-12-09', agent: { id: 'c', name: 'Cuentas', ghost: 'finanzas' } } as unknown as Decision],
    working: new Set(['r']),
    noAi: false,
    owner: true,
    reload: jest.fn(),
    reloadThreads: jest.fn(),
  };
});

// The file's first render loads the board's whole module tree: about 1 s on a laptop, past jest's 5 s default on a
// slow CI runner (flaky-ci-lanes.md). A slow machine is not a failure; a hang still is, at 30 s.
jest.setTimeout(30_000);

describe('TeamBoard', () => {
  it('puts General first, then the agents and «Contratar»', async () => {
    await render(<TeamBoard />);
    expect(screen.getByTestId('general')).toBeOnTheScreen();
    expect(screen.getByTestId('agent-secretaria')).toBeOnTheScreen();
    expect(screen.getByTestId('agent-finanzas')).toBeOnTheScreen();
    expect(screen.getByTestId('agent-redes')).toBeOnTheScreen();
    expect(screen.getByTestId('add-agent')).toBeOnTheScreen();
    expect(screen.getByTestId('general-unread')).toBeOnTheScreen();
  });

  it('shows on each card what the agent is doing', async () => {
    await render(<TeamBoard />);
    expect(screen.getByText('Te espera')).toBeOnTheScreen();
    expect(screen.getByText('Trabajando…')).toBeOnTheScreen();
  });

  it('puts whoever is at work first, then what happened last, then the quiet ones', async () => {
    await render(<TeamBoard />);
    const ids = screen.getAllByTestId(/^agent-(secretaria|finanzas|redes)$/).map((n) => n.props.testID);
    expect(ids).toEqual(['agent-redes', 'agent-finanzas', 'agent-secretaria']);
  });

  it('opens each agent’s chat from its card, with no button nor job on it', async () => {
    mockTeam.agents.items = [secretaria, { ...cuentas, description: 'Lleva el libro al día' }, redes];
    await render(<TeamBoard />);
    await fireEvent.press(screen.getByTestId('agent-finanzas'));
    expect(router.push).toHaveBeenCalledWith('/chat/c');
    expect(screen.queryByText('Hablar')).toBeNull();
    expect(screen.queryByText('Lleva el libro al día')).toBeNull();
  });

  it('says each agent’s one thing whole: its question, else its news, else that it has none', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-09T15:00:00'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    mockTeam.working = new Set();
    mockTeam.threads = [general, { ...general, id: 't', kind: 'agent', agentId: 'r', title: 'Redes', lastAuthor: 'Bea', lastText: 'La reunión con la feria es el jueves.', lastMessageAt: new Date('2026-12-09T12:50:00').toISOString(), unread: true }];
    await render(<TeamBoard />);
    expect(screen.getByText('¿Pago la factura de bunq?')).toBeOnTheScreen();
    expect(screen.getByText('Bea: La reunión con la feria es el jueves.')).toBeOnTheScreen();
    expect(screen.getByText('hace 2 h')).toBeOnTheScreen();
    expect(screen.getByText('Nada nuevo esta semana')).toBeOnTheScreen();
    for (const words of screen.getAllByTestId('card-words')) expect(words.props.numberOfLines).toBeUndefined();
    // Unread is a dot, read out to who can't see it; the word «Nuevo» is gone.
    expect(screen.getByTestId('agent-redes-unread')).toBeOnTheScreen();
    expect(screen.getByLabelText('Redes. mensajes sin leer. Bea: La reunión con la feria es el jueves.. hace 2 h')).toBeOnTheScreen();
    expect(screen.queryByText('Nuevo')).toBeNull();
    jest.useRealTimers();
  });

  it('shows an agent’s goal, and where it is today', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-09T15:00:00'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    mockCards.photos = new Map([
      ['r', photo('r', [{ kind: 'goal', title: 'Comunidad', unit: 'seguidores', base: 0, from: '2026-12-01', target: 2000, by: '2026-12-31', points: [['2026-12-09', 1284]] }])],
    ]);
    await render(<TeamBoard />);
    expect(screen.getByText('Comunidad: 1284 de 2000 seguidores')).toBeOnTheScreen();
    expect(screen.getByText('Por encima')).toBeOnTheScreen();
    jest.useRealTimers();
  });

  it('doesn’t say there is nothing new before it has read it', async () => {
    mockCards.loaded = false;
    await render(<TeamBoard />);
    expect(screen.queryByText('Nada nuevo esta semana')).toBeNull();
  });

  it('still shows the cards when their figures can’t be read, and says so', async () => {
    mockCards.failed = true;
    await render(<TeamBoard />);
    expect(screen.getByTestId('agent-secretaria')).toBeOnTheScreen();
    expect(screen.getByTestId('cards-failed')).toBeOnTheScreen();
    expect(screen.queryByText('Nada nuevo esta semana')).toBeNull();
  });

  it('reads the cards’ figures again on a pull', async () => {
    await render(<TeamBoard />);
    const scroll = screen.getByTestId('team-board');
    await scroll.props.refreshControl.props.onRefresh();
    expect(mockTeam.reload).toHaveBeenCalled();
    expect(mockCards.reload).toHaveBeenCalled();
  });

  it('doesn’t show the organisation’s name', async () => {
    await render(<TeamBoard />);
    expect(screen.queryByText('Órdago')).toBeNull();
  });

  it('leaves «Contratar» to an owner', async () => {
    mockTeam.owner = false;
    await render(<TeamBoard />);
    expect(screen.queryByTestId('add-agent')).toBeNull();
  });

  it('draws its title and the shapes of the cards until the agents are read', async () => {
    mockTeam.agents = { items: [], loading: true, error: null };
    const { rerender } = await render(<TeamBoard />);
    expect(screen.getByText('Equipo')).toBeTruthy();
    expect(screen.getByTestId('skeleton')).toBeTruthy();
    mockTeam = { ...mockTeam, agents: { items: [secretaria], loading: false, error: null } };
    await rerender(<TeamBoard />);
    expect(screen.queryByTestId('skeleton')).toBeNull();
    expect(screen.getByTestId('team-board')).toBeTruthy();
  });

  it('has no General for someone alone', async () => {
    mockTeam.members = [{ userId: 'u1', displayName: 'Jaime', role: 'owner' }];
    await render(<TeamBoard />);
    expect(screen.queryByTestId('general')).toBeNull();
  });

  it('says what waits only on the agents’ cards, with no banner on top', async () => {
    mockTeam.decisions = [
      { id: 'd1', answer: null, question: '¿Pago la factura de bunq?', createdOn: '2026-12-09', agent: { id: 'c', name: 'Cuentas', ghost: 'finanzas' } } as unknown as Decision,
      { id: 'd2', answer: null, question: '¿Otra?', createdOn: '2026-12-09', agent: null } as unknown as Decision,
    ];
    await render(<TeamBoard />);
    expect(screen.getAllByText(/^Te espera$/)).toHaveLength(1);
    // «Te esperan» is only the filter's pill (agents-under-agents.md, decision 8), never a banner.
    expect(screen.getAllByText(/Te esperan/)).toHaveLength(1);
    expect(screen.getByTestId('filter-waiting')).toBeTruthy();
    expect(screen.queryByTestId('team-waiting')).toBeNull();
  });

  it('lays the same cards three to a row on a desktop: the Sede', async () => {
    mockDesktop = true;
    await render(<TeamBoard />);
    expect(screen.getByTestId('agent-secretaria')).toBeOnTheScreen();
    expect(screen.getByTestId('add-agent')).toBeOnTheScreen();
    let node = screen.getByTestId('agent-secretaria').parent;
    while (node && !JSON.stringify(node.props.style ?? null).includes('33.333%')) node = node.parent;
    expect(node).toBeTruthy();
  });

  describe('holding a chat (chat-like-whatsapp.md, 2026-12-12)', () => {
    const agentOrder = () => screen.getAllByTestId(/^agent-(secretaria|finanzas|redes|productor)$/).map((n) => n.props.testID);
    const productor = agent('p', 'Producto', 'productor', 'marketing');
    const chatOf = (agentId: string): ChatThread => ({ ...general, id: `t-${agentId}`, kind: 'agent', agentId, title: agentId, unread: false });

    it('puts pinned chats on top, in the order pinned, before whoever is at work', async () => {
      mockTeam.agents.items = [secretaria, cuentas, redes, productor];
      mockMarks.marks = [mark('p', { pinnedAt: '2026-12-12T08:00:00Z' }), mark('s', { pinnedAt: '2026-12-12T09:00:00Z' })];
      await render(<TeamBoard />);
      expect(agentOrder()).toEqual(['agent-productor', 'agent-secretaria', 'agent-redes', 'agent-finanzas']);
      expect(screen.getAllByTestId('chat-pinned', { includeHiddenElements: true })).toHaveLength(2);
    });

    it('marks a silenced chat with a muted bell, General included', async () => {
      mockMarks.marks = [mark('c', { muted: 'always' }), mark(null, { muted: '2026-12-13T08:00:00Z' })];
      await render(<TeamBoard />);
      expect(screen.getAllByTestId('chat-muted', { includeHiddenElements: true })).toHaveLength(2);
      expect(screen.getByTestId('general').props.accessibilityLabel).toBe('General, silenciado, mensajes sin leer');
    });

    it('shows a chat marked «no leído» as unread', async () => {
      mockTeam.threads = [{ ...general, unread: false }];
      await render(<TeamBoard />);
      expect(screen.queryByTestId('general-unread')).toBeNull();
      expect(screen.queryByTestId('agent-redes-unread')).toBeNull();
      mockMarks.marks = [mark(null, { unread: true }), mark('r', { unread: true })];
      await render(<TeamBoard />);
      expect(screen.getByTestId('general-unread')).toBeOnTheScreen();
      expect(screen.getByTestId('agent-redes-unread')).toBeOnTheScreen();
    });

    it('opens the menu on a long press, with a light tap, and pins the chat', async () => {
      mockTeam.threads = [general, chatOf('c')];
      await render(<TeamBoard />);
      await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
      expect(require('@/lib/haptics').tap).toHaveBeenCalled();
      expect(screen.getByText('Fijar')).toBeOnTheScreen();
      expect(screen.getByText('Silenciar')).toBeOnTheScreen();
      expect(screen.getByText('Marcar como no leído')).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('chat-menu-pin'));
      expect(mockPin).toHaveBeenCalledWith({ the: 'client' }, { orgId: 'o', agentId: 'c', pinned: true });
      expect(mockMarks.reload).toHaveBeenCalled();
      expect(screen.queryByTestId('chat-menu')).toBeNull();
    });

    it('offers «Dejar de fijar», «Quitar silencio» and «Marcar como leído» on a chat that has them', async () => {
      mockMarks.marks = [mark('c', { pinnedAt: '2026-12-12T09:00:00Z', muted: 'always', unread: true })];
      await render(<TeamBoard />);
      await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
      await fireEvent.press(screen.getByText('Dejar de fijar'));
      expect(mockPin).toHaveBeenCalledWith({ the: 'client' }, { orgId: 'o', agentId: 'c', pinned: false });
      await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
      await fireEvent.press(screen.getByText('Quitar silencio'));
      expect(mockMute).toHaveBeenCalledWith({ the: 'client' }, { orgId: 'o', agentId: 'c', length: null });
      await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
      await fireEvent.press(screen.getByText('Marcar como leído'));
      expect(mockUnread).toHaveBeenCalledWith({ the: 'client' }, { orgId: 'o', agentId: 'c', unread: false });
      expect(mockTeam.reloadThreads).toHaveBeenCalled();
    });

    it('silences for 8 hours, a week or always', async () => {
      await render(<TeamBoard />);
      await fireEvent(screen.getByTestId('agent-redes'), 'longPress');
      await fireEvent.press(screen.getByText('Silenciar'));
      expect(screen.getByText('8 horas')).toBeOnTheScreen();
      expect(screen.getByText('Siempre')).toBeOnTheScreen();
      await fireEvent.press(screen.getByText('1 semana'));
      expect(mockMute).toHaveBeenCalledWith({ the: 'client' }, { orgId: 'o', agentId: 'r', length: 'week' });
    });

    it('never offers to pin General, which is always on top; the main agent may be pinned', async () => {
      await render(<TeamBoard />);
      await fireEvent(screen.getByTestId('general'), 'longPress');
      expect(screen.queryByText('Fijar')).toBeNull();
      // General is unread: its menu offers to read it.
      await fireEvent.press(screen.getByText('Marcar como leído'));
      expect(mockUnread).toHaveBeenCalledWith({ the: 'client' }, { orgId: 'o', agentId: null, unread: false });
      await fireEvent(screen.getByTestId('agent-secretaria'), 'longPress');
      await fireEvent.press(screen.getByText('Fijar'));
      expect(mockPin).toHaveBeenCalledWith({ the: 'client' }, { orgId: 'o', agentId: 's', pinned: true });
    });

    it('says a fourth pin can\'t be, without asking the database', async () => {
      const more = [agent('a1', 'Uno', 'base', 'legal'), agent('a2', 'Dos', 'base', 'legal'), agent('a3', 'Tres', 'base', 'legal')];
      mockTeam.agents.items = [secretaria, cuentas, ...more];
      mockMarks.marks = more.map((a, i) => mark(a.id, { pinnedAt: `2026-12-12T0${i}:00:00Z` }));
      await render(<TeamBoard />);
      await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
      await fireEvent.press(screen.getByText('Fijar'));
      expect(screen.getByTestId('chat-menu-error')).toHaveTextContent('Solo puedes fijar 3 chats.');
      expect(mockPin).not.toHaveBeenCalled();
    });

    it('doesn’t count a pinned helper’s chat, which has no card here (agents-under-agents.md)', async () => {
      const more = [agent('a1', 'Uno', 'base', 'legal'), agent('a2', 'Dos', 'base', 'legal')];
      const helper = { ...agent('h', 'Ayudante', 'base', 'legal'), reportsToAgent: 'a1' } as Agent;
      mockTeam.agents.items = [secretaria, cuentas, ...more, helper];
      mockMarks.marks = [...more, helper].map((a, i) => mark(a.id, { pinnedAt: `2026-12-12T0${i}:00:00Z` }));
      await render(<TeamBoard />);
      await fireEvent(await screen.findByTestId('agent-finanzas'), 'longPress');
      await fireEvent.press(screen.getByText('Fijar'));
      expect(mockPin).toHaveBeenCalledWith({ the: 'client' }, expect.objectContaining({ pinned: true }));
    });

    it('says next to the menu what went wrong, and keeps it open', async () => {
      mockUnread.mockRejectedValueOnce({ code: '42501', message: 'agent not found' });
      mockTeam.threads = [general, chatOf('r')];
      await render(<TeamBoard />);
      await fireEvent(screen.getByTestId('agent-redes'), 'longPress');
      await fireEvent.press(screen.getByText('Marcar como no leído'));
      expect(screen.getByTestId('chat-menu-error')).toHaveTextContent('Esto ya no existe. Vuelve atrás y actualiza.');
      expect(screen.getByTestId('chat-menu')).toBeOnTheScreen();
      // What the screen showed at once goes back to what is stored.
      expect(mockMarks.reload).toHaveBeenCalled();
    });

    it('changes the chat and closes the menu at once, before the database answers (AGENTS.md, «It feels instant»)', async () => {
      mockPin.mockReturnValueOnce(new Promise(() => {}));
      mockMute.mockReturnValueOnce(new Promise(() => {}));
      await render(<TeamBoard />);
      await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
      await fireEvent.press(screen.getByText('Fijar'));
      expect(mockMarks.change).toHaveBeenCalledWith('c', { pinnedAt: expect.any(String) });
      expect(screen.queryByTestId('chat-menu')).toBeNull();
      await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
      await fireEvent.press(screen.getByText('Silenciar'));
      await fireEvent.press(screen.getByText('Siempre'));
      expect(mockMarks.change).toHaveBeenLastCalledWith('c', { muted: 'always' });
      expect(screen.queryByTestId('chat-menu')).toBeNull();
    });

    it('opens the menu from the screen reader\'s action, which says the chat\'s state', async () => {
      mockMarks.marks = [mark('c', { pinnedAt: '2026-12-12T09:00:00Z' })];
      await render(<TeamBoard />);
      const row = screen.getByTestId('agent-finanzas');
      expect(row.props.accessibilityLabel).toMatch(/^Cuentas\. fijado\. /);
      expect(row.props.accessibilityActions).toEqual([{ name: 'longpress', label: 'Opciones del chat' }]);
      await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'longpress' } });
      expect(screen.getByText('Dejar de fijar')).toBeOnTheScreen();
    });

    it('doesn\'t offer «Marcar como no leído» on a chat nobody has written in: opening it could never clear it', async () => {
      await render(<TeamBoard />);
      await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
      expect(screen.getByText('Silenciar')).toBeOnTheScreen();
      expect(screen.queryByText('Marcar como no leído')).toBeNull();
    });

    it('says when the marks could not be read, and keeps the usual order', async () => {
      mockMarks.failed = true;
      await render(<TeamBoard />);
      expect(screen.getByTestId('marks-failed')).toBeOnTheScreen();
      expect(agentOrder()).toEqual(['agent-redes', 'agent-finanzas', 'agent-secretaria']);
    });
  });
});

describe('Equipo’s filters (agents-under-agents.md)', () => {
  const mine = (a: Agent) => ({ ...a, reportsTo: 'u1', reportsToAgent: null }) as Agent;
  const theirs = (a: Agent) => ({ ...a, reportsTo: 'u2', reportsToAgent: null }) as Agent;
  // The filter a test chose is kept on the «phone»: no other test may open on it.
  const forget = async () => {
    const storage = require('@react-native-async-storage/async-storage');
    await (storage.default ?? storage).clear();
  };
  beforeEach(async () => {
    mockCount.mockClear();
    await forget();
  });
  afterEach(forget);

  it('opens on the person’s own agents, and «Míos» shows everyone’s with one tap, counted', async () => {
    mockTeam.agents.items = [mine(secretaria), mine(cuentas), theirs(redes)];
    await render(<TeamBoard />);
    expect(screen.queryByTestId('agent-redes')).toBeNull();
    expect(screen.getByTestId('agent-finanzas')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('filter-mine')));
    expect(screen.getByTestId('agent-redes')).toBeTruthy();
    expect(mockCount).toHaveBeenCalledWith('o', 'team_filtered', { filter: 'all' });
  });

  it('never shows a helper, and says when nobody matches with a way out', async () => {
    const helper = { ...agent('h', 'Correo', 'redes', 'direccion'), reportsTo: null, reportsToAgent: 's' } as Agent;
    mockTeam.agents.items = [mine(secretaria), mine(cuentas), helper];
    mockTeam.working = new Set();
    mockTeam.decisions = [];
    await render(<TeamBoard />);
    expect(screen.queryByTestId('agent-redes')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('filter-working')));
    expect(screen.getByTestId('filters-empty')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('filters-clear')));
    expect(screen.queryByTestId('filters-empty')).toBeNull();
    expect(screen.queryByTestId('agent-redes')).toBeNull();
  });

  it('opens the rest in a sheet that says how many it shows', async () => {
    mockTeam.agents.items = [mine(secretaria), mine(cuentas), theirs(redes)];
    await render(<TeamBoard />);
    await act(async () => fireEvent.press(screen.getByTestId('filter-more')));
    expect(screen.getByText('Ver 2 agentes')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('sheet-person-u2')));
    expect(screen.getByText('Ver 3 agentes')).toBeTruthy();
    expect(screen.getByText('De Álvaro')).toBeTruthy();
  });
});

describe('drafts on the cards, as in WhatsApp', () => {
  // The screen comes into view: its focus effects run.
  beforeEach(() => {
    jest.mocked(useFocusEffect).mockImplementation((effect) => useEffect(effect, [effect]));
    // Drafts live for the session: each test starts with none.
    for (const chat of ['general', 'agent:s', 'agent:c', 'agent:r']) saveDraft(draftKey('u1', 'o', chat), '');
  });
  const settle = () => act(async () => {});

  it('keeps the draft on a pinned, silenced card, and its menu', async () => {
    saveDraft(draftKey('u1', 'o', 'agent:c'), 'Revisa la factura');
    mockMarks.marks = [mark('c', { pinnedAt: '2026-12-12T09:00:00Z', muted: 'always' })];
    mockTeam.decisions = [];
    await render(<TeamBoard />);
    await settle();
    expect(screen.getByTestId('agent-finanzas').props.accessibilityLabel).toMatch(/fijado.*silenciado.*Borrador: Revisa la factura/);
    await fireEvent(screen.getByTestId('agent-finanzas'), 'longPress');
    expect(screen.getByText('Dejar de fijar')).toBeOnTheScreen();
  });

  it('says «Borrador:» and the words left in General and in an agent\'s chat instead of their last line', async () => {
    mockTeam.threads = [general, { ...general, id: 't', kind: 'agent', agentId: 's', title: 'Secretaría', lastAuthor: 'Bea', lastText: 'Hoy la cierro yo', unread: false }];
    saveDraft(draftKey('u1', 'o', 'general'), 'mañana\nlo hablamos');
    saveDraft(draftKey('u1', 'o', 'agent:s'), 'Prepárame el cierre');
    await render(<TeamBoard />);
    await settle();
    const drafts = screen.getAllByTestId('card-draft');
    expect(drafts.map((d) => d.props.children[2])).toEqual(['mañana lo hablamos', 'Prepárame el cierre']);
    expect(screen.getAllByText('Borrador:')[0]!.props.className).toContain('text-accent');
    expect(screen.queryByText('Álvaro: hola')).toBeNull();
    expect(screen.queryByText(/Hoy la cierro yo/)).toBeNull();
    expect(screen.getByTestId('agent-secretaria').props.accessibilityLabel).toContain('Borrador: Prepárame el cierre');
  });

  it('keeps each chat\'s own: another organisation\'s or another person\'s draft shows nowhere, and a sent one is gone', async () => {
    saveDraft(draftKey('u2', 'o', 'general'), 'de Álvaro');
    saveDraft(draftKey('u1', 'otra', 'agent:c'), 'de otra empresa');
    saveDraft(draftKey('u1', 'o', 'agent:r'), '');
    saveDraft(draftKey('u1', 'o', 'general'), '');
    await render(<TeamBoard />);
    await settle();
    expect(screen.queryByTestId('card-draft')).toBeNull();
    expect(screen.getByText('Álvaro: hola')).toBeOnTheScreen();
  });

  it('reads them again when Equipo comes back into view, so a draft just left shows at once', async () => {
    const effects = new Set<() => void>();
    jest.mocked(useFocusEffect).mockImplementation((effect) => {
      effects.add(effect);
      useEffect(effect, [effect]);
    });
    await render(<TeamBoard />);
    await settle();
    expect(screen.queryByTestId('card-draft')).toBeNull();
    saveDraft(draftKey('u1', 'o', 'agent:r'), 'Revisa la factura');
    await act(async () => effects.forEach((e) => e()));
    expect(screen.getByTestId('card-draft').props.children[2]).toBe('Revisa la factura');
  });

  it('leaves a decision waiting on the card: the question still says what is the person\'s to take', async () => {
    // Cuentas has a decision waiting (the fixtures' d1).
    saveDraft(draftKey('u1', 'o', 'agent:c'), 'Revisa la factura');
    await render(<TeamBoard />);
    await settle();
    expect(screen.queryByTestId('card-draft')).toBeNull();
    expect(screen.getByTestId('agent-finanzas').props.accessibilityLabel).not.toContain('Borrador');
  });
});
