import type { AgentPhoto, AgentRun } from '@ghostaff/shared';
import { listAgentPhotos, listLatestRuns } from '@ghostaff/shared/services';
import { act, renderHook } from '@testing-library/react-native';
import { useTeamCards } from '@/lib/hooks/useTeamCards';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({ listAgentPhotos: jest.fn(), listLatestRuns: jest.fn() }));

const photo = { agentId: 'a', blocks: [] } as unknown as AgentPhoto;
const run = { id: 'r', agentId: 'a', summary: 'Hecho' } as AgentRun;

beforeEach(() => {
  jest.mocked(listAgentPhotos).mockReset();
  jest.mocked(listLatestRuns).mockReset();
});

describe('useTeamCards', () => {
  it('reads the organisation’s photos and last runs, by agent', async () => {
    jest.mocked(listAgentPhotos).mockResolvedValue([photo]);
    jest.mocked(listLatestRuns).mockResolvedValue([run]);
    const { result } = await renderHook(() => useTeamCards('o'));
    expect(result.current.loaded).toBe(false);
    await act(() => result.current.reload());
    expect(result.current.loaded).toBe(true);
    expect(listAgentPhotos).toHaveBeenCalledWith({}, 'o');
    expect(result.current.photos.get('a')).toBe(photo);
    expect(result.current.runs.get('a')).toBe(run);
    expect(result.current.failed).toBe(false);
  });

  it('keeps what it could read when the other fails, and says so', async () => {
    jest.mocked(listAgentPhotos).mockRejectedValue(new Error('down'));
    jest.mocked(listLatestRuns).mockResolvedValue([run]);
    const { result } = await renderHook(() => useTeamCards('o'));
    await act(() => result.current.reload());
    expect(result.current.runs.get('a')).toBe(run);
    expect(result.current.photos.size).toBe(0);
    expect(result.current.failed).toBe(true);
  });

  it('drops an answer for an organisation the person has left, and starts the new one empty', async () => {
    let answer: (p: AgentPhoto[]) => void = () => {};
    jest.mocked(listAgentPhotos).mockReturnValueOnce(new Promise((r) => (answer = r)));
    jest.mocked(listLatestRuns).mockResolvedValue([run]);
    const { result, rerender } = await renderHook(({ org }: { org: string }) => useTeamCards(org), { initialProps: { org: 'o' } });
    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.reload();
    });
    await rerender({ org: 'p' });
    await act(async () => {
      answer([photo]);
      await pending;
    });
    expect(result.current.photos.size).toBe(0);
    expect(result.current.runs.size).toBe(0);
  });
});
