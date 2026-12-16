import { describe, expect, it } from 'vitest';
import { describeError } from '../src/errors';
import { createAnswerKey, listAnswerKeys, revokeAnswerKey, scopeFromText, scopeText } from '../src/services/answerKeys';

// Read keys for a system outside Ghostaff (approvals-and-autonomy.md PR 1).

const agent = '30000000-0000-0000-0000-000000000001';

function client(data: unknown, calls: Array<[string, unknown]>, error: unknown = null) {
  return { rpc: async (fn: string, args: unknown) => (calls.push([fn, args]), { data, error }) } as never;
}

describe('read keys', () => {
  it('writes and reads a scope in the database\'s words, and leaves out one it does not know', () => {
    expect(scopeText({ kind: 'tray', agentId: agent, tray: 'piezas' })).toBe(`tray:${agent}/piezas`);
    expect(scopeText({ kind: 'decisions' })).toBe('decisions');
    expect(scopeFromText(`tray:${agent}/piezas`)).toEqual({ kind: 'tray', agentId: agent, tray: 'piezas' });
    expect(scopeFromText('decisions')).toEqual({ kind: 'decisions' });
    expect(scopeText({ kind: 'aviso', agentId: agent, aviso: 'fallo-grave' })).toBe(`aviso:${agent}/fallo-grave`);
    expect(scopeFromText(`aviso:${agent}/fallo-grave`)).toEqual({ kind: 'aviso', agentId: agent, aviso: 'fallo-grave' });
    expect(scopeText({ kind: 'wake', agentId: agent })).toBe(`wake:${agent}`);
    expect(scopeFromText(`wake:${agent}`)).toEqual({ kind: 'wake', agentId: agent });
    expect(scopeFromText('everything')).toBeNull();
  });

  it('makes a key with its scope and returns the plain key', async () => {
    const calls: Array<[string, unknown]> = [];
    const key = await createAnswerKey(client('gak_x', calls), 'o1', 'Publicador', [{ kind: 'tray', agentId: agent, tray: 'piezas' }]);
    expect(key).toBe('gak_x');
    expect(calls).toEqual([['create_answer_key', { target_org: 'o1', key_name: 'Publicador', key_scope: [`tray:${agent}/piezas`] }]]);
  });

  it('lists the keys in the app\'s shape, and revokes one', async () => {
    const calls: Array<[string, unknown]> = [];
    const rows = [{ id: 'k1', name: 'Publicador', scope: ['decisions', 'future:x'], created_by_name: 'Ana', created_at: 't', last_used_at: null, revoked_at: null }];
    expect(await listAnswerKeys(client(rows, calls), 'o1')).toEqual([
      { id: 'k1', name: 'Publicador', scope: [{ kind: 'decisions' }], createdByName: 'Ana', createdAt: 't', lastUsedAt: null, revokedAt: null },
    ]);
    await revokeAnswerKey(client(null, calls), 'k1');
    expect(calls[1]).toEqual(['revoke_answer_key', { key_id: 'k1' }]);
  });

  it('throws the database\'s refusal, said in Spanish', async () => {
    const err = { message: 'at most 20 live keys', code: '22023' };
    await expect(createAnswerKey(client(null, [], err), 'o1', 'X', [{ kind: 'decisions' }])).rejects.toBe(err);
    expect(describeError(err).text).toMatch(/20 claves activas/);
  });
});
