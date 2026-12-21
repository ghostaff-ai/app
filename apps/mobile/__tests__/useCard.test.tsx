import { act, renderHook, waitFor } from '@testing-library/react-native';
import { actionCardFromRow, proposalCardFromRow } from '@ghostaff/shared/services';
import { useCard } from '@/lib/hooks/useDecisions';

// An action or a photo proposal opened by its route (card-screen.md, PR 1): the one card, or gone.
const action = actionCardFromRow(
  { id: 'a1', thread_id: 't1', agent_id: 'g1', agent_name: 'Redes', agent_ghost: 'redes', label: 'Publicar', preview: 'texto', created_at: '2026-12-02T10:00:00Z', message_id: 'm1' },
  'o',
);
const proposal = proposalCardFromRow(
  {
    agent_id: 'g2',
    proposal: { title: 'Proveedores', why: null, block: { kind: 'series' as const, title: 'Proveedores', unit: null, shape: 'bars' as const, points: [] as [string, number][] } },
    updated_at: '2026-12-02T08:45:00Z',
    agents: { name: 'Dirección', ghost: 'secretaria' },
  },
  'o',
);
const mockActions = jest.fn(async () => [action]);
const mockProposals = jest.fn(async () => [proposal]);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The screen coming back to the front, on demand: what was answered meanwhile elsewhere shows.
let mockRefocus: (() => void) | null = null;
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void) => {
    mockRefocus = cb;
    require('react').useEffect(() => cb(), [cb]);
  },
}));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ listPendingActions: () => mockActions(), listPhotoProposals: () => mockProposals() }, { real: 'all' }),
);

describe('useCard', () => {
  it('finds an action by its id and a proposal by its agent', async () => {
    const a = await renderHook(() => useCard('o', 'accion', 'a1'));
    await waitFor(() => expect(a.result.current.card).toBe(action));
    const p = await renderHook(() => useCard('o', 'foto', 'g2'));
    await waitFor(() => expect(p.result.current.card).toBe(proposal));
  });

  it('says it is gone once answered elsewhere', async () => {
    const { result } = await renderHook(() => useCard('o', 'accion', 'nope'));
    await waitFor(() => expect(result.current.card).toBeNull());
  });

  it('reads it again when its screen comes back to the front', async () => {
    const { result } = await renderHook(() => useCard('o', 'accion', 'a1'));
    await waitFor(() => expect(result.current.card).toBe(action));
    mockActions.mockResolvedValueOnce([]); // approved in the chat meanwhile
    await act(async () => mockRefocus?.());
    await waitFor(() => expect(result.current.card).toBeNull());
  });

  it('says why when it cannot be read', async () => {
    mockActions.mockRejectedValueOnce(new Error('sin red'));
    const { result } = await renderHook(() => useCard('o', 'accion', 'a1'));
    await waitFor(() => expect(result.current.error).toBe('Algo ha fallado. Prueba otra vez.'));
    expect(result.current.card).toBeUndefined();
  });
});
