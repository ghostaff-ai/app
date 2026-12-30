import type { AgentPhoto, AgentRun, Decision } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { useAgentOverview } from '@/lib/hooks/useAgentOverview';

// A read that says the same as what is shown changes nothing, so the agent's page beside the chat isn't drawn for it.

const mockDecisions = [{ id: 'd1', answer: null, agent: { id: 'a' } }, { id: 'd2', answer: null, agent: { id: 'b' } }] as unknown as Decision[];
const mockReadInbox = jest.fn(async () => {});
jest.mock('@/lib/hooks/useDecisions', () => ({ useInbox: () => ({ decisions: mockDecisions, reload: mockReadInbox }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
let mockPhoto: AgentPhoto | null = null;
let mockRuns: AgentRun[] = [];
const mockSlow: Record<string, Promise<void>> = {};
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listAgentRuns: async () => JSON.parse(JSON.stringify(mockRuns)),
    listEndedRuns: async () => JSON.parse(JSON.stringify(mockRuns)),
    getAgentPhoto: async (_c: unknown, agentId: string) => (await mockSlow[agentId], JSON.parse(JSON.stringify(mockPhoto && { ...mockPhoto, agentId }))),
    listWorkingAgents: async () => new Set<string>(),
  }),
);

it('stays the same one until what it reads changes', async () => {
  mockPhoto = { agentId: 'a', blocks: [], proposal: null } as unknown as AgentPhoto;
  mockRuns = [{ id: 'r1', summary: 'Hecho' }] as unknown as AgentRun[];
  const { result, rerender } = await renderHook(() => useAgentOverview('o', 'a'));
  await act(() => result.current.reload());
  const first = result.current;
  expect(first.waiting.map((d) => d.id)).toEqual(['d1']);
  expect(first.photo).toEqual(mockPhoto);
  await rerender({});
  await act(() => result.current.reload());
  expect(result.current).toBe(first);

  // A widget proposed since shows: the dot over the chat's button hangs from it.
  mockPhoto = { ...mockPhoto, proposal: { title: 'Cobros' } } as unknown as AgentPhoto;
  await act(() => result.current.reload());
  expect(result.current.photo?.proposal?.title).toBe('Cobros');
  expect(result.current.runs).toBe(first.runs);
});

it('an answer for the agent you left doesn’t land on the one you are seeing', async () => {
  mockPhoto = { agentId: 'a', blocks: [], proposal: null } as unknown as AgentPhoto;
  let answers = () => {};
  mockSlow.a = new Promise((done) => (answers = done));
  const { result, rerender } = await renderHook(({ id }: { id: string }) => useAgentOverview('o', id), { initialProps: { id: 'a' } });
  const left = result.current.reload();
  await rerender({ id: 'b' });
  await act(() => result.current.reload());
  await act(async () => {
    answers();
    await left;
  });
  expect(result.current.photo?.agentId).toBe('b');
});
