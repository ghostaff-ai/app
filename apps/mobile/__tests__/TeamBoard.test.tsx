import type { Agent, AgentPhoto, AgentRun, ChatThread, Decision, OrgMember } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { TeamBoard } from '@/components/team/TeamBoard';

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
jest.mock('@/lib/tabs', () => ({ useTabScreenTop: () => 0 }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => mockDesktop }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/components/chat/Message', () => ({ Avatar: () => null }));
jest.mock('@/lib/hooks/useTeam', () => ({ useTeam: () => mockTeam }));
jest.mock('@/lib/hooks/useTeamCards', () => ({ useTeamCards: () => mockCards }));
// The drafts left half made have their own test (OpenDrafts.test.tsx).
jest.mock('@/components/team/OpenDrafts', () => ({ OpenDrafts: () => null }));

let mockCards: { photos: Map<string, AgentPhoto>; runs: Map<string, AgentRun>; failed: boolean; loaded: boolean; reload: () => Promise<void> };

const photo = (agentId: string, blocks: AgentPhoto['blocks']): AgentPhoto => ({ agentId, blocks, proposal: null, skipped: [], updatedAt: '2026-12-09T00:00:00Z', error: null }) as AgentPhoto;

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
  jest.mocked(router.push).mockClear();
  mockCards = { photos: new Map(), runs: new Map(), failed: false, loaded: true, reload: jest.fn(async () => {}) };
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
    expect(screen.getAllByText(/^Te espera/)).toHaveLength(1);
    expect(screen.queryByText(/Te esperan/)).toBeNull();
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
});
