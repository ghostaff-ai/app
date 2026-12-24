import { type CodeEvidence, describeError, type Plan } from '@ghostaff/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import TaskScreen from '@/app/(app)/plan/tarea/[id]';
import { setCacheOwner } from '@/lib/cache';
import { task } from '@/test/planFixtures';

// A mirrored task's «Historia»: what the code says of its plan, a line each, its PRs and commits opening on GitHub.

let mockPlan: Plan = { milestones: [], tasks: [] };
const NOTHING: CodeEvidence = { commits: [], pulls: [], branch: 'develop', doneEnv: 'beta' };
const mockEvidence = jest.fn(async (..._a: unknown[]) => NOTHING);

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices(
    {
      listPlan: async () => mockPlan,
      listTaskEvidence: (...a: unknown[]) => mockEvidence(...a),
      listAgents: async () => [{ id: 'mk', name: 'Marketing', ghost: 'redes', isMain: false }],
      listMembers: async () => [],
      myAgentLevels: async () => ({}),
      listWorkingAgents: async () => new Set(),
      listOpenDecisions: async () => [],
      listPendingActions: async () => [],
      listPhotoProposals: async () => [],
      listHeldQuestions: async () => [],
    },
    { real: ['sortInbox'] },
  ),
);
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return {
    useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]),
    useLocalSearchParams: () => ({ id: 'tablero' }),
    router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn() },
    Stack: { Screen: () => null },
    Link: jest.requireActual('../test/routerLink').Link,
  };
});
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o', name: 'Ghostaff', kind: 'company' } }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }) }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/avatars', () => ({ useAvatars: () => ({ pathOf: () => null }), usePhotoUrl: () => null }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/format', () => ({ ...jest.requireActual('@/lib/format'), todayIso: (at?: Date) => (at ? jest.requireActual('@/lib/format').todayIso(at) : '2026-12-28') }));

const source = { repo: 'ghostaff-ai/app', plan: 'plan-tab-v2', stage: 'ongoing' as const };
const mirrored = task('tablero', { title: 'El tablero del plan', state: 'doing', source, created: '2026-12-18' });
const texts = () => screen.getAllByTestId(/^plan-history-/).map((n) => screen.getByTestId(n.props.testID).props.accessibilityLabel);

beforeEach(() => {
  setCacheOwner(null);
  setCacheOwner('u');
  mockPlan = { milestones: [], tasks: [mirrored] };
  mockEvidence.mockReset();
  mockEvidence.mockImplementation(async () => NOTHING);
  jest.mocked(WebBrowser.openBrowserAsync).mockClear();
});

it('tells the task’s history, commits oldest first and only the open pull requests', async () => {
  mockPlan = {
    milestones: [],
    tasks: [{ ...mirrored, state: 'done', done: '2026-12-20', agentToldAt: '2026-12-19T12:00:00Z', owner: { kind: 'agent', agentId: 'mk', slug: 'marketing' } }],
  };
  mockEvidence.mockImplementation(async () => ({
    ...NOTHING,
    commits: [
      { sha: 'b2c3d4e5f6a7', message: 'fix: dos', pr: null, committedAt: '2026-12-20T12:00:00Z', reachedAt: null },
      { sha: 'a1b2c3d4e5f6', message: 'feat: uno (#356)', pr: 356, committedAt: '2026-12-19T12:00:00Z', reachedAt: '2026-12-20T12:00:00Z' },
    ],
    pulls: [
      { number: 371, title: 'Tres', open: true },
      { number: 340, title: 'Cerrada', open: false },
    ],
  }));
  await render(<TaskScreen />);
  await screen.findByText('PR #371 abierto');
  expect(screen.getByText('Historia')).toBeTruthy();
  expect(texts()).toEqual([
    'Creada, 18 dic',
    'Marketing empieza, 19 dic',
    'PR #356 · develop, 19 dic → beta, 20 dic',
    'b2c3d4e · develop, 20 dic',
    'PR #371 abierto',
    'Hecha, 20 dic',
  ]);
  expect(mockEvidence).toHaveBeenCalledWith({}, 'o', 'ghostaff-ai/app', 'plan-tab-v2');
});

it('opens a pull request or a commit on GitHub', async () => {
  mockEvidence.mockImplementation(async () => ({
    ...NOTHING,
    commits: [
      { sha: 'b2c3d4e5f6a7', message: 'fix: dos', pr: null, committedAt: '2026-12-20T12:00:00Z', reachedAt: null },
      { sha: 'a1b2c3d4e5f6', message: 'feat: uno (#356)', pr: 356, committedAt: '2026-12-19T12:00:00Z', reachedAt: null },
    ],
    pulls: [{ number: 371, title: 'Tres', open: true }],
  }));
  await render(<TaskScreen />);
  for (const name of ['PR #356 · develop, 19 dic', 'b2c3d4e · develop, 20 dic', 'PR #371 abierto']) await fireEvent.press(await screen.findByRole('link', { name }));
  expect(jest.mocked(WebBrowser.openBrowserAsync).mock.calls).toEqual([
    ['https://github.com/ghostaff-ai/app/pull/356'],
    ['https://github.com/ghostaff-ai/app/commit/b2c3d4e5f6a7'],
    ['https://github.com/ghostaff-ai/app/pull/371'],
  ]);
});

it('says a commit’s day alone before the source’s first read names a branch', async () => {
  mockEvidence.mockImplementation(async () => ({ ...NOTHING, branch: null, commits: [{ sha: 'a1b2c3d4e5f6', message: 'uno', pr: 356, committedAt: '2026-12-19T12:00:00Z', reachedAt: null }] }));
  await render(<TaskScreen />);
  expect(await screen.findByText('PR #356 · 19 dic')).toBeTruthy();
});

it('with no code yet says only when it was written down', async () => {
  await render(<TaskScreen />);
  await screen.findByText('Creada, 18 dic');
  expect(texts()).toEqual(['Creada, 18 dic']);
});

it('has no «Historia» with nothing to tell', async () => {
  mockPlan = { milestones: [], tasks: [{ ...mirrored, created: null }] };
  await render(<TaskScreen />);
  await screen.findByTestId('plan-task-title');
  expect(screen.queryByText('Historia')).toBeNull();
});

it('says why when the code can’t be read, keeping what the plan knows', async () => {
  mockEvidence.mockImplementation(async () => {
    throw new Error('no code_commits');
  });
  await render(<TaskScreen />);
  expect(await screen.findByText(describeError(new Error('no code_commits')).text)).toBeTruthy();
  expect(screen.getByText('Creada, 18 dic')).toBeTruthy();
});

it('reads nothing of the code for a task written here', async () => {
  mockPlan = { milestones: [], tasks: [{ ...mirrored, source: null }] };
  await render(<TaskScreen />);
  await screen.findByTestId('plan-task-title');
  expect(screen.queryByText('Historia')).toBeNull();
  expect(mockEvidence).not.toHaveBeenCalled();
});
