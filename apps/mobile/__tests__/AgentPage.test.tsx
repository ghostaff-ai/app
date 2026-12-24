import type { Agent, Block, ChatMessage, Decision } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AgentPage } from '@/components/agent/AgentPage';
import type { AgentOverview } from '@/lib/hooks/useAgentOverview';
import { widgetAskText } from '@/lib/widgetAsks';

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() }, useFocusEffect: () => {} }));
jest.mock('@/components/ghost/GhostViewer', () => ({ GhostViewer: () => null }));
jest.mock('@/components/collection/CollectionView', () => ({ AgentCollections: () => null }));
jest.mock('@/components/DecisionCard', () => {
  const { Text } = jest.requireActual('react-native');
  return { DecisionCard: ({ decision }: { decision: { id: string } }) => <Text>{decision.id}</Text> };
});
jest.mock('@/lib/hooks/useCollections', () => ({ useCollections: () => ({ items: [], reload: async () => {} }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => ({ url: 'e' }) }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => false }));
const mockTrack = jest.fn(async (..._: unknown[]) => {});
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ answerPhotoProposal: async () => {}, movePhotoBlock: async () => {}, trackEvent: (...a: unknown[]) => mockTrack(...a) }),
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
