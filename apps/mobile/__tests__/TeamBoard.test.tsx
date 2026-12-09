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
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/components/chat/Message', () => ({ Avatar: () => null }));
jest.mock('@/lib/hooks/useTeam', () => ({ useTeam: () => mockTeam }));
jest.mock('@/lib/hooks/useTeamCards', () => ({ useTeamCards: () => mockCards }));
let mockTrayCount = 0;
jest.mock('@/lib/hooks/useTrays', () => ({ useTrayCount: () => ({ count: mockTrayCount, reload: async () => {} }) }));
// The drafts left half made have their own test (OpenDrafts.test.tsx).
jest.mock('@/components/team/OpenDrafts', () => ({ OpenDrafts: () => null }));

let mockCards: { photos: Map<string, AgentPhoto>; runs: Map<string, AgentRun>; failed: boolean; reload: () => Promise<void> };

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
  jest.mocked(router.navigate).mockClear();
  mockCards = { photos: new Map(), runs: new Map(), failed: false, reload: jest.fn(async () => {}) };
  mockTeam = {
    active: space,
    agents: { items: [secretaria, cuentas, redes], loading: false, error: null },
    threads: [general],
    members: [
      { userId: 'u1', displayName: 'Jaime', role: 'owner' },
      { userId: 'u2', displayName: 'Álvaro', role: 'owner' },
    ],
    decisions: [{ id: 'd1', answer: null, agent: { id: 'c', name: 'Cuentas', ghost: 'finanzas' } } as Decision],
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

  it('puts the main agent first, then whoever is at work, then the rest', async () => {
    await render(<TeamBoard />);
    const ids = screen.getAllByTestId(/^agent-(secretaria|finanzas|redes)$/).map((n) => n.props.testID);
    expect(ids).toEqual(['agent-secretaria', 'agent-redes', 'agent-finanzas']);
  });

  it('opens each agent’s chat from the card and from «Hablar»', async () => {
    await render(<TeamBoard />);
    await fireEvent.press(screen.getByTestId('agent-secretaria'));
    expect(router.push).toHaveBeenCalledWith('/chat/s');
    await fireEvent.press(screen.getByTestId('agent-finanzas-talk'));
    expect(router.push).toHaveBeenCalledWith('/chat/c');
  });

  it('shows an agent’s goal, else its first figures, and what it did last', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-09T15:00:00'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    mockCards.photos = new Map([
      ['c', photo('c', [{ kind: 'figure', title: 'Caja', value: 8420, unit: '€', change: null, period: null }])],
      ['r', photo('r', [{ kind: 'goal', title: 'Seguidores', unit: null, base: 0, from: '2026-12-01', target: 2000, by: '2026-12-31', points: [['2026-12-09', 1284]] }])],
    ]);
    mockCards.runs = new Map([
      ['c', { id: 'run', agentId: 'c', summary: 'Mandó 3 recordatorios de pago.\n\nDetalles…', startedAt: '2026-12-09T12:00:00', finishedAt: new Date('2026-12-09T12:50:00').toISOString() } as AgentRun],
    ]);
    await render(<TeamBoard />);
    expect(screen.getByText('Caja')).toBeOnTheScreen();
    expect(screen.getByText('8420 €')).toBeOnTheScreen();
    expect(screen.getByText('Seguidores')).toBeOnTheScreen();
    expect(screen.getByText('Por encima')).toBeOnTheScreen();
    expect(screen.getByText('1284 de 2000')).toBeOnTheScreen();
    expect(screen.getByText('Lo último: Mandó 3 recordatorios de pago. · hace 2 h')).toBeOnTheScreen();
    expect(screen.queryAllByTestId('card-last')).toHaveLength(1);
    jest.useRealTimers();
  });

  it('says on a card the last thing said in its chat, signed, when no run is newer', async () => {
    mockTeam.threads = [general, { ...general, id: 't', kind: 'agent', agentId: 's', title: 'Secretaría', lastAuthor: 'Bea', lastText: 'Hoy la cierro yo', unread: false }];
    await render(<TeamBoard />);
    expect(screen.getByText(/^Lo último: Bea: Hoy la cierro yo · /)).toBeOnTheScreen();
  });

  it('still shows the cards when their figures can’t be read, and says so', async () => {
    mockCards.failed = true;
    await render(<TeamBoard />);
    expect(screen.getByTestId('agent-secretaria')).toBeOnTheScreen();
    expect(screen.getByTestId('cards-failed')).toBeOnTheScreen();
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

  it('says on top how many decisions wait for you, all agents together, and opens Decisiones', async () => {
    mockTeam.decisions = [
      { id: 'd1', answer: null, agent: { id: 'c', name: 'Cuentas', ghost: 'finanzas' } } as Decision,
      { id: 'd2', answer: null, agent: null } as Decision,
      { id: 'd3', answer: 'yes', agent: { id: 's', name: 'Secretaría', ghost: 'secretaria' } } as unknown as Decision,
    ];
    await render(<TeamBoard />);
    expect(screen.getByText('Te esperan 2 decisiones')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('team-waiting'));
    expect(router.navigate).toHaveBeenCalledWith('/decisiones');
  });

  it('counts the items waiting in the agents’ trays in the banner too', async () => {
    mockTeam.decisions = [{ id: 'd1', answer: null, agent: null } as Decision];
    mockTrayCount = 40;
    await render(<TeamBoard />);
    expect(screen.getByText('Te esperan 1 decisión y 40 por revisar')).toBeOnTheScreen();
    mockTeam.decisions = [];
    mockTrayCount = 1;
    await render(<TeamBoard />);
    expect(screen.getByText('Te espera 1 por revisar')).toBeOnTheScreen();
    mockTrayCount = 0;
  });

  it('has no banner when nothing waits', async () => {
    mockTeam.decisions = [];
    await render(<TeamBoard />);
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

  it('draws how a goal got where it is when it has more than one point', async () => {
    mockCards.photos = new Map([
      ['r', photo('r', [{ kind: 'goal', title: 'Seguidores', unit: null, base: 0, from: '2026-12-01', target: 2000, by: '2026-12-31', points: [['2026-12-02', 400], ['2026-12-09', 1284]] }])],
    ]);
    await render(<TeamBoard />);
    expect(screen.getByTestId('card-goal-spark', { includeHiddenElements: true })).toBeTruthy();
  });
});
