// The main agent's settings in a turn nobody asked for (agent-settings.md, decision 8), against a real Postgres,
// skipped unless one is given; CI's database lane gives one (`pnpm test:db`). With the engine's own client, the
// tools show what every member may see and nothing only owners read, and a proposal about an agent some member
// may not see is refused. It makes its own organisation, people and agents, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unaskedSettingsTools } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the main agent proposing on its own, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const main = randomUUID();
  const redes = randomUUID();
  const cuentas = randomUUID();
  const hiddenRoutine = randomUUID();
  const users: string[] = [];

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const who of ['ana', 'bea']) {
      const { data, error } = await admin.auth.admin.createUser({ email: `${who}-${orgId}@example.test`, password: `pw-${randomUUID()}`, email_confirm: true });
      if (error) throw error;
      users.push(data.user.id);
    }
    const [ana, bea] = users as [string, string];
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `us-${orgId.slice(0, 8)}`, name: 'Panadería' }),
      await admin.from('memberships').insert([
        { org_id: orgId, user_id: ana, role: 'owner', display_name: 'Ana' },
        { org_id: orgId, user_id: bea, role: 'member', display_name: 'Bea' },
      ]),
      await admin.from('agents').insert([
        { id: main, org_id: orgId, name: 'Dirección', ghost: 'secretaria', department: 'direccion', is_main: true, member_default: 'talk' },
        { id: redes, org_id: orgId, name: 'Redes', ghost: 'redes', department: 'marketing', is_main: false, member_default: 'read' },
        { id: cuentas, org_id: orgId, name: 'Cuentas', ghost: 'finanzas', department: 'finanzas', is_main: false, member_default: 'none' },
      ]),
      await admin.from('agent_routines').insert({ id: hiddenRoutine, org_id: orgId, agent_id: cuentas, created_by: ana, title: 'Cierre', instruction: 'Cierra el mes', kind: 'days', hour: 9 }),
      await admin.from('invitations').insert({ org_id: orgId, email: `carla-${orgId}@example.test`, role: 'member', invited_by: ana, invited_by_name: 'Ana' }),
    ]) {
      if (r.error) throw r.error;
    }
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it('reads only what every member sees: no agent hidden from one of them, no invitations, no access lists', async () => {
    const tools = unaskedSettingsTools(admin, orgId, main, true);
    const read = await tools.run('settings_read', {});
    expect(read.isError).toBe(false);
    const said = JSON.parse(read.content as string) as { agents: Array<{ name: string; access?: unknown }>; open_invitations: unknown; members: unknown[] };
    expect(said.agents.map((a) => a.name).sort()).toEqual(['Dirección', 'Redes']);
    expect(said.agents.every((a) => a.access === undefined)).toBe(true);
    expect(said.open_invitations).toBe('only owners see them');
    expect(said.members).toHaveLength(2);
  });

  it('leaves out the routines of an agent some member may not see', async () => {
    const tools = unaskedSettingsTools(admin, orgId, main, true);
    // Besides Dirección's reviews of the team, which every member sees.
    const titles = (rs: Array<{ title: string }>) => rs.map((r) => r.title).filter((t) => !t.startsWith('Repaso'));
    const read = JSON.parse((await tools.run('settings_read', {})).content as string) as { routines: Array<{ title: string }> };
    expect(titles(read.routines)).toEqual([]);
    expect(titles(JSON.parse((await tools.run('settings_read_routines', {})).content as string))).toEqual([]);
    await expect(tools.describe!('settings_pause_routine', { routine_id: hiddenRoutine, paused: true })).rejects.toThrow(/ninguna tarea programada/);
  });

  it('refuses a proposal about an agent some member may not see, and describes one about an agent all of them see', async () => {
    const tools = unaskedSettingsTools(admin, orgId, main, true);
    await expect(tools.describe!('settings_agent_reports_to', { agent_id: cuentas, user_id: users[0] })).rejects.toThrow(/ningún agente con ese id/);
    await expect(tools.describe!('settings_agent_reports_to', { agent_id: redes, user_id: users[1] })).resolves.toMatchObject({ label: 'Redes responde ante Bea' });
  });

  it('reads no instructions of an agent some member may not see', async () => {
    const tools = unaskedSettingsTools(admin, orgId, main, true);
    expect(await tools.run('settings_read_agent', { agent_id: cuentas })).toMatchObject({ isError: true, content: expect.stringContaining('ningún agente con ese id') });
    await expect(tools.describe!('settings_update_agent', { agent_id: cuentas, name: 'Otra' })).rejects.toThrow(/ningún agente con ese id/);
    expect(JSON.parse((await tools.run('settings_read_agent', { agent_id: redes })).content as string)).toMatchObject({ name: 'Redes', instructions: null, instructions_version: 'none' });
  });

  it('proposes an agent as the boss of another, never both a person and an agent, nor itself (agents-under-agents.md)', async () => {
    const tools = unaskedSettingsTools(admin, orgId, main, true);
    await expect(tools.describe!('settings_agent_reports_to', { agent_id: redes, boss_agent_id: main })).resolves.toMatchObject({ label: 'Redes responde ante Dirección' });
    await expect(tools.describe!('settings_agent_reports_to', { agent_id: redes, boss_agent_id: main, user_id: users[1] })).rejects.toThrow(/solo uno/);
    await expect(tools.describe!('settings_agent_reports_to', { agent_id: redes })).rejects.toThrow(/solo uno/);
    await expect(tools.describe!('settings_agent_reports_to', { agent_id: redes, boss_agent_id: redes })).rejects.toThrow(/sí mismo/);
  });

  it('sees every agent once nobody but the owners is in it', async () => {
    await admin.from('memberships').delete().eq('org_id', orgId).eq('user_id', users[1]!);
    const read = await unaskedSettingsTools(admin, orgId, main, true).run('settings_read', {});
    const said = JSON.parse(read.content as string) as { agents: Array<{ name: string }>; routines: Array<{ title: string }> };
    expect(said.agents.map((a) => a.name).sort()).toEqual(['Cuentas', 'Dirección', 'Redes']);
    expect(said.routines.map((r) => r.title).filter((t) => !t.startsWith('Repaso'))).toEqual(['Cierre']);
  });
});
