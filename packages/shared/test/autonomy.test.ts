import { describe, expect, it } from 'vitest';
import { nextLevel } from '../src/autonomy';
import { describeError } from '../src/errors';
import { listAgentAutonomy, setAgentAutonomy } from '../src/services/autonomy';

// How much an agent decides alone (approvals-and-autonomy.md PR 2).

const agent = '30000000-0000-0000-0000-000000000001';

function client(data: unknown, calls: Array<[string, unknown]>, error: unknown = null) {
  return { rpc: async (fn: string, args: unknown) => (calls.push([fn, args]), { data, error }) } as never;
}

describe('how much an agent decides alone', () => {
  it('goes up one step at a time, and no further than alone', () => {
    expect([null, 'asks', 'veto', 'alone'].map((l) => nextLevel(l as never))).toEqual(['veto', 'veto', 'alone', null]);
  });

  it('lists each kind with its level: none when nobody chose, or when this build does not know it', async () => {
    const calls: Array<[string, unknown]> = [];
    const rows = [
      { agent_id: agent, kind: 'tray:piezas', title: 'Piezas', level: 'veto', current: true },
      { agent_id: agent, kind: 'decision:abrir-serie', title: 'abrir-serie', level: null, current: true },
      { agent_id: agent, kind: 'tray:radar', title: 'Radar', level: 'someday', current: false },
    ];
    expect((await listAgentAutonomy(client(rows, calls), 'o1')).map((a) => [a.agentId, a.kind, a.title, a.level, a.current])).toEqual([
      [agent, 'tray:piezas', 'Piezas', 'veto', true],
      [agent, 'decision:abrir-serie', 'abrir-serie', null, true],
      [agent, 'tray:radar', 'Radar', null, false],
    ]);
    expect(calls).toEqual([['list_agent_autonomy', { target_org: 'o1' }]]);
  });

  it('chooses a level, and takes it back with null', async () => {
    const calls: Array<[string, unknown]> = [];
    await setAgentAutonomy(client(null, calls), agent, 'tray:piezas', 'asks');
    await setAgentAutonomy(client(null, calls), agent, 'tray:piezas', null);
    expect(calls).toEqual([
      ['set_agent_autonomy', { target_agent: agent, target_kind: 'tray:piezas', new_level: 'asks' }],
      ['set_agent_autonomy', { target_agent: agent, target_kind: 'tray:piezas', new_level: null }],
    ]);
  });

  it('throws the database\'s refusal, said in Spanish', async () => {
    const err = { message: 'this agent has nothing of that kind', code: '22023' };
    await expect(setAgentAutonomy(client(null, [], err), agent, 'tray:x', 'asks')).rejects.toBe(err);
    await expect(listAgentAutonomy(client(null, [], err), 'o1')).rejects.toBe(err);
    expect(describeError(err)).toMatchObject({ retry: false, text: expect.stringMatching(/ya no deja nada de ese tipo/) });
  });
});
