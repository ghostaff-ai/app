// An agent's own timetable against a real Postgres, skipped unless one is given; CI's database lane gives
// one (`pnpm test:db`). An owner changes it through the service the screen and settings_agent_schedule
// call; the tick's store then reads the line set_agent_schedule built, and the tick fires on it.
// It makes its own organisation, agent and people, and removes them after.

import { randomUUID } from 'node:crypto';
import { setAgentSchedule } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseRunnerStore } from '../src/jobsStore';
import { firedBetween } from '../src/runner';
import { asPersonFactory } from '../src/settings';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('an agent’s own timetable, on Postgres', () => {
  let admin: SupabaseClient;
  const people: Record<'owner' | 'member', { id: string; client: SupabaseClient | null }> = { owner: { id: '', client: null }, member: { id: '', client: null } };
  const orgId = randomUUID();
  const agentId = randomUUID();

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    for (const r of [
      await admin.from('organizations').insert({ id: orgId, slug: `as-${orgId.slice(0, 8)}`, name: 'Horarios' }),
      await admin.from('agents').insert({
        id: agentId, org_id: orgId, name: 'Desarrollo', ghost: 'base', department: 'producto', slug: 'desarrollo',
        runner: 'ghostaff', task: 'Programa.', model: 'claude-sonnet-4-5', tools: ['Read'], max_turns: 20, schedule: '0 2-5 * * *',
      }),
    ]) {
      if (r.error) throw r.error;
    }
    for (const role of ['owner', 'member'] as const) {
      const email = `${role}-${orgId}@example.test`;
      const password = `pw-${randomUUID()}`;
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      people[role].id = data.user.id;
      const m = await admin.from('memberships').insert({ org_id: orgId, user_id: data.user.id, role, display_name: role });
      if (m.error) throw m.error;
      const session = await createClient(url!, key!, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password });
      if (session.error) throw session.error;
      people[role].client = asPersonFactory(url!, key!)(session.data.session.access_token);
    }
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().eq('id', orgId);
    for (const p of Object.values(people)) if (p.id) await admin.auth.admin.deleteUser(p.id);
  });

  const scheduled = async () => (await supabaseRunnerStore(admin).scheduledAgents()).find((a) => a.id === agentId) ?? null;

  it('stores the line built from an owner’s fields, which the tick reads and fires on, from now', async () => {
    const before = Date.now();
    const line = await setAgentSchedule(people.owner.client!, agentId, {
      kind: 'hours', weekdays: [1, 2, 3, 4, 5], monthDay: null, hour: 8, minute: 0, everyHours: 2, untilHour: 20,
    });
    expect(line).toBe('0 8-20/2 * * 1,2,3,4,5');
    const a = await scheduled();
    expect(a?.schedule).toBe(line);
    expect(new Date(a!.lastScheduledAt!).getTime()).toBeGreaterThanOrEqual(before - 5_000);
    // Friday 15 January 2027, 10:00 in Madrid.
    expect(firedBetween(a!.schedule!, new Date('2027-01-15T08:30:00Z'), new Date('2027-01-15T09:00:00Z'))).toBe(true);
  });

  it('refuses a member, and leaves the line as it was', async () => {
    await expect(
      setAgentSchedule(people.member.client!, agentId, { kind: 'days', weekdays: [1], monthDay: null, hour: 9, minute: 0, everyHours: null, untilHour: null }),
    ).rejects.toMatchObject({ code: '42501' });
    expect((await scheduled())?.schedule).toBe('0 8-20/2 * * 1,2,3,4,5');
  });

  it('takes it away: the tick no longer starts it on its own', async () => {
    expect(await setAgentSchedule(people.owner.client!, agentId, null)).toBeNull();
    expect(await scheduled()).toBeNull();
  });
});
