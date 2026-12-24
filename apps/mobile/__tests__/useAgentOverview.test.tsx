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
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listAgentRuns: async () => JSON.parse(JSON.stringify(mockRuns)),
    getAgentPhoto: async () => JSON.parse(JSON.stringify(mockPhoto)),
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
