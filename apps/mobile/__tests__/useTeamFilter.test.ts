import { act, renderHook, waitFor } from '@testing-library/react-native';
import { teamFilterKey, useTeamFilter } from '@/lib/hooks/useTeamFilter';

// What a person last filtered Equipo by, kept on the phone per person and organisation (agents-under-agents.md).

const storage = () => {
  const s = require('@react-native-async-storage/async-storage');
  return (s.default ?? s) as { getItem: jest.Mock; setItem: (k: string, v: string) => Promise<void>; clear: () => Promise<void> };
};
const waiting = { people: [], states: ['waiting' as const], areas: [] };
const mine = { people: ['u1'], states: [], areas: [] };

describe('useTeamFilter', () => {
  beforeEach(() => storage().clear());

  it('keeps a choice per person and organisation, and reads it back on the next visit', async () => {
    const first = await renderHook(() => useTeamFilter('u1', 'o1'));
    await waitFor(() => expect(first.result.current.loaded).toBe(true));
    await act(async () => first.result.current.choose(waiting));
    await waitFor(async () => expect(await storage().getItem(teamFilterKey('u1', 'o1'))).toBe(JSON.stringify(waiting)));

    const again = await renderHook(() => useTeamFilter('u1', 'o1'));
    await waitFor(() => expect(again.result.current.stored).toEqual(waiting));
    const otherOrg = await renderHook(() => useTeamFilter('u1', 'o2'));
    await waitFor(() => expect(otherOrg.result.current.loaded).toBe(true));
    expect(otherOrg.result.current.stored).toBeNull();
    const otherPerson = await renderHook(() => useTeamFilter('u2', 'o1'));
    await waitFor(() => expect(otherPerson.result.current.loaded).toBe(true));
    expect(otherPerson.result.current.stored).toBeNull();
  });

  it('never returns the last organisation’s filter after a switch, and isn’t loaded until the new one is read', async () => {
    await storage().setItem(teamFilterKey('u1', 'o1'), JSON.stringify(waiting));
    // Every render's answer, so one render between the switch and the read is seen too.
    const seen: { org: string; stored: unknown; loaded: boolean }[] = [];
    const hook = await renderHook(
      ({ org }: { org: string }) => {
        const r = useTeamFilter('u1', org);
        seen.push({ org, stored: r.stored, loaded: r.loaded });
        return r;
      },
      { initialProps: { org: 'o1' } },
    );
    await waitFor(() => expect(hook.result.current.stored).toEqual(waiting));
    await hook.rerender({ org: 'o2' });
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    const afterSwitch = seen.filter((r) => r.org === 'o2');
    expect(afterSwitch[0]).toEqual({ org: 'o2', stored: null, loaded: false });
    expect(afterSwitch.every((r) => r.stored === null)).toBe(true);
  });

  it('lets a tap made before the read win over the late read', async () => {
    await storage().setItem(teamFilterKey('u1', 'o1'), JSON.stringify(waiting));
    const s = storage();
    const real = s.getItem.getMockImplementation?.();
    let release: () => void = () => {};
    const spy = jest.spyOn(s, 'getItem').mockImplementationOnce(
      (key: string) => new Promise((resolve) => (release = () => resolve(real ? real(key) : JSON.stringify(waiting)))),
    );
    const hook = await renderHook(() => useTeamFilter('u1', 'o1'));
    expect(hook.result.current.loaded).toBe(false);
    await act(async () => hook.result.current.choose(mine));
    await act(async () => release());
    expect(hook.result.current.stored).toEqual(mine);
    spy.mockRestore();
  });
});
