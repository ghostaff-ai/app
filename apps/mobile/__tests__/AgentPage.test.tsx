import type { Agent, Block, ChatMessage, Decision } from '@ghostaff/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AgentPage } from '@/components/agent/AgentPage';
import type { AgentOverview } from '@/lib/hooks/useAgentOverview';
import { widgetAskText } from '@/lib/widgetAsks';

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() }, useFocusEffect: (f: () => void) => jest.requireActual('react').useEffect(f, [f]) }));
jest.mock('@/components/ghost/GhostViewer', () => ({ GhostViewer: () => null }));
jest.mock('@/components/collection/CollectionView', () => ({ AgentCollections: () => null }));
const mockCard = jest.fn();
jest.mock('@/components/DecisionCard', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    DecisionCard: ({ decision }: { decision: { id: string } }) => {
      mockCard(decision.id);
      return <Text>{decision.id}</Text>;
    },
  };
});
const mockReadCollections = jest.fn(async () => {});
jest.mock('@/lib/hooks/useCollections', () => ({ useCollections: () => ({ items: [], reload: mockReadCollections }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'e' }) }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => false }));
const mockTrack = jest.fn(async (..._: unknown[]) => {});
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ listAgentPhotoDays: async () => [], answerPhotoProposal: async () => {}, movePhotoBlock: async () => {}, trackEvent: (...a: unknown[]) => mockTrack(...a) }),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const agent = { id: 'a', orgId: 'o', name: 'Cuentas', ghost: 'finanzas', department: 'finanzas', description: null } as unknown as Agent;
const block: Block = { kind: 'figure', title: 'Cobros', value: 1, unit: null, change: null, period: null };
const overview = (proposing: boolean) =>
  ({
    waiting: [{ id: 'la-propuesta', proposal: { agentId: 'a', title: 'Cobros' } }, { id: 'otra-cosa', proposal: null }] as unknown as Decision[],
    working: false,
    runs: [],
    photo: { agentId: 'a', blocks: [], proposal: proposing ? { title: 'Cobros', why: null, block } : null, archived: [], skipped: [], updatedAt: '2026-12-17T08:00:00Z', error: null },
    reload: async () => {},
  }) as unknown as AgentOverview;
const draw = (over: Partial<Parameters<typeof AgentPage>[0]> = {}) =>
  render(<AgentPage agent={agent} level="talk" overview={overview(true)} messages={[]} send={async () => {}} chatError={null} refreshKey="" {...over} />);

it('answers the widget it proposes among the widgets, not a second time in what waits', async () => {
  await draw();
  expect(screen.getByTestId('proposal-add')).toBeOnTheScreen();
  expect(screen.getByText('otra-cosa')).toBeOnTheScreen();
  expect(screen.queryByText('la-propuesta')).toBeNull();
});

it('says what went wrong in the chat behind it, and stops showing a widget being made', async () => {
  const messages = [{ id: 'm', authorKind: 'person', authorUserId: 'u', authorAgentId: null, state: 'done', deletedAt: null, createdAt: new Date().toISOString(), parts: [{ type: 'text', text: widgetAskText(null, 'altas') }] }] as unknown as ChatMessage[];
  const { unmount } = await draw({ messages });
  expect(screen.getByTestId('widget-being-made')).toBeOnTheScreen();
  await unmount();
  await draw({ messages, chatError: 'No ha podido contestar' });
  expect(screen.queryByTestId('widget-being-made')).toBeNull();
  expect(screen.getByText('No ha podido contestar')).toBeOnTheScreen();
});

it('counts what is done with its widgets, never which or what was written', async () => {
  const counted = () => mockTrack.mock.calls.map((c) => c.slice(1));
  mockTrack.mockClear();
  await draw();
  await fireEvent.press(screen.getByTestId('proposal-add'));
  await waitFor(() => expect(counted()).toEqual([['o', 'widget_answered', { answer: 'add' }]]));
  await fireEvent.press(screen.getByTestId('widget-new'));
  await fireEvent.changeText(screen.getByTestId('widget-words'), 'algo privado');
  await fireEvent.press(screen.getByTestId('widget-send'));
  await waitFor(() => expect(counted()[1]).toEqual(['o', 'widget_asked', { what: 'create' }]));
});

it('tells its last-run widget when it last worked and what waits, which only the page knows', async () => {
  const headlines: Block = { kind: 'headlines', did: 'Revisó', found: null, changes: null, headline: 'Todo cuadra' };
  const end = new Date(Date.now() - 3 * 86_400_000);
  const ended = [{ id: 'r', state: 'done', startedAt: new Date(end.getTime() - 240_000).toISOString(), finishedAt: end.toISOString() }];
  const o = { ...overview(false), ended, photo: { ...overview(false).photo, blocks: [headlines], settings: { order: [], widgets: [{ kind: 'headlines', title: 'Titulares', size: 'large' }] } } } as unknown as AgentOverview;
  await draw({ overview: o, agent: { ...agent, schedule: '30 7 * * *' } as unknown as Agent });
  expect(screen.getByTestId('widget-aside')).toHaveTextContent(/· 4 min$/);
  expect(screen.getByTestId('widget-waiting')).toHaveTextContent('2 decisiones te esperan');
  // 07:30 in Madrid, said in the clock of whoever reads it: the hour depends on the machine, the half past doesn't.
  expect(screen.getByText(/^próxima (hoy|mañana) \d\d:30$/)).toBeOnTheScreen();
});

describe('mounted out of sight beside the chat', () => {
  const page = (over: Partial<Parameters<typeof AgentPage>[0]>) => (
    <AgentPage agent={agent} level="talk" overview={kept} messages={none} send={send} chatError={null} refreshKey={null} {...over} />
  );
  const readAgain = jest.fn(async () => {});
  const kept = { ...overview(true), reload: readAgain };
  const none: ChatMessage[] = [];
  const send = async () => {};
  const asked = (at: Date, id = 'm') =>
    [{ id, authorKind: 'person', authorUserId: 'u', authorAgentId: null, state: 'done', deletedAt: null, createdAt: at.toISOString(), parts: [{ type: 'text', text: widgetAskText(null, 'altas') }] }] as unknown as ChatMessage[];
  beforeEach(() => {
    readAgain.mockClear();
    mockReadCollections.mockClear();
    mockCard.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('reads once as it opens, however late the chat’s history comes, and again when the chat moves', async () => {
    const { rerender } = await render(page({}));
    await rerender(page({ refreshKey: 'm1:done' }));
    expect(readAgain).toHaveBeenCalledTimes(1);
    expect(mockReadCollections).toHaveBeenCalledTimes(1);
    await rerender(page({ refreshKey: 'm2:working' }));
    await rerender(page({ refreshKey: 'm2:done' }));
    expect(readAgain).toHaveBeenCalledTimes(3);
    expect(mockReadCollections).toHaveBeenCalledTimes(3);
  });

  it('reads again on the first message of a chat that had none', async () => {
    const { rerender } = await render(page({}));
    await rerender(page({ refreshKey: '' }));
    expect(readAgain).toHaveBeenCalledTimes(1);
    await rerender(page({ refreshKey: 'm1:done' }));
    expect(readAgain).toHaveBeenCalledTimes(2);
  });

  it('another agent’s last message isn’t this one’s chat moving', async () => {
    const { rerender } = await render(page({ refreshKey: 'm1:done' }));
    await rerender(page({ agent: { ...agent, id: 'b' }, refreshKey: 'other:done' }));
    expect(readAgain).toHaveBeenCalledTimes(1);
  });

  it('draws nothing when the chat draws again for something else, and no card when only a message came', async () => {
    const { rerender } = await render(page({}));
    expect(mockCard).toHaveBeenCalledTimes(1);
    await rerender(page({}));
    await rerender(page({ messages: asked(new Date()) }));
    expect(screen.getByTestId('widget-being-made')).toBeOnTheScreen();
    expect(mockCard).toHaveBeenCalledTimes(1);
  });

  it('looks for a widget just asked for until its minutes are over, with nothing else drawing it, and for the next one', async () => {
    jest.useFakeTimers();
    const { rerender } = await render(page({ messages: asked(new Date()) }));
    readAgain.mockClear();
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(readAgain).toHaveBeenCalledTimes(4);
    await act(async () => jest.advanceTimersByTime(15 * 60_000));
    readAgain.mockClear();
    await act(async () => jest.advanceTimersByTime(60 * 60_000));
    expect(readAgain).not.toHaveBeenCalled();
    await rerender(page({ messages: asked(new Date(), 'next') }));
    await act(async () => jest.advanceTimersByTime(15_000));
    expect(readAgain).toHaveBeenCalledTimes(1);
  });
});
