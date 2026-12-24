import type { Agent } from '@ghostaff/shared';
import { getAgent, listAgents } from '@ghostaff/shared/services';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { clearCache, peekCache, setCacheOwner, writeCache } from '@/lib/cache';
import { useAgent } from '@/lib/hooks/useAgents';

// One agent and its team from the kept list, for its sheet and the screens under it (app-speed.md).

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => require('@/test/fakeServices').fakeServices({ getAgent: jest.fn(), listAgents: jest.fn() }));

const agent = (id: string, more: Partial<Agent> = {}) => ({ id, orgId: 'o1', name: id, fillsSpare: false, reportsTo: 'u1', reportsToAgent: null, ...more }) as Agent;
const list = jest.mocked(listAgents);
const one = jest.mocked(getAgent);
const held = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((yes, no) => ((resolve = yes), (reject = no)));
  return { promise, resolve, reject };
};

beforeEach(() => {
  list.mockReset();
  one.mockReset();
  setCacheOwner('u1');
});
afterEach(async () => {
  setCacheOwner(null);
  await clearCache();
});

it('knows a kept agent and its team before anything answers, and never reads it on its own', async () => {
  writeCache('agents:o1', [agent('a1'), agent('a2')]);
  list.mockReturnValue(new Promise(() => {}));
  const { result } = await renderHook(() => useAgent('a1', 'o1'));
  expect(result.current.agent?.id).toBe('a1');
  expect(result.current.team).toHaveLength(2);
  expect(one).not.toHaveBeenCalled();
});

it('waits for the list before reading an agent on its own, and gives the team of its organisation', async () => {
  const mine = held<Agent[]>();
  const theirs = [agent('b1', { orgId: 'o2' }), agent('b2', { orgId: 'o2' })];
  list.mockImplementation((_c, orgId) => (orgId === 'o1' ? mine.promise : Promise.resolve(theirs)));
  one.mockResolvedValue(theirs[0]!);
  writeCache('agents:o1', [agent('a1')]);
  const { result } = await renderHook(() => useAgent('b1', 'o1'));
  expect(result.current.agent).toBeUndefined();
  expect(one).not.toHaveBeenCalled();
  await act(async () => mine.resolve([agent('a1')]));
  await waitFor(() => expect(result.current.agent?.id).toBe('b1'));
  await waitFor(() => expect(result.current.team?.map((a) => a.id)).toEqual(['b1', 'b2']));
});

it('says an agent is gone once the list and the agent itself have answered', async () => {
  writeCache('agents:o1', [agent('a1'), agent('a2')]);
  list.mockResolvedValue([agent('a2')]);
  one.mockResolvedValue(null);
  const { result } = await renderHook(() => useAgent('a1', 'o1'));
  await waitFor(() => expect(result.current.agent).toBeNull());
});

it('has no team, rather than an empty one, when it can’t be read', async () => {
  list.mockRejectedValue(new Error('boom'));
  one.mockResolvedValue(agent('a1'));
  const { result } = await renderHook(() => useAgent('a1', 'o1'));
  await waitFor(() => expect(result.current.agent?.id).toBe('a1'));
  expect(result.current.team).toBeNull();
  expect(result.current.error).toBeTruthy();
});

it('of two changes on the way, a refused later one leaves the earlier, and every screen ends with what was saved', async () => {
  let stored = agent('a1');
  list.mockImplementation(async () => [stored]);
  const { result } = await renderHook(() => useAgent('a1', 'o1'));
  await waitFor(() => expect(result.current.agent).toBeTruthy());
  const first = held<void>();
  const second = held<void>();
  let refused: Promise<unknown> = Promise.resolve();
  await act(async () => {
    void result.current.change('a1', { reportsTo: 'u2' }, () => first.promise);
    refused = result.current.change('a1', { reportsTo: 'u3' }, () => second.promise).catch((e: Error) => e.message);
  });
  expect(result.current.agent?.reportsTo).toBe('u3');
  await act(async () => second.reject(new Error('no')));
  expect(await refused).toBe('no');
  expect(result.current.agent?.reportsTo).toBe('u2');
  stored = agent('a1', { reportsTo: 'u2' });
  await act(async () => first.resolve());
  await waitFor(() => expect(peekCache<Agent[]>('agents:o1')?.[0]?.reportsTo).toBe('u2'));
  expect(result.current.agent?.reportsTo).toBe('u2');
});

it('keeps a saved change when the team can’t be read again', async () => {
  const warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
  list.mockResolvedValueOnce([agent('a1')]).mockRejectedValue(new Error('boom'));
  const { result } = await renderHook(() => useAgent('a1', 'o1'));
  await waitFor(() => expect(result.current.agent).toBeTruthy());
  await act(async () => result.current.change('a1', { fillsSpare: true }, async () => {}));
  await waitFor(() => expect(peekCache<Agent[]>('agents:o1')?.[0]?.fillsSpare).toBe(true));
  expect(result.current.agent?.fillsSpare).toBe(true);
  warned.mockRestore();
});

it('keeps a saved change of an agent read on its own when its team can’t be read at all', async () => {
  const warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
  list.mockRejectedValue(new Error('boom'));
  one.mockResolvedValue(agent('a1'));
  const { result } = await renderHook(() => useAgent('a1', 'o1'));
  await waitFor(() => expect(result.current.agent?.id).toBe('a1'));
  await act(async () => result.current.change('a1', { fillsSpare: true }, async () => {}));
  await waitFor(() => expect(warned).toHaveBeenCalled());
  expect(result.current.agent?.fillsSpare).toBe(true);
  warned.mockRestore();
});
