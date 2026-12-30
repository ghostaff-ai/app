import { describe, expect, it } from 'vitest';
import { type Db, rowAs, rowsAs } from '../src/db';

// What the typecheck must refuse, and what it must let through (src/db.ts). Each `@ts-expect-error` fails the
// typecheck if its line stops being an error, so the check can't quietly go blind.

interface Agent {
  id: string;
  ghost: 'base' | 'redes';
  appearance: { hat: string } | null;
  accounts: string[] | null;
  is_main: boolean;
}
const COLUMNS = 'id, ghost, appearance, accounts, is_main';

// Only typechecked: nothing here ever runs.
export const taken = (c: Db) => [
  async () => rowsAs<Agent>()((await c.from('agents').select(COLUMNS)).data),
  async () => rowAs<Agent>()((await c.from('agents').select(COLUMNS).maybeSingle()).data),
  async () => rowsAs<{ id: string; agent: { id: string; ghost: 'base' } | null }>()((await c.from('decisions').select('id, agent:agents(id, ghost)')).data),
  async () => rowsAs<{ id: string; messages: { id: string }[] }>()((await c.from('agents').select('id, messages(id)')).data),
  async () => rowsAs<{ id: string; later?: string }>()((await c.from('agents').select('id')).data),
  // Null in an argument: the generator says never, Postgres takes it.
  async () => c.rpc('set_agent_accounts', { target_agent: 'a', providers: null }),
];
export const refused = (c: Db) => [
  // @ts-expect-error a column that isn't there
  async () => rowsAs<Agent>()((await c.from('agents').select('id, ghosts, appearance, accounts, is_main')).data),
  // @ts-expect-error a column nobody read
  async () => rowsAs<Agent>()((await c.from('agents').select('id, ghost')).data),
  // @ts-expect-error a column that may be null
  async () => rowAs<{ description: string }>()((await c.from('agents').select('description').maybeSingle()).data),
  // @ts-expect-error a column of another type
  async () => rowAs<{ is_main: string }>()((await c.from('agents').select('is_main').maybeSingle()).data),
  // @ts-expect-error a list of something else
  async () => rowAs<{ accounts: number[] | null }>()((await c.from('agents').select('accounts').maybeSingle()).data),
  // @ts-expect-error a column that isn't there, in a table beside it
  async () => rowsAs<{ agent: { nombre: string } | null }>()((await c.from('decisions').select('agent:agents(nombre)')).data),
  // @ts-expect-error a column nobody read, in a table beside it
  async () => rowsAs<{ agent: { id: string; name: string } | null }>()((await c.from('decisions').select('agent:agents(id)')).data),
  // @ts-expect-error a filter on a column that isn't there
  async () => c.from('agents').select('id').eq('nombre', 'x'),
  // @ts-expect-error a function that isn't there
  async () => c.rpc('set_agent_account', {}),
];

describe('rows read, as a service’s own type', () => {
  it('are the same rows, and none when nothing was read', () => {
    const rows = [{ id: 'a' }];
    expect(rowsAs<{ id: string }>()(rows)).toBe(rows);
    expect(rowsAs<{ id: string }>()(null as { id: string }[] | null)).toEqual([]);
    expect(rowAs<{ id: string }>()(rows[0]!)).toBe(rows[0]);
    expect(rowAs<{ id: string }>()(null as { id: string } | null)).toBeNull();
  });
});
