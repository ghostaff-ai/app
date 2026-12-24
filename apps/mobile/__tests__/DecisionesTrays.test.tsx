import type { Decision, Episode, Program, Tray } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { cacheWritten, clearCache, setCacheOwner, writeCache } from '@/lib/cache';
import Decisiones from '@/app/(app)/(tabs)/decisiones';

// Decisiones with the agents' trays (sede-and-trays.md, decision 3): beside the deck, a row per tray
// with items waiting; «Nada que decidir» only when there are neither decisions nor items. Below the trays,
// Escuchar (escuchar.md, decision 1): one row per programme with an episode, drawn as the trays are.

const tray = (name: string, n: number): Tray => ({
  id: `t-${name}`,
  orgId: 'o',
  agentId: 'a-com',
  agent: { name: 'Comercial', ghost: 'base' },
  name,
  title: name === 'radar' ? 'Radar' : 'Piezas',
  explanation: null,
  actions: [
    { id: 'si', label: 'Sí' },
    { id: 'no', label: 'No' },
  ],
  items: Array.from({ length: n }, (_, i) => ({ id: `${name}-${i}`, itemId: `i${i}`, content: { title: `E${i}`, detail: null, text: null, link: null, tags: [] }, answer: null })),
  updatedAt: '2026-12-09T10:00:00Z',
});
const decision = { id: 'd1', orgId: 'o', recordId: 'd1', sourcePath: '', area: 'seo', kind: 'titulo', question: '¿Cambio el título?', context: '', proposedBy: 'seo', createdOn: '2026-12-09', ruleProposal: null, recommendation: 'Cambiar', ifYes: null, ifNo: null, quote: null, sources: [], dueOn: null, options: [], recommendedOption: null, highStakes: false, agent: null, answer: null, closedAt: null } as Decision;

let mockDecisions: Decision[] | Promise<Decision[]> = [];
let mockHeld: { id: string; orgId: string }[] = [];
let mockTrays: Tray[] | Promise<Tray[]> = [];
let mockPrograms: Program[] | Promise<Program[]> = [];
const episode = (id: string, heard: boolean | null): Episode => ({
  id,
  programId: 'p1',
  number: 1,
  title: id,
  publishedOn: '2026-12-14',
  summary: 'Resumen.',
  audios: [{ lang: 'es', path: `o/t/${id}.mp3`, mediaType: 'audio/mpeg', durationMs: null, sections: [] }],
  scriptPath: null,
  decisionRecordId: null,
  progress: heard === null ? null : { positionMs: 0, heard, lang: 'es', durationMs: null },
});
const program = (episodes: Episode[]): Program => ({ id: 'p1', orgId: 'o', agentId: 'a-prod', agent: { name: 'Productor', ghost: 'base' }, name: 'La Mesa', description: null, cover: null, episodes });
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listOpenDecisions: async () => mockDecisions,
      listPendingActions: async () => [],
      listPhotoProposals: async () => [],
      listHeldQuestions: async () => mockHeld,
      listMySnoozes: async () => ({}),
      listMyActionSnoozes: async () => ({}),
      listAskedDecisions: async () => new Set(),
      listTrays: async () => mockTrays,
      listPrograms: async () => mockPrograms,
    },
    { real: ['sortInbox'] },
  ),
);
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return { useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]), router: { push: jest.fn(), navigate: jest.fn() }, Link: jest.requireActual('../test/routerLink').Link };
});
const mockSetOnScreen = jest.fn();
jest.mock('@/lib/push/PushProvider', () => ({ usePush: () => ({ setOnScreen: mockSetOnScreen, leaveScreen: () => {} }) }));
jest.mock('@/components/SpacesMenu', () => ({ SpaceButton: () => null }));
jest.mock('@/lib/tabs', () => ({ useTabScreenTop: () => 0, useTabBarSpace: () => 0, setTabBarHidden: jest.fn() }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => false }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/components/DecisionDeck', () => {
  const { Text } = require('react-native');
  return { DecisionDeck: ({ cards }: { cards: Decision[] }) => <Text testID="deck">{cards.length} en el mazo</Text>, DeckToast: () => null };
});

beforeEach(async () => {
  mockPrograms = [];
  // Each test opens the app anew: nothing answered yet.
  await clearCache();
});

describe('«Nada que decidir» and what is kept', () => {
  beforeEach(() => setCacheOwner('u'));
  afterEach(() => setCacheOwner(null));
  const never = <T,>() => new Promise<T>(() => {});

  it('waits for the server on a fresh launch, even with an empty list kept from before', async () => {
    writeCache('inbox:o', []);
    writeCache('trays:o', []);
    await cacheWritten();
    setCacheOwner(null);
    setCacheOwner('u');
    let answer: (list: Decision[]) => void = () => {};
    mockDecisions = new Promise((r) => (answer = r));
    mockTrays = [];
    await render(<Decisiones />);
    await act(async () => {});
    expect(screen.getByTestId('skeleton')).toBeTruthy();
    expect(screen.queryByText('Nada que decidir')).toBeNull();
    await act(async () => answer([]));
    expect(screen.getByText('Nada que decidir')).toBeTruthy();
  });

  it('waits for the trays too', async () => {
    mockDecisions = [];
    let answer: (list: Tray[]) => void = () => {};
    mockTrays = new Promise((r) => (answer = r));
    await render(<Decisiones />);
    await act(async () => {});
    expect(screen.queryByText('Nada que decidir')).toBeNull();
    await act(async () => answer([]));
    expect(screen.getByText('Nada que decidir')).toBeTruthy();
  });

  it('says it at once on a return, and shows what the read brings', async () => {
    mockDecisions = [];
    mockTrays = [];
    const first = await render(<Decisiones />);
    await screen.findByText('Nada que decidir');
    await first.unmount();
    let answer: (list: Decision[]) => void = () => {};
    mockDecisions = new Promise((r) => (answer = r));
    await render(<Decisiones />);
    expect(screen.getByText('Nada que decidir')).toBeTruthy();
    expect(screen.queryByTestId('skeleton')).toBeNull();
    await act(async () => answer([decision]));
    expect(await screen.findByTestId('deck')).toBeTruthy();
  });

  it('waits again for the next person', async () => {
    mockDecisions = [];
    mockTrays = [];
    const first = await render(<Decisiones />);
    await screen.findByText('Nada que decidir');
    await first.unmount();
    setCacheOwner('v');
    mockDecisions = never();
    await render(<Decisiones />);
    await act(async () => {});
    expect(screen.queryByText('Nada que decidir')).toBeNull();
  });

  it('shows «Reintentar» at work after a failed read', async () => {
    mockDecisions = Promise.reject(new Error('sin red'));
    mockTrays = [];
    await render(<Decisiones />);
    const retry = await screen.findByText('Reintentar');
    let answer: (list: Decision[]) => void = () => {};
    mockDecisions = new Promise((r) => (answer = r));
    await fireEvent.press(retry);
    expect(screen.getByTestId('skeleton')).toBeTruthy();
    await act(async () => answer([]));
    expect(screen.getByText('Nada que decidir')).toBeTruthy();
  });
});

describe('Decisiones with trays', () => {
  it('shows a row per tray with items waiting, how many and whose, when no decision waits', async () => {
    mockDecisions = [];
    mockTrays = [tray('radar', 40), tray('piezas', 1)];
    await render(<Decisiones />);
    expect(await screen.findByTestId('tray-row-radar')).toBeTruthy();
    expect(screen.getByText('Radar')).toBeTruthy();
    expect(screen.getByText('40')).toBeTruthy();
    expect(screen.getByTestId('tray-row-piezas')).toBeTruthy();
    expect(screen.getAllByText('Comercial')).toHaveLength(2);
    expect(screen.queryByText('Nada que decidir')).toBeNull();
  });

  it('shows the trays it had at once, and what the read says when it lands', async () => {
    setCacheOwner('u');
    writeCache('trays:o', [tray('radar', 3)]);
    let answer: (list: Tray[]) => void = () => {};
    mockDecisions = [];
    mockTrays = new Promise<Tray[]>((r) => (answer = r));
    await render(<Decisiones />);
    expect(screen.getByTestId('tray-row-radar')).toBeTruthy();
    await act(async () => answer([tray('piezas', 1)]));
    expect(await screen.findByTestId('tray-row-piezas')).toBeTruthy();
    expect(screen.queryByTestId('tray-row-radar')).toBeNull();
    setCacheOwner(null);
    await clearCache();
  });

  it('says «Nada que decidir» only when there are neither decisions nor items', async () => {
    mockDecisions = [];
    mockTrays = [];
    await render(<Decisiones />);
    expect(await screen.findByText('Nada que decidir')).toBeTruthy();
    expect(screen.queryByTestId(/^tray-row-/)).toBeNull();
  });

  it('says how many wait for the morning when the day\'s questions are done, and shows them if asked', async () => {
    mockDecisions = [decision];
    mockHeld = [{ id: 'd1', orgId: 'o' }];
    mockTrays = [];
    await render(<Decisiones />);
    expect(await screen.findByText('1 más espera a mañana por la mañana.')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('deck-show-aside')));
    expect(await screen.findByTestId('deck')).toHaveTextContent('1 en el mazo');
    mockHeld = [];
  });

  it('puts the decisions first, in focus, as before', async () => {
    mockDecisions = [decision];
    mockTrays = [tray('radar', 3)];
    await render(<Decisiones />);
    expect(await screen.findByTestId('deck')).toHaveTextContent('1 en el mazo');
    expect(screen.queryByTestId('tray-row-radar')).toBeNull();
  });

  it('clears the daily push from the phone while it is on view', async () => {
    mockSetOnScreen.mockClear();
    mockDecisions = [];
    mockTrays = [];
    await render(<Decisiones />);
    await screen.findByText('Nada que decidir');
    expect(mockSetOnScreen).toHaveBeenCalledWith('/decisiones');
  });
});

describe('Escuchar in Decisiones', () => {
  it('shows a row per programme below the trays, with how many episodes you haven’t heard', async () => {
    mockDecisions = [];
    mockTrays = [tray('radar', 2)];
    mockPrograms = [program([episode('e3', null), episode('e2', false), episode('e1', true)])];
    await render(<Decisiones />);
    const row = await screen.findByTestId('program-row-La Mesa');
    expect(row).toBeTruthy();
    expect(screen.getByText('Escuchar')).toBeTruthy();
    expect(screen.getByText('Productor')).toBeTruthy();
    expect(screen.getByLabelText('La Mesa, de Productor: 2 sin escuchar')).toBeTruthy();
    // Below Bandejas.
    expect(screen.getAllByTestId(/^(tray|program)-row-/).map((n) => n.props.testID)).toEqual(['tray-row-radar', 'program-row-La Mesa']);
  });

  it('with nothing to decide, still says «Nada que decidir», with the programmes below', async () => {
    mockDecisions = [];
    mockTrays = [];
    mockPrograms = [program([episode('e1', true)])];
    await render(<Decisiones />);
    expect(await screen.findByLabelText('La Mesa, de Productor: todo escuchado')).toBeTruthy();
    expect(screen.getByText('Nada que decidir')).toBeTruthy();
    expect(screen.queryByText('Bandejas')).toBeNull();
  });

  it('has no section without a programme', async () => {
    mockDecisions = [];
    mockTrays = [tray('radar', 2)];
    mockPrograms = [];
    await render(<Decisiones />);
    await screen.findByTestId('tray-row-radar');
    expect(screen.queryByText('Escuchar')).toBeNull();
  });

  it('doesn’t hold what there is to decide until the programmes are read', async () => {
    mockDecisions = [];
    mockTrays = [];
    let answer: (list: Program[]) => void = () => {};
    mockPrograms = new Promise((r) => (answer = r));
    await render(<Decisiones />);
    expect(await screen.findByText('Nada que decidir')).toBeTruthy();
    // Answered, so the next test doesn't join this read.
    await act(async () => answer([]));
  });

  it('never says «Nada que decidir» for having programmes, before the decisions are read', async () => {
    let answer: (list: Decision[]) => void = () => {};
    mockDecisions = new Promise((r) => (answer = r));
    mockTrays = [];
    mockPrograms = [program([episode('e1', true)])];
    await render(<Decisiones />);
    await act(async () => {});
    expect(screen.queryByText('Nada que decidir')).toBeNull();
    // What it has shows meanwhile: its title, the programmes, and shapes where the answer will be.
    expect(screen.getByText('Decisiones')).toBeTruthy();
    expect(await screen.findByTestId('program-row-La Mesa')).toBeTruthy();
    expect(screen.getByTestId('skeleton')).toBeTruthy();
    await act(async () => answer([decision]));
    expect(await screen.findByTestId('deck')).toBeTruthy();
  });
});
