import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { AGENT_OR_SKILL, instructionsVersion } from '@ghostaff/shared';
import { DATABASE_FUNCTIONS, SETTING_TOOLS, SettingError, type SettingsContext } from '@ghostaff/shared/services';
import { answers } from './answers';

const MIGRATIONS = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));

// public.ghost_parts as listGhostParts reads it (select … order by position): the one list of parts.
const GHOST_PART_ROWS = [
  ['bun', 'head', 'Moño'],
  ['beret', 'head', 'Boina'],
  ['headphones', 'head', 'Cascos'],
  ['collar-tie', 'body', 'Cuello y corbata'],
  ['scarf', 'body', 'Bufanda'],
  ['badge', 'body', 'Acreditación'],
  ['jacket', 'body', 'Chaqueta'],
  ['pocket', 'body', 'Bolsillo'],
].map(([part, slot, name]) => ({ part, slot, name, model: `${part}-0123456789ab.glb`, model_bytes: 1000 }));
const ghostPartsQuery = () => {
  const q = { select: () => q, order: async () => ({ data: GHOST_PART_ROWS, error: null }) };
  return q;
};

function databaseFunctions(): Set<string> {
  const names = new Set<string>();
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith('.sql')).sort()) {
    // In order: a function a later statement drops no longer exists (hire_secretaria, replaced by
    // hire_main_agent), and one dropped then created again (invite_member) still does.
    const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
    for (const m of sql.matchAll(/(create\s+(?:or\s+replace\s+)?|drop\s+(?:if\s+exists\s+)?)function\s+(?:public|private)\.([a-z_0-9]+)/gi)) {
      if (m[1]!.toLowerCase().startsWith('drop')) names.delete(m[2]!);
      else names.add(m[2]!);
    }
  }
  return names;
}

describe('what the main agent may change (agent-settings.md)', () => {
  it('has every database function classified, so no setting ships without that choice', () => {
    const missing = [...databaseFunctions()].filter((n) => !(n in DATABASE_FUNCTIONS));
    expect(missing, 'add each to DATABASE_FUNCTIONS in packages/shared/src/services/settings.ts').toEqual([]);
  });

  it('keeps what the policies ask, in the schema private, out of the API', () => {
    const config = readFileSync(join(MIGRATIONS, '../config.toml'), 'utf8');
    const served = config.match(/^schemas = (\[.*\])$/m);
    expect(JSON.parse(served![1]!)).toEqual(['public', 'graphql_public', 'health']);
  });

  it('names only functions that exist', () => {
    const all = databaseFunctions();
    expect(Object.keys(DATABASE_FUNCTIONS).filter((n) => !all.has(n))).toEqual([]);
  });

  it('gives every setting the agent may change a tool that waits for an owner', () => {
    for (const r of Object.values(DATABASE_FUNCTIONS)) {
      if (r.reach !== 'agent') continue;
      const tool = SETTING_TOOLS.find((t) => t.name === r.tool);
      expect(tool, r.tool).toBeDefined();
      expect(tool?.writes, r.tool).toBe(true);
      expect(tool?.describe, r.tool).toBeDefined();
    }
  });

  it('only reads without an approval', () => {
    expect(SETTING_TOOLS.filter((t) => !t.writes).map((t) => t.name)).toEqual(['settings_read', 'settings_read_agent', 'settings_read_google', 'settings_read_routines', 'settings_read_external_parties', 'settings_read_notifications', 'settings_read_avisos']);
  });

  it('never lets an agent change its own accounts', async () => {
    const self = '20000000-0000-0000-0000-000000000001';
    const rows = [{ id: self, org_id: 'o', name: 'Secretaría', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, created_at: '' }];
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: rows, error: null })) };
    const client = { from: () => query } as unknown as SupabaseClient;
    const ctx: SettingsContext = { client, orgId: 'o', agentId: self };
    const tool = SETTING_TOOLS.find((t) => t.name === 'settings_agent_accounts')!;
    await expect(tool.describe!(ctx, { agent_id: self, providers: null })).rejects.toBeInstanceOf(SettingError);
  });

  it('proposes removing another agent, which an owner approves, and never the main agent (direccion-main-agent.md)', async () => {
    const main = '20000000-0000-0000-0000-000000000001';
    const seo = '20000000-0000-0000-0000-000000000002';
    const rows = [
      { id: main, org_id: 'o', name: 'Dirección', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, created_at: '' },
      { id: seo, org_id: 'o', name: 'SEO', ghost: 'base', is_main: false, department: 'marketing', member_default: 'read', runner: 'ghostaff', accounts: null, created_at: '' },
    ];
    const removed: unknown[] = [];
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: rows, error: null })) };
    const client = {
      from: () => query,
      rpc: async (fn: string, args: unknown) => {
        removed.push([fn, args]);
        return { error: null };
      },
    } as unknown as SupabaseClient;
    const tool = SETTING_TOOLS.find((t) => t.name === 'settings_remove_agent')!;
    expect(tool.writes).toBe(true);
    expect(DATABASE_FUNCTIONS.delete_agent).toEqual({ reach: 'agent', tool: 'settings_remove_agent' });
    const ctx: SettingsContext = { client, orgId: 'o', agentId: main };
    expect(await tool.describe!(ctx, { agent_id: seo })).toEqual({ label: 'Quitar a SEO del equipo', preview: expect.stringContaining('No se puede deshacer') });
    await expect(tool.describe!(ctx, { agent_id: main })).rejects.toBeInstanceOf(SettingError);
    // Even proposed by another agent, the main agent stays.
    await expect(tool.describe!({ ...ctx, agentId: seo }, { agent_id: main })).rejects.toBeInstanceOf(SettingError);
    expect(await tool.run(ctx, { agent_id: seo })).toBe('SEO ya no está en el equipo.');
    expect(removed).toEqual([['delete_agent', { agent_id: seo }]]);
  });

  it('has no visibility to set: the level on the agent is the only rule (group-chat-per-agent.md)', () => {
    expect(SETTING_TOOLS.some((t) => t.name === 'settings_agent_chat_default')).toBe(false);
    expect(DATABASE_FUNCTIONS.set_agent_chat_default).toBeUndefined();
  });
});

describe('what settings_read tells the main agent about each agent', () => {
  const secretaria = '20000000-0000-0000-0000-000000000001';
  const correo = '20000000-0000-0000-0000-000000000002';
  const rows = [
    {
      id: secretaria, org_id: 'o', name: 'Secretaría', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk',
      runner: 'chat', description: null, schedule: null, accounts: null, repos: [], secrets: {}, created_at: '',
    },
    {
      id: correo, org_id: 'o', name: 'Correo', ghost: 'secretaria', is_main: false, department: 'direccion', member_default: 'read',
      runner: 'ghostaff', description: 'Lee cada día los buzones de Órdago', schedule: '0 9 * * *', accounts: null,
      repos: [{ repo: 'ordago-app/ordago-apps', write: true }], secrets: { CORREO_INFO_PASSWORD: 'correo-info', CORREO_GMAIL_PASSWORD: 'correo-gmail' },
      created_at: '',
    },
  ];
  function client() {
    const query = (data: unknown[]) => {
      const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data, error: null })), maybeSingle: async () => ({ data: data[0] ?? null, error: null }) };
      return q;
    };
    return {
      from: (t: string) =>
        t === 'ghost_parts'
          ? ghostPartsQuery()
          : query(
              t === 'agents'
                ? rows
                : t === 'organizations'
                  ? [{ name: 'Órdago', kind: 'company', logo_path: null }]
                  : t === 'org_secrets'
                    ? [
                        { id: 'k1', org_id: 'o', name: 'correo-info', label: 'Contraseña de info@', stored_by_name: 'Ana', stored_at: 'x', status: 'ok', pending_by_name: null, pending_at: null },
                        { id: 'k2', org_id: 'o', name: 'meta-token', label: 'Meta', stored_by_name: null, stored_at: null, status: 'ok', pending_by_name: 'Bea', pending_at: 'x' },
                      ]
                    : [],
            ),
      rpc: (fn: string) =>
        fn === 'list_agent_autonomy'
          ? Promise.resolve({ data: [{ agent_id: correo, kind: 'tray:avisos', title: 'Avisos', level: null, current: true }, { agent_id: correo, kind: 'tray:vieja', title: 'vieja', level: 'asks', current: false }], error: null })
          : fn === 'agent_rules_in_force'
            ? Promise.resolve({ data: [{ decision_id: 'd1', agent_id: correo, rule: 'tests', signed_text: 'Añade pruebas.', signed_by_name: 'Ana', signed_at: '2026-12-29T10:00:00Z' }], error: null })
          : { then: answers(() => ({ data: [], error: null })) },
    } as unknown as SupabaseClient;
  }
  const read = async () => {
    const tool = SETTING_TOOLS.find((t) => t.name === 'settings_read')!;
    return JSON.parse(await tool.run({ client: client(), orgId: 'o', agentId: secretaria }, {}));
  };

  it('gives how each looks, and the parts it can be dressed in (ghost-creator.md)', async () => {
    const r = await read();
    expect(r.agents.map((a: { appearance: unknown }) => a.appearance)).toEqual([null, null]);
    expect(r.ghost_parts).toEqual({
      head: [{ part: 'bun', name: 'Moño' }, { part: 'beret', name: 'Boina' }, { part: 'headphones', name: 'Cascos' }],
      body: [
        { part: 'collar-tie', name: 'Cuello y corbata' },
        { part: 'scarf', name: 'Bufanda' },
        { part: 'badge', name: 'Acreditación' },
        { part: 'jacket', name: 'Chaqueta' },
        { part: 'pocket', name: 'Bolsillo' },
      ],
    });
  });

  it('gives the rules an owner signed for each, with the id that ends one', async () => {
    const { agents } = await read();
    expect(agents.map((a: { signed_rules: unknown }) => a.signed_rules)).toEqual([[], [{ rule_id: 'd1', text: 'Añade pruebas.', signed_by: 'Ana', on: '2026-12-29' }]]);
  });

  it('gives its job, so two agents drawn alike are not taken for the same work', async () => {
    const { agents } = await read();
    expect(agents[1]).toMatchObject({ name: 'Correo', job: 'Lee cada día los buzones de Órdago' });
    expect(agents[0].job).toBeNull();
  });

  it('says how the AI accounts are picked, the owner\'s order when nothing was chosen', async () => {
    expect((await read()).ai_accounts_pick).toBe('order');
  });

  it('says how much each decides alone, and what nobody chose', async () => {
    const { agents } = await read();
    expect(agents[1].decides_alone).toEqual([
      { kind: 'tray:avisos', name: 'Avisos', level: 'unset' },
      { kind: 'tray:vieja', name: 'vieja', level: 'asks', gone: true },
    ]);
    expect(agents[0].decides_alone).toEqual([]);
  });

  it('gives its own timetable, which is not a routine', async () => {
    const { agents } = await read();
    expect(agents[1]).toMatchObject({ runs: 'own_runner', schedule: { cron: '0 9 * * *', timezone: 'Europe/Madrid' } });
    expect(agents[0]).toMatchObject({ runs: 'chat_only', schedule: null });
  });

  it('names the keys and repos it is given, never a value', async () => {
    const { agents } = await read();
    expect(agents[1]).toMatchObject({ keys: ['correo-info', 'correo-gmail'], repos: [{ repo: 'ordago-app/ordago-apps', write: true }] });
    expect(agents[0]).toMatchObject({ keys: [], repos: [] });
  });

  it('lists the keys the organisation stored, by name and label, never a value, so it can give one', async () => {
    expect((await read()).stored_keys).toEqual([
      { name: 'correo-info', label: 'Contraseña de info@', waiting_for_an_owner: false },
      { name: 'meta-token', label: 'Meta', waiting_for_an_owner: true },
    ]);
  });

  it('says a ghost is only how an agent is drawn, and that keys are access too', () => {
    const tool = SETTING_TOOLS.find((t) => t.name === 'settings_read')!;
    expect(tool.description).toMatch(/ghost is only how/i);
    expect(tool.description).toMatch(/keys/i);
    expect(tool.description).toMatch(/schedule/i);
  });
});

describe('«every account» and the banks (personal-finance.md)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const finanzas = '20000000-0000-0000-0000-000000000002';
  const agent = (id: string, name: string, accounts: string[] | null, isMain = false) => ({
    id, org_id: 'o', name, ghost: 'secretaria', is_main: isMain, department: 'finanzas', member_default: 'read', runner: 'chat', description: null, schedule: null, accounts, repos: [], secrets: {}, created_at: '',
  });
  const connection = (provider: string, hint: string) => ({
    id: `c-${provider}`, org_id: 'o', kind: 'account', provider, method: 'oauth', hint, settings: {}, status: 'ok', status_reason: null, checked_at: null, connected_by_name: 'Ana', updated_at: '', position: 0, label: null, limits: null, last_used_at: null, agent_id: null,
  });
  function client(finanzasAccounts: string[] | null) {
    const tables: Record<string, unknown[]> = {
      agents: [agent(main, 'Dirección', null, true), agent(finanzas, 'Finanzas', finanzasAccounts)],
      organizations: [{ name: 'Jaime', kind: 'personal', logo_path: null }],
      connections: [connection('correo', 'ana@example.test'), connection('banco', 'CaixaBank'), connection('traderepublic', 'Trade Republic')],
    };
    const query = (data: unknown[]) => {
      const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data, error: null })), maybeSingle: async () => ({ data: data[0] ?? null, error: null }) };
      return q;
    };
    return { from: (t: string) => query(tables[t] ?? []), rpc: () => ({ then: answers(() => ({ data: [], error: null })) }) } as unknown as SupabaseClient;
  }
  const tool = (name: string) => SETTING_TOOLS.find((t) => t.name === name)!;

  it('never says «todas las cuentas conectadas» for null, and says what going to null takes away', async () => {
    const ctx: SettingsContext = { client: client(['banco', 'correo']), orgId: 'o', agentId: main };
    const { preview } = await tool('settings_agent_accounts').describe!(ctx, { agent_id: finanzas, providers: null });
    expect(preview).not.toContain('todas las cuentas conectadas');
    expect(preview).toBe('Ahora: Banco, Correo\nDespués: todas las cuentas salvo bancos y brokers, que se dan una a una\nDeja de usar: Banco');
    const toAll = await tool('settings_agent_accounts').describe!({ ...ctx, client: client(null) }, { agent_id: finanzas, providers: ['banco'] });
    expect(toAll.preview).toBe('Ahora: todas las cuentas salvo bancos y brokers, que se dan una a una\nDespués: Banco');
  });

  it('the tool says null leaves out banks and brokers, which are given only by listing them', () => {
    expect(tool('settings_agent_accounts').description).toMatch(/null .*except banks and brokers/i);
    expect(tool('settings_agent_accounts').description).toContain('given_one_by_one');
  });

  it('settings_read gives what each agent reaches, and marks the accounts given one by one', async () => {
    const read = async (accounts: string[] | null) => JSON.parse(await tool('settings_read').run({ client: client(accounts), orgId: 'o', agentId: main }, {}));
    const everything = await read(null);
    expect(everything.agents[1]).toMatchObject({ name: 'Finanzas', accounts: 'all except those given one by one', reaches: ['correo'] });
    expect(everything.connected_accounts).toEqual([
      { provider: 'correo', name: 'Correo', account: 'ana@example.test', status: 'ok' },
      { provider: 'banco', name: 'Banco', account: 'CaixaBank', status: 'ok', given_one_by_one: true },
      { provider: 'traderepublic', name: 'Trade Republic', account: 'Trade Republic', status: 'ok', given_one_by_one: true },
    ]);
    expect((await read(['banco', 'notion'])).agents[1]).toMatchObject({ accounts: ['banco', 'notion'], reaches: ['banco'] });
  });
});

describe('routines as settings (agent-routines.md)', () => {
  const secretaria = '20000000-0000-0000-0000-000000000001';
  const finanzas = '20000000-0000-0000-0000-000000000002';
  const routine = '30000000-0000-0000-0000-000000000001';
  const agentRow = (id: string, name: string, ghost: string) => ({
    id, org_id: 'o', name, ghost, department: 'finanzas', member_default: 'read', chat_default: 'private', runner: 'chat', accounts: null, created_at: '',
  });
  const routineRow = {
    id: routine, org_id: 'o', agent_id: finanzas, created_by: 'u', title: 'Ventas', instruction: 'Resumen de ventas',
    kind: 'days', weekdays: [5], month_day: null, hour: 9, minute: 0, timezone: 'Europe/Madrid', paused: false, paused_reason: null,
    last_fired_at: '', created_at: '',
  };
  function client(calls: Array<[string, unknown]> = []) {
    const tables: Record<string, unknown[]> = {
      agents: [agentRow(secretaria, 'Secretaría', 'secretaria'), agentRow(finanzas, 'Finanzas', 'finanzas')],
      agent_routines: [routineRow],
    };
    const query = (rows: unknown[]) => {
      const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data: rows, error: null })) };
      return q;
    };
    return {
      from: (t: string) => query(tables[t] ?? []),
      rpc: (fn: string, args: unknown) => {
        calls.push([fn, args]);
        return { single: async () => ({ data: { ...routineRow, ...(args as object) }, error: null }) };
      },
    } as unknown as SupabaseClient;
  }
  const tool = (name: string) => SETTING_TOOLS.find((t) => t.name === name)!;

  it('turns «los viernes a las 9» into a card its asker approves, for the team (group-chat-per-agent.md, decision 6)', async () => {
    const ctx: SettingsContext = { client: client(), orgId: 'o', agentId: secretaria, userId: 'u' };
    const input = { agent_id: finanzas, title: 'Ventas', instruction: 'Mándame el resumen de ventas', days: [5], hour: 9 };
    expect(await tool('settings_create_routine').describe!(ctx, input)).toEqual({
      label: 'Tarea programada de Finanzas: «Ventas»',
      preview: 'Cuándo: Cada viernes, 9:00\nQué: Mándame el resumen de ventas\nLo lee: todo el equipo que ve al agente',
      decider: 'requester',
    });
  });

  it('leaves a change to someone else\'s routine to an owner', async () => {
    const ctx: SettingsContext = { client: client(), orgId: 'o', agentId: secretaria, userId: 'otra' };
    expect((await tool('settings_pause_routine').describe!(ctx, { routine_id: routine, paused: true })).decider).toBe('owner');
  });

  it('refuses a timetable that is not one, in words', async () => {
    const ctx: SettingsContext = { client: client(), orgId: 'o', agentId: secretaria };
    const input = { agent_id: finanzas, title: 'Ventas', instruction: 'x', days: [], hour: 9 };
    await expect(tool('settings_create_routine').describe!(ctx, input)).rejects.toThrow('Elige al menos un día.');
    await expect(tool('settings_create_routine').describe!(ctx, { ...input, days: [1], hour: 25 })).rejects.toBeInstanceOf(SettingError);
  });

  it('lets an agent that is not the main one propose only its own', async () => {
    const ctx: SettingsContext = { client: client(), orgId: 'o', agentId: secretaria, onlySelf: true };
    const input = { agent_id: finanzas, title: 'Ventas', instruction: 'x', hour: 9 };
    await expect(tool('settings_create_routine').describe!(ctx, input)).rejects.toThrow(/Solo puedes proponer tareas programadas tuyas/);
    await expect(tool('settings_pause_routine').describe!(ctx, { routine_id: routine, paused: true })).rejects.toBeInstanceOf(SettingError);
    const own: SettingsContext = { ...ctx, agentId: finanzas };
    expect(JSON.parse(await tool('settings_read_routines').run(own, {}))).toMatchObject([{ id: routine, when: 'Cada viernes, 9:00' }]);
  });

  it('pauses through the function the screen calls, never deletes', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx: SettingsContext = { client: client(calls), orgId: 'o', agentId: secretaria, userId: 'u' };
    expect(await tool('settings_pause_routine').describe!(ctx, { routine_id: routine, paused: true })).toEqual({
      label: 'Pausar la tarea programada «Ventas»',
      preview: 'Ahora: Cada viernes, 9:00\nDespués: en pausa',
      decider: 'requester',
    });
    await tool('settings_pause_routine').run(ctx, { routine_id: routine, paused: true });
    expect(calls).toEqual([['set_routine_paused', { target_routine: routine, paused: true }]]);
    expect(DATABASE_FUNCTIONS.delete_routine?.reach).toBe('never');
  });
});

describe('Dirección\'s questions as a setting (direccion-goes-after-you.md, check-ins)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const agentRow = { id: main, org_id: 'o', name: 'Dirección', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, created_at: '' };
  const sleepRow = {
    id: '30000000-0000-0000-0000-000000000009', org_id: 'o', agent_id: main, created_by: 'u', title: '¿Cómo has dormido?', instruction: 'Pregúntame cómo he dormido.',
    kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7], month_day: null, hour: 9, minute: 0, timezone: 'Europe/Madrid', paused: false, paused_reason: null,
    check_in: 'sueno', last_fired_at: '', created_at: '',
  };
  function client(kind: 'personal' | 'company', calls: Array<[string, unknown]> = []) {
    const tables: Record<string, unknown[]> = { agents: [agentRow], agent_routines: [sleepRow] };
    const query = (t: string) => {
      const rows = tables[t] ?? [];
      const q = {
        select: () => q,
        eq: () => q,
        order: () => q,
        then: answers(() => ({ data: rows, error: null })),
        maybeSingle: async () => ({ data: t === 'organizations' ? { name: 'Personal', kind, logo_path: null } : null, error: null }),
      };
      return q;
    };
    return {
      from: (t: string) => query(t),
      rpc: (fn: string, args: Record<string, unknown>) => {
        calls.push([fn, args]);
        return { single: async () => ({ data: { ...sleepRow, ...args, check_in: args.check_in, title: args.title }, error: null }) };
      },
    } as unknown as SupabaseClient;
  }
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_create_check_in')!;

  it('proposes one from the catalogue at its own time, as a card the person approves', async () => {
    const ctx: SettingsContext = { client: client('personal'), orgId: 'o', agentId: main, userId: 'u' };
    expect(await tool.describe!(ctx, { check_in: 'dia' })).toEqual({
      label: 'Pregunta de Dirección: «¿Qué has hecho hoy?»',
      preview: expect.stringContaining('Cuándo: De lunes a viernes, 21:00'),
      decider: 'requester',
    });
  });

  it('takes the hour they asked for, and turns it on through create_routine with its key', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const ctx: SettingsContext = { client: client('personal', calls as Array<[string, unknown]>), orgId: 'o', agentId: main, userId: 'u' };
    expect((await tool.describe!(ctx, { check_in: 'gastos', hour: 22 })).preview).toContain('Cada día, 22:00');
    await tool.run(ctx, { check_in: 'gastos', hour: 22 });
    expect(calls[0]).toEqual(['create_routine', expect.objectContaining({ target_agent: main, check_in: 'gastos', title: '¿Algún gasto?', hour: 22, minute: 0 })]);
  });

  it('refuses one already on, one not in the catalogue, a company space and another agent', async () => {
    const ctx: SettingsContext = { client: client('personal'), orgId: 'o', agentId: main, userId: 'u' };
    await expect(tool.describe!(ctx, { check_in: 'sueno' })).rejects.toThrow(/ya está puesta/);
    await expect(tool.describe!(ctx, { check_in: 'horoscopo' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!({ ...ctx, client: client('company') }, { check_in: 'dia' })).rejects.toThrow(/espacio personal/);
    await expect(tool.describe!({ ...ctx, onlySelf: true }, { check_in: 'dia' })).rejects.toBeInstanceOf(SettingError);
  });

  it('keeps the catalogue\'s minutes when only the days change', async () => {
    const ctx: SettingsContext = { client: client('personal'), orgId: 'o', agentId: main, userId: 'u' };
    expect((await tool.describe!(ctx, { check_in: 'gastos', days: [1, 2, 3, 4, 5] })).preview).toContain('De lunes a viernes, 21:30');
  });

  it('changes only a question\'s days and hour, never its words', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const ctx: SettingsContext = { client: client('personal', calls as Array<[string, unknown]>), orgId: 'o', agentId: main, userId: 'u' };
    const update = SETTING_TOOLS.find((t) => t.name === 'settings_update_routine')!;
    const input = { routine_id: sleepRow.id, title: 'Otra cosa', instruction: 'Hazme un poema', month_day: 3, hour: 8 };
    expect((await update.describe!(ctx, input)).preview).toContain('Después: Cada día, 8:00, «¿Cómo has dormido?»');
    await update.run(ctx, input);
    expect(calls[0]).toEqual(['update_routine', expect.objectContaining({ title: '¿Cómo has dormido?', instruction: 'Pregúntame cómo he dormido.', kind: 'days', hour: 8 })]);
  });

  it('leaves questions out of the ten routines a person may have, as the database does', async () => {
    const sixQuestionsAndNine = [
      ...Array.from({ length: 6 }, (_, i) => ({ ...sleepRow, id: `q${i}`, check_in: ['dia', 'semana', 'preocupa', 'gastos', 'sueno', 'entreno'][i] })),
      ...Array.from({ length: 9 }, (_, i) => ({ ...sleepRow, id: `r${i}`, check_in: null })),
    ];
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: sixQuestionsAndNine, error: null })) };
    const agents = { select: () => agents, eq: () => agents, order: () => agents, then: answers(() => ({ data: [agentRow], error: null })) };
    const c = { from: (t: string) => (t === 'agents' ? agents : query) } as unknown as SupabaseClient;
    const ctx: SettingsContext = { client: c, orgId: 'o', agentId: main, userId: 'u' };
    const create = SETTING_TOOLS.find((t) => t.name === 'settings_create_routine')!;
    expect((await create.describe!(ctx, { agent_id: main, title: 'Ventas', instruction: 'Resumen', hour: 9 })).label).toContain('Ventas');
  });

  it('shows Dirección which routines are its questions', async () => {
    const ctx: SettingsContext = { client: client('personal'), orgId: 'o', agentId: main, userId: 'u' };
    const read = SETTING_TOOLS.find((t) => t.name === 'settings_read_routines')!;
    expect(JSON.parse(await read.run(ctx, {}))).toMatchObject([{ title: '¿Cómo has dormido?', check_in: 'sueno' }]);
  });
});

describe('who the organisation works with outside (external-parties.md)', () => {
  const finanzas = '20000000-0000-0000-0000-000000000002';
  const gestoria = '30000000-0000-0000-0000-000000000001';
  const row = {
    id: gestoria, org_id: 'o', kind: 'company', name: 'Gestoría López', role: 'Presenta el IVA cada trimestre', departments: ['finanzas'],
    email: null, phone: '910000000', website: null, added_by_name: 'Ana', added_at: '2026-11-26T10:00:00Z', proposed_by_name: null, pending: null,
  };
  function client(calls: Array<[string, unknown]> = []) {
    const query = {
      select: () => query,
      eq: (col: string, v: string) => (col === 'id' && v !== gestoria ? { ...query, maybeSingle: async () => ({ data: null, error: null }) } : query),
      order: () => query,
      then: answers(() => ({ data: [row], error: null })),
      maybeSingle: async () => ({ data: row, error: null }),
    };
    return {
      from: () => query,
      rpc: async (fn: string, args: unknown) => (calls.push([fn, args]), { data: gestoria, error: null }),
    } as unknown as SupabaseClient;
  }
  const tool = (name: string) => SETTING_TOOLS.find((t) => t.name === name)!;
  const ana = { kind: 'person', name: ' Ana López ', does: 'Hace las ilustraciones', departments: ['marketing'], email: 'ana@ejemplo.com', website: 'analopez.es' };

  it('is open to every agent, not only the main one', async () => {
    const { settingsTools } = await import('../src/settings');
    const names = settingsTools({ client: client(), orgId: 'o', agentId: finanzas, onlySelf: true }).specs.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['settings_read_external_parties', 'settings_save_external_party', 'settings_remove_external_party']));
    expect(names).not.toContain('settings_invite_member');
  });

  it('turns a proposal into a card an owner approves, then saves it as the agent\'s', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx: SettingsContext = { client: client(calls), orgId: 'o', agentId: finanzas, onlySelf: true };
    expect(await tool('settings_save_external_party').describe!(ctx, ana)).toEqual({
      label: 'Añadir a Ana López a con quién trabajáis',
      preview: 'Ana López (Persona · Marketing)\nHace las ilustraciones\nana@ejemplo.com\nhttps://analopez.es',
      decider: 'owner',
    });
    await tool('settings_save_external_party').run(ctx, ana);
    expect(calls).toEqual([
      ['save_external_party', {
        target_org: 'o', party: null, new_kind: 'person', new_name: 'Ana López', new_role: 'Hace las ilustraciones', new_departments: ['marketing'],
        new_email: 'ana@ejemplo.com', new_phone: null, new_website: 'https://analopez.es', proposed_by: finanzas,
      }],
    ]);
  });

  it('shows a change as now and after', async () => {
    const ctx: SettingsContext = { client: client(), orgId: 'o', agentId: finanzas };
    const input = { external_party_id: gestoria, kind: 'company', name: 'Gestoría López', does: 'Presenta el IVA y las nóminas', departments: ['finanzas'] };
    const card = await tool('settings_save_external_party').describe!(ctx, input);
    expect(card.label).toBe('Cambiar a Gestoría López en con quién trabajáis');
    expect(card.preview).toBe(
      'Ahora: Gestoría López (Empresa · Finanzas)\nPresenta el IVA cada trimestre\n910000000\n\nDespués: Gestoría López (Empresa · Finanzas)\nPresenta el IVA y las nóminas',
    );
  });

  it('refuses what the list may not hold, in words', async () => {
    const ctx: SettingsContext = { client: client(), orgId: 'o', agentId: finanzas };
    await expect(tool('settings_save_external_party').describe!(ctx, { ...ana, does: ' ' })).rejects.toThrow('Di qué hace para vosotros');
    await expect(tool('settings_save_external_party').describe!(ctx, { ...ana, kind: 'friend' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool('settings_save_external_party').describe!(ctx, { ...ana, email: 'no' })).rejects.toThrow('Ese correo no parece válido.');
    await expect(tool('settings_remove_external_party').describe!(ctx, { external_party_id: '30000000-0000-0000-0000-000000000009' })).rejects.toBeInstanceOf(SettingError);
  });

  it('removes through the function the screen calls', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx: SettingsContext = { client: client(calls), orgId: 'o', agentId: finanzas };
    expect((await tool('settings_remove_external_party').describe!(ctx, { external_party_id: gestoria })).label).toBe('Quitar a Gestoría López de con quién trabajáis');
    await tool('settings_remove_external_party').run(ctx, { external_party_id: gestoria });
    expect(calls).toEqual([['remove_external_party', { party: gestoria }]]);
  });

  it('reads one department\'s for the model', async () => {
    const ctx: SettingsContext = { client: client(), orgId: 'o', agentId: finanzas };
    expect(JSON.parse(await tool('settings_read_external_parties').run(ctx, { department: 'marketing' }))).toEqual([]);
    expect(JSON.parse(await tool('settings_read_external_parties').run(ctx, { department: 'finanzas' }))).toMatchObject([{ id: gestoria, does: 'Presenta el IVA cada trimestre' }]);
  });
});

describe('a new agent, as the main agent proposes it (agent-builder.md)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_create_agent')!;
  const job = 'Recoge los pedidos de los restaurantes que llegan por correo y prepara la lista del día.';
  const input = { name: 'Pedidos', description: job, ghost: 'secretaria', department: 'producto' };
  const ctxCalling = () => {
    const calls: unknown[][] = [];
    const row = { id: 'a2', org_id: 'o', name: 'Pedidos', ghost: 'secretaria', is_main: false, department: 'producto', member_default: 'read', runner: 'chat', description: job, schedule: null, accounts: null, created_at: '' };
    const client = { rpc: (...a: unknown[]) => (calls.push(a), { single: async () => ({ data: row, error: null }) }) } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId: 'a1' } as SettingsContext, calls };
  };

  it('is proposed only when the rule says the work is not a skill of an agent that exists (agents-under-agents.md, decision 7)', () => {
    expect(tool.description).toContain(AGENT_OR_SKILL);
  });

  it('needs a job of its own: the ghost is only how it looks', async () => {
    expect(tool.input_schema.required).toContain('description');
    expect(tool.description).toMatch(/ghost is only how it looks/i);
    const { ctx } = ctxCalling();
    for (const description of [undefined, '', '   ', 'x'.repeat(301), 42]) {
      await expect(tool.describe!(ctx, { ...input, description })).rejects.toBeInstanceOf(SettingError);
    }
  });

  it('shows the job on the card an owner approves', async () => {
    const { ctx } = ctxCalling();
    expect(await tool.describe!(ctx, input)).toEqual({ label: 'Añadir a Pedidos al equipo', preview: `${job}\nDepartamento: Producto` });
  });

  it('creates it with that job, through the function the screen calls', async () => {
    const { ctx, calls } = ctxCalling();
    expect(await tool.run(ctx, { ...input, description: `  ${job} ` })).toBe('Pedidos ya está en el equipo.');
    expect(calls).toEqual([['create_agent', { target_org: 'o', name: 'Pedidos', ghost: 'secretaria', department: 'producto', description: job }]]);
  });
});

describe('a refused settings change, as people read it', () => {
  it('is always in Spanish', async () => {
    const { refusal } = await import('../src/settings');
    expect(refusal({ code: '42501', message: "only an owner chooses an agent's tools" })).toBe('Solo quien es propietario de la empresa puede hacer este cambio.');
    expect(refusal({ code: '22023', message: 'tools must be up to 50 provider names' })).toMatch(/^Ese cambio no es válido/);
    expect(refusal(new SettingError('No hay ningún agente con ese id en esta organización.'))).toBe('No hay ningún agente con ese id en esta organización.');
    expect(refusal(new Error('fetch failed'))).toBe('No se ha podido hacer el cambio. Prueba otra vez en un momento.');
  });
});

describe("the company's name and logo", () => {
  const ctxWith = (org: { name: string; kind: string; logo_path: string | null }, logo?: SettingsContext['logo']): SettingsContext => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: org, error: null }) };
    const calls: unknown[] = [];
    const client = { from: () => q, rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }) } as unknown as SupabaseClient;
    return Object.assign({ client, orgId: 'o', agentId: 'a', ...(logo ? { logo } : {}) }, { calls });
  };
  const tool = (name: string) => SETTING_TOOLS.find((t) => t.name === name)!;
  const company = { name: 'Panadería', kind: 'company', logo_path: null };

  it('shows the name now and after, and renames as the owner who approved', async () => {
    const ctx = ctxWith(company);
    expect(await tool('settings_rename_organization').describe!(ctx, { name: ' Panadería Ana ' })).toMatchObject({ preview: 'Ahora: Panadería\nDespués: Panadería Ana' });
    await tool('settings_rename_organization').run(ctx, { name: 'Panadería Ana' });
    expect((ctx as unknown as { calls: unknown[] }).calls).toEqual([['rename_organization', { target: 'o', new_name: 'Panadería Ana' }]]);
  });

  it('leaves a personal space as it is', async () => {
    const ctx = ctxWith({ name: 'Personal', kind: 'personal', logo_path: null });
    await expect(tool('settings_rename_organization').describe!(ctx, { name: 'Mío' })).rejects.toBeInstanceOf(SettingError);
  });

  it('takes a logo only from a photo sent in the conversation', async () => {
    const used: string[] = [];
    const logo = { photos: async () => ['logo.jpg'], use: async (n: string) => void used.push(n), remove: async () => {} };
    await expect(tool('settings_set_logo').describe!(ctxWith(company, logo), { photo: 'otra.jpg' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool('settings_set_logo').describe!(ctxWith(company), { photo: 'logo.jpg' })).rejects.toBeInstanceOf(SettingError);
    expect(await tool('settings_set_logo').describe!(ctxWith(company, logo), { photo: 'logo.jpg' })).toMatchObject({ label: 'Cambiar el logo de la empresa' });
    await tool('settings_set_logo').run(ctxWith(company, logo), { photo: 'logo.jpg' });
    expect(used).toEqual(['logo.jpg']);
  });

  it('removes only a logo there is', async () => {
    let removed = false;
    const logo = { photos: async () => [], use: async () => {}, remove: async () => void (removed = true) };
    await expect(tool('settings_set_logo').describe!(ctxWith(company, logo), { remove: true })).rejects.toBeInstanceOf(SettingError);
    await tool('settings_set_logo').run(ctxWith({ ...company, logo_path: 'orgs/o/x.jpg' }, logo), { remove: true });
    expect(removed).toBe(true);
  });
});

describe('whether the agents use an AI account', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_ai_account_for_agents')!;
  const id = '20000000-0000-4000-8000-000000000001';
  const calls: unknown[] = [];
  const rows = [{ id, org_id: 'o', kind: 'ai', provider: 'openai', method: 'api_key', hint: '1234', status: 'ok', position: 1, label: 'Pruebas', for_agents: true }];
  const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data: rows, error: null })) };
  const client = { from: () => q, rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }) } as unknown as SupabaseClient;
  const ctx = { client, orgId: 'o', agentId: 'a' } as SettingsContext;

  it('is proposed by the main agent, and runs the function the screen calls', async () => {
    expect(tool.writes).toBe(true);
    expect(await tool.describe!(ctx, { connection_id: id, enabled: false })).toEqual({
      label: 'Desactivar la cuenta de IA «Pruebas»',
      preview: 'Ahora: activa\nDespués: desactivada, tus agentes no la usan',
    });
    await tool.run(ctx, { connection_id: id, enabled: false });
    expect(calls).toEqual([['set_ai_connection_for_agents', { target: id, enabled: false }]]);
    await expect(tool.describe!(ctx, { connection_id: id, enabled: 'no' })).rejects.toBeInstanceOf(SettingError);
  });
});

describe('the monthly credit a key carries (own-harness.md)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_ai_credit')!;
  const key = '20000000-0000-4000-8000-000000000002';
  const sub = '20000000-0000-4000-8000-000000000003';
  const calls: unknown[] = [];
  const rows = [
    { id: key, org_id: 'o', kind: 'ai', provider: 'anthropic', method: 'api_key', hint: '1234', status: 'ok', position: 1, label: 'Team', for_agents: true, credit_usd: null, credit_renews_at: null },
    { id: sub, org_id: 'o', kind: 'ai', provider: 'claude', method: 'subscription', hint: 'x', status: 'ok', position: 2, label: 'Plan', for_agents: true },
  ];
  const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data: rows, error: null })) };
  const client = { from: () => q, rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }) } as unknown as SupabaseClient;
  const ctx = { client, orgId: 'o', agentId: 'a' } as SettingsContext;

  it('is proposed by the main agent and approved by an owner; the engine’s sum is no setting', () => {
    expect(DATABASE_FUNCTIONS.set_ai_credit).toEqual({ reach: 'agent', tool: 'settings_ai_credit' });
    expect(DATABASE_FUNCTIONS.ai_credit_spent).toEqual({ reach: 'not_a_setting' });
    expect(tool.writes).toBe(true);
  });

  it('shows it now and after in Madrid time, and sets it through the function the screen calls', async () => {
    const input = { connection_id: key, usd: 200, renews_at: '2026-12-20T00:14:00+01:00' };
    expect(await tool.describe!(ctx, input)).toEqual({
      label: 'Cambiar el crédito mensual de «Team»',
      preview: 'Ahora: sin crédito mensual\nDespués: 200 $ al mes, se renueva el día 20 de cada mes a las 00:14',
    });
    await tool.run(ctx, input);
    await tool.run(ctx, { connection_id: key, usd: null, renews_at: null });
    expect(calls).toEqual([
      ['set_ai_credit', { target: key, usd: 200, renews_at: '2026-12-19T23:14:00.000Z' }],
      ['set_ai_credit', { target: key, usd: null, renews_at: null }],
    ]);
  });

  it('refuses half a credit, nothing, a time that is not one, and a subscription', async () => {
    await expect(tool.run(ctx, { connection_id: key, usd: 200, renews_at: null })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctx, { connection_id: key, usd: 0, renews_at: '2026-12-20T00:14:00+01:00' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctx, { connection_id: key, usd: 200, renews_at: 'el 20' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctx, { connection_id: sub, usd: 200, renews_at: '2026-12-20T00:14:00+01:00' })).rejects.toBeInstanceOf(SettingError);
  });
});

describe('how the AI accounts are picked (multiple-ai-accounts.md, decision 2)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_ai_pick')!;
  const ctxWith = (aiPick: unknown) => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { name: 'Panadería', kind: 'company', logo_path: null, ai_pick: aiPick }, error: null }) };
    const calls: unknown[] = [];
    const client = { from: () => q, rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }) } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId: 'a' } as SettingsContext, calls };
  };

  it('is a setting the main agent proposes and an owner approves', () => {
    expect(DATABASE_FUNCTIONS.set_ai_pick).toEqual({ reach: 'agent', tool: 'settings_ai_pick' });
    expect(tool.writes).toBe(true);
  });

  it('shows the way now and after, and sets it through the function the screen calls', async () => {
    const { ctx, calls } = ctxWith('order');
    expect(await tool.describe!(ctx, { pick: 'most_left' })).toEqual({
      label: 'Cambiar qué cuenta de IA usan primero',
      preview: 'Ahora: en el orden de la lista\nDespués: la suscripción con más uso por gastar antes de que se renueve',
    });
    await tool.run(ctx, { pick: 'most_left' });
    expect(calls).toEqual([['set_ai_pick', { target_org: 'o', pick: 'most_left' }]]);
  });

  it('refuses a way there is not', async () => {
    const { ctx, calls } = ctxWith('order');
    await expect(tool.describe!(ctx, { pick: 'random' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctx, { pick: 'random' })).rejects.toBeInstanceOf(SettingError);
    expect(calls).toEqual([]);
  });
});

describe('extra runs from spare weekly use (spareCredit.ts)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_agent_fills_spare')!;
  const main = '20000000-0000-0000-0000-000000000001';
  const desarrollo = '20000000-0000-0000-0000-000000000002';
  const comercial = '20000000-0000-0000-0000-000000000003';
  const rows = [
    { id: main, org_id: 'o', name: 'Dirección', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, fills_spare: false, created_at: '' },
    { id: desarrollo, org_id: 'o', name: 'Desarrollo', ghost: 'base', is_main: false, department: 'producto', member_default: 'read', runner: 'ghostaff', accounts: null, fills_spare: false, created_at: '' },
    { id: comercial, org_id: 'o', name: 'Comercial', ghost: 'base', is_main: false, department: 'marketing', member_default: 'read', runner: 'chat', accounts: null, created_at: '' },
  ];
  const ctxWith = () => {
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: rows, error: null })) };
    const calls: unknown[] = [];
    const client = { from: () => query, rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }) } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId: main } as SettingsContext, calls };
  };

  it('is a setting the main agent proposes and an owner approves', () => {
    expect(DATABASE_FUNCTIONS.set_agent_fills_spare).toEqual({ reach: 'agent', tool: 'settings_agent_fills_spare' });
    expect(tool.writes).toBe(true);
  });

  it('shows now and after, and sets it through the function the screen calls', async () => {
    const { ctx, calls } = ctxWith();
    const card = await tool.describe!(ctx, { agent_id: desarrollo, fills: true });
    expect(card.label).toBe('Dar turnos extra a Desarrollo');
    expect(card.preview).toMatch(/^Ahora: trabaja solo en su horario.*\nDespués: aprovecha el crédito que sobra/);
    await tool.run(ctx, { agent_id: desarrollo, fills: true });
    expect(calls).toEqual([['set_agent_fills_spare', { target_agent: desarrollo, fills: true }]]);
  });

  it('only for an agent with its own runner, and only true or false', async () => {
    const { ctx, calls } = ctxWith();
    await expect(tool.describe!(ctx, { agent_id: comercial, fills: true })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctx, { agent_id: desarrollo, fills: 'yes' })).rejects.toBeInstanceOf(SettingError);
    expect(calls).toEqual([]);
  });
});

describe('how an agent looks (ghost-creator.md)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_agent_appearance')!;
  const main = '20000000-0000-0000-0000-000000000001';
  const finanzas = '20000000-0000-0000-0000-000000000002';
  const redes = '20000000-0000-0000-0000-000000000003';
  const rows = [
    { id: main, org_id: 'o', name: 'Dirección', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, created_at: '' },
    { id: finanzas, org_id: 'o', name: 'Finanzas', ghost: 'finanzas', appearance: null, department: 'finanzas', member_default: 'read', runner: 'chat', accounts: null, created_at: '' },
    { id: redes, org_id: 'o', name: 'Redes', ghost: 'redes', appearance: { parts: { head: 'bun', body: 'scarf' } }, department: 'marketing', member_default: 'read', runner: 'chat', accounts: null, created_at: '' },
  ];
  const ctxWith = () => {
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: rows, error: null })) };
    const calls: unknown[] = [];
    const client = {
      from: (t: string) => (t === 'ghost_parts' ? ghostPartsQuery() : query),
      rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }),
    } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId: main } as SettingsContext, calls };
  };

  it('is a setting the main agent proposes and an owner approves', () => {
    expect(DATABASE_FUNCTIONS.set_agent_appearance).toEqual({ reach: 'agent', tool: 'settings_agent_appearance' });
    expect(tool.writes).toBe(true);
  });

  it('puts the beret on an agent nobody dressed, from the bare base, through the function the screen calls', async () => {
    const { ctx, calls } = ctxWith();
    const card = await tool.describe!(ctx, { agent_id: finanzas, head: 'beret' });
    expect(card.label).toBe('Cambiar el aspecto de Finanzas');
    expect(card.preview).toBe('Ahora: su fantasma de siempre\nDespués: el fantasma base, boina');
    await tool.run(ctx, { agent_id: finanzas, head: 'beret' });
    expect(calls).toEqual([['set_agent_appearance', { target_agent: finanzas, appearance: { parts: { head: 'beret' } } }]]);
  });

  it('changes only the slots it names, and takes one off with none', async () => {
    const { ctx, calls } = ctxWith();
    await tool.run(ctx, { agent_id: redes, body: 'jacket' });
    await tool.run(ctx, { agent_id: redes, head: 'none' });
    expect(calls).toEqual([
      ['set_agent_appearance', { target_agent: redes, appearance: { parts: { head: 'bun', body: 'jacket' } } }],
      ['set_agent_appearance', { target_agent: redes, appearance: { parts: { body: 'scarf' } } }],
    ]);
  });

  it('takes a neck or chest part, named by a proposal or «Deshacer» saved before, as the body\'s, the body\'s own part winning', async () => {
    const { ctx, calls } = ctxWith();
    await tool.run(ctx, { agent_id: redes, head: 'bun', neck: 'none', chest: 'badge', body: 'none' });
    await tool.run(ctx, { agent_id: redes, neck: 'scarf', body: 'jacket' });
    await tool.run(ctx, { agent_id: redes, neck: 'badge' });
    await tool.run(ctx, { agent_id: redes, neck: 'none', body: 'none' });
    expect(calls.map((c) => (c as [string, { appearance: unknown }])[1].appearance)).toEqual([
      { parts: { head: 'bun', body: 'badge' } },
      { parts: { head: 'bun', body: 'jacket' } },
      { parts: { head: 'bun', body: 'badge' } },
      { parts: { head: 'bun' } },
    ]);
  });

  it('takes off with a neck «none» only what the neck held, never a jacket', async () => {
    const { ctx, calls } = ctxWith();
    const redesRow = rows.find((r) => r.id === redes)!;
    const before = redesRow.appearance;
    await tool.run(ctx, { agent_id: redes, neck: 'none' });
    redesRow.appearance = { parts: { head: 'bun', body: 'jacket' } };
    try {
      await tool.run(ctx, { agent_id: redes, neck: 'none', head: 'beret' });
    } finally {
      redesRow.appearance = before;
    }
    expect(calls.map((c) => (c as [string, { appearance: unknown }])[1].appearance)).toEqual([
      { parts: { head: 'bun' } },
      { parts: { head: 'beret', body: 'jacket' } },
    ]);
  });

  it('draws it as its own ghost again, and undoes to what it wore', async () => {
    const { ctx, calls } = ctxWith();
    await tool.run(ctx, { agent_id: redes, own_ghost: true });
    expect(calls).toEqual([['set_agent_appearance', { target_agent: redes, appearance: null }]]);
    expect(await tool.current!(ctx, { agent_id: redes, own_ghost: true })).toEqual({ agent_id: redes, head: 'bun', body: 'scarf' });
    expect(await tool.current!(ctx, { agent_id: finanzas, head: 'beret' })).toEqual({ agent_id: finanzas, own_ghost: true });
  });

  it('refuses a part there is not, one in another slot, nothing to change, and own_ghost with parts', async () => {
    const { ctx, calls } = ctxWith();
    await expect(tool.describe!(ctx, { agent_id: finanzas, head: 'crown' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(ctx, { agent_id: finanzas, body: 'beret' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(ctx, { agent_id: finanzas, neck: 'beret' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(ctx, { agent_id: finanzas })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctx, { agent_id: finanzas, own_ghost: true, head: 'bun' })).rejects.toBeInstanceOf(SettingError);
    expect(calls).toEqual([]);
  });

  it("takes each slot as a part from settings_read, the database's list, so a new part needs no new engine", () => {
    for (const slot of ['head', 'body']) {
      expect(tool.input_schema.properties[slot]).toEqual({ type: 'string', description: `A part of ghost_parts.${slot} in settings_read, or "none".` });
    }
    expect(tool.input_schema.properties).not.toHaveProperty('chest');
    expect(tool.input_schema.properties).not.toHaveProperty('neck');
  });

  it('drops a part taken off the list since, so changing another slot is not refused', async () => {
    const { ctx, calls } = ctxWith();
    const redesRow = rows.find((r) => r.id === redes)!;
    const before = redesRow.appearance;
    redesRow.appearance = { parts: { head: 'crown', body: 'scarf' } };
    try {
      await tool.run(ctx, { agent_id: redes, body: 'jacket' });
    } finally {
      redesRow.appearance = before;
    }
    expect(calls).toEqual([['set_agent_appearance', { target_agent: redes, appearance: { parts: { body: 'jacket' } } }]]);
  });

  it('takes a part the database lists that no code knows', async () => {
    const { ctx, calls } = ctxWith();
    GHOST_PART_ROWS.push({ part: 'crown', slot: 'head', name: 'Corona', model: 'crown-0123456789ab.glb', model_bytes: 1000 });
    try {
      expect((await tool.describe!(ctx, { agent_id: finanzas, head: 'crown' })).preview).toBe('Ahora: su fantasma de siempre\nDespués: el fantasma base, corona');
      await tool.run(ctx, { agent_id: finanzas, head: 'crown' });
    } finally {
      GHOST_PART_ROWS.pop();
    }
    expect(calls).toEqual([['set_agent_appearance', { target_agent: finanzas, appearance: { parts: { head: 'crown' } } }]]);
  });
});

describe('who an agent answers to (agent-sheet.md)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_agent_reports_to')!;
  const main = '20000000-0000-0000-0000-000000000001';
  const finanzas = '20000000-0000-0000-0000-000000000002';
  const ana = '00000000-0000-0000-0000-00000000000a';
  const bea = '00000000-0000-0000-0000-00000000000b';
  const agents = [
    { id: main, org_id: 'o', name: 'Dirección', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, reports_to: ana, created_at: '' },
    { id: finanzas, org_id: 'o', name: 'Finanzas', ghost: 'finanzas', is_main: false, department: 'finanzas', member_default: 'read', runner: 'ghostaff', accounts: null, reports_to: ana, created_at: '' },
  ];
  const members = [
    { user_id: ana, display_name: 'Ana', role: 'owner' },
    { user_id: bea, display_name: 'Bea', role: 'member' },
  ];
  const ctxWith = () => {
    const query = (rows: unknown[]) => {
      const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data: rows, error: null })) };
      return q;
    };
    const calls: unknown[] = [];
    const client = {
      from: (table: string) => query(table === 'memberships' ? members : agents),
      rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }),
    } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId: main } as SettingsContext, calls };
  };

  it('is a setting the main agent proposes and an owner approves', () => {
    expect(DATABASE_FUNCTIONS.set_agent_reports_to).toEqual({ reach: 'agent', tool: 'settings_agent_reports_to' });
    expect(tool.writes).toBe(true);
  });

  it('shows who now and who after, and sets it through the function the screen calls', async () => {
    const { ctx, calls } = ctxWith();
    const card = await tool.describe!(ctx, { agent_id: finanzas, user_id: bea });
    expect(card).toEqual({ label: 'Finanzas responde ante Bea', preview: 'Ahora: Ana\nDespués: Bea' });
    await tool.run(ctx, { agent_id: finanzas, user_id: bea });
    expect(calls).toEqual([['set_agent_reports_to', { target_agent: finanzas, person: bea }]]);
  });

  it('refuses someone who is not a member, and an agent of another organisation', async () => {
    const { ctx, calls } = ctxWith();
    await expect(tool.describe!(ctx, { agent_id: finanzas, user_id: '00000000-0000-0000-0000-00000000000c' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctx, { agent_id: '20000000-0000-0000-0000-000000000009', user_id: bea })).rejects.toBeInstanceOf(SettingError);
    expect(calls).toEqual([]);
  });
});

describe('keys an agent gets (secrets-from-the-app.md, slice 2)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_agent_keys')!;
  const main = '20000000-0000-0000-0000-000000000001';
  const productor = '20000000-0000-0000-0000-000000000002';
  const comercial = '20000000-0000-0000-0000-000000000003';
  const agent = (id: string, name: string, runner: string, secrets: Record<string, string>, isMain = false) => ({
    id, org_id: 'o', name, ghost: 'base', is_main: isMain, department: 'marketing', member_default: 'read', runner, accounts: null, secrets, created_at: '',
  });
  const rows = [
    agent(main, 'Dirección', 'chat', {}, true),
    agent(productor, 'Productor', 'ghostaff', { ELEVENLABS_API_KEY: 'elevenlabs', META: 'meta-token' }),
    agent(comercial, 'Comercial', 'chat', {}),
  ];
  const keys = [
    { id: 'k1', org_id: 'o', name: 'elevenlabs', label: 'ElevenLabs', stored_by_name: 'Ana', stored_at: 'x', status: 'ok' },
    { id: 'k2', org_id: 'o', name: 'correo-gmail', label: 'Gmail de Órdago', stored_by_name: 'Ana', stored_at: 'x', status: 'ok' },
  ];
  const ctxWith = (agentId = main) => {
    const query = (data: unknown[]) => {
      const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data, error: null })) };
      return q;
    };
    const calls: unknown[] = [];
    const client = {
      from: (t: string) => query(t === 'org_secrets' ? keys : rows),
      rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }),
    } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId } as SettingsContext, calls };
  };

  it('is a setting the main agent proposes and an owner approves', () => {
    expect(DATABASE_FUNCTIONS.set_agent_keys).toEqual({ reach: 'agent', tool: 'settings_agent_keys' });
    expect(DATABASE_FUNCTIONS.agent_secret_env_for).toEqual({ reach: 'not_a_setting' });
    expect(tool.writes).toBe(true);
  });

  it('shows now and after by label, and sets it through the function the screen calls', async () => {
    const { ctx, calls } = ctxWith();
    const card = await tool.describe!(ctx, { agent_id: productor, keys: ['correo-gmail', 'elevenlabs', 'elevenlabs'] });
    // meta-token has no row: it shows by its name.
    expect(card).toEqual({
      label: 'Cambiar las claves que usa Productor',
      preview: 'Ahora: ElevenLabs, meta-token\nDespués: Gmail de Órdago, ElevenLabs',
    });
    expect(calls).toEqual([]);
    expect(await tool.run(ctx, { agent_id: productor, keys: ['correo-gmail', 'elevenlabs'] })).toMatch(/^Productor usa ahora Gmail de Órdago, ElevenLabs\./);
    expect(calls).toEqual([['set_agent_keys', { target_agent: productor, names: ['correo-gmail', 'elevenlabs'] }]]);
  });

  it('takes every key away with an empty list, and keeps one the agent names that nobody stored', async () => {
    const { ctx, calls } = ctxWith();
    expect((await tool.describe!(ctx, { agent_id: productor, keys: [] })).preview).toBe('Ahora: ElevenLabs, meta-token\nDespués: ninguna clave');
    await tool.run(ctx, { agent_id: productor, keys: ['meta-token'] });
    expect(calls).toEqual([['set_agent_keys', { target_agent: productor, names: ['meta-token'] }]]);
  });

  it('refuses a key nobody stored, a chat-only agent, its own keys and anything but names', async () => {
    const { ctx, calls } = ctxWith();
    await expect(tool.describe!(ctx, { agent_id: productor, keys: ['banco'] })).rejects.toThrow(/Conexiones › Claves/);
    await expect(tool.describe!(ctx, { agent_id: comercial, keys: ['elevenlabs'] })).rejects.toThrow(/solo contesta en el chat/);
    await expect(tool.describe!(ctx, { agent_id: productor, keys: 'elevenlabs' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(ctx, { agent_id: productor, keys: ['Not a key'] })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctxWith(productor).ctx, { agent_id: productor, keys: [] })).rejects.toThrow(/tus propias herramientas/);
    expect(calls).toEqual([]);
  });

  it('gives the main agent a key: it runs on the runner whatever its row says', async () => {
    const { ctx, calls } = ctxWith(productor);
    await tool.run(ctx, { agent_id: main, keys: ['elevenlabs'] });
    expect(calls).toEqual([['set_agent_keys', { target_agent: main, names: ['elevenlabs'] }]]);
  });
});

describe('which Google Cloud account an agent gets (architecture.md, «A customer\'s Google Cloud»)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_agent_google')!;
  const main = '20000000-0000-0000-0000-000000000001';
  const finanzas = '20000000-0000-0000-0000-000000000002';
  const comercial = '20000000-0000-0000-0000-000000000003';
  const agent = (id: string, name: string, runner: string, google_access: string, isMain = false) => ({
    id, org_id: 'o', name, ghost: 'base', is_main: isMain, department: 'finanzas', member_default: 'read', runner, accounts: null, google_access, created_at: '',
  });
  const rows = [agent(main, 'Dirección', 'chat', 'off', true), agent(finanzas, 'Finanzas', 'ghostaff', 'shared'), agent(comercial, 'Comercial', 'chat', 'off')];
  const ctxWith = (agentId = main) => {
    const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data: rows, error: null })) };
    const calls: unknown[] = [];
    const client = { from: () => q, rpc: async (...a: unknown[]) => (calls.push(a), { data: null, error: null }) } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId } as SettingsContext, calls };
  };

  it('is proposed with what it has now and after, and set through the function the screen calls', async () => {
    const { ctx, calls } = ctxWith();
    expect(DATABASE_FUNCTIONS.set_agent_google).toEqual({ reach: 'agent', tool: 'settings_agent_google' });
    expect(tool.writes).toBe(true);
    expect(await tool.describe!(ctx, { agent_id: finanzas, access: 'own' })).toEqual({
      label: 'Cambiar el Google Cloud de Finanzas',
      preview: 'Ahora: la cuenta de la empresa\nDespués: una cuenta solo suya',
    });
    expect(calls).toEqual([]);
    expect(await tool.run(ctx, { agent_id: finanzas, access: 'own' })).toMatch(/Falta darle permisos/);
    expect(calls).toEqual([['set_agent_google', { target_agent: finanzas, access: 'own' }]]);
  });

  it('refuses a chat-only agent, its own access and anything but the three', async () => {
    const { ctx, calls } = ctxWith();
    await expect(tool.run(ctx, { agent_id: comercial, access: 'shared' })).rejects.toThrow(/solo contesta en el chat/);
    await expect(tool.run(ctx, { agent_id: finanzas, access: 'all' })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctx, { agent_id: finanzas })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(ctxWith(finanzas).ctx, { agent_id: finanzas, access: 'shared' })).rejects.toThrow(/tus propias herramientas/);
    expect(calls).toEqual([]);
  });

  it('gives it to the main agent, which runs on the runner whatever its row says, and takes it from anyone', async () => {
    const { ctx, calls } = ctxWith(finanzas);
    await tool.run(ctx, { agent_id: main, access: 'shared' });
    await tool.run(ctx, { agent_id: comercial, access: 'off' });
    expect(calls).toEqual([
      ['set_agent_google', { target_agent: main, access: 'shared' }],
      ['set_agent_google', { target_agent: comercial, access: 'off' }],
    ]);
  });
});

describe('a person\'s pushes as a setting (decision-notifications.md, «Settings»)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const redes = '20000000-0000-0000-0000-000000000002';
  const agentRows = [
    { id: main, org_id: 'o', name: 'Secretaría', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, created_at: '', reports_to: 'u' },
    { id: redes, org_id: 'o', name: 'Redes', ghost: 'redes', is_main: false, department: 'marketing', member_default: 'talk', runner: 'chat', accounts: null, created_at: '', reports_to: 'someone-else' },
  ];
  function client(
    mutes: Array<{ org_id: string; agent_id: string | null; kind: string; until?: string | null }>,
    calls: Array<[string, unknown]> = [],
    prefs: unknown = null,
    follows: Array<{ org_id: string; agent_id: string; follows: boolean }> = [],
    extra: Record<string, unknown[]> = {},
  ) {
    const rows: Record<string, unknown[]> = { agents: agentRows, push_mutes: mutes, push_follows: follows, ...extra };
    const query = (t: string) => {
      const q = {
        select: () => (t === 'push_mutes' || t === 'push_follows' ? Promise.resolve({ data: rows[t], error: null }) : q),
        eq: () => q,
        order: () => q,
        then: answers(() => ({ data: rows[t] ?? [], error: null })),
        maybeSingle: async () => ({ data: t === 'push_preferences' ? prefs : null, error: null }),
        in: () => ({ eq: async () => ({ data: [], error: null }) }),
      };
      return q;
    };
    return {
      from: (t: string) => query(t),
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push([fn, args]);
        return { data: null, error: null };
      },
    } as unknown as SupabaseClient;
  }
  const read = SETTING_TOOLS.find((t) => t.name === 'settings_read_notifications')!;
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_notifications')!;

  it('reads the asker\'s switches here, everything on unless switched off', async () => {
    const ctx: SettingsContext = { client: client([{ org_id: 'o', agent_id: redes, kind: 'reply' }, { org_id: 'other', agent_id: null, kind: 'all' }]), orgId: 'o', agentId: main, userId: 'u' };
    expect(JSON.parse(await read.run(ctx, {}))).toEqual({
      paused: false,
      daily_hour: 9,
      organization: { all: true, daily: true, general: true },
      agents: [
        { agent_id: main, name: 'Secretaría', hears: true, reply: true, failed: true, avisos: [] },
        { agent_id: redes, name: 'Redes', hears: false, reply: false, failed: true, avisos: [] },
      ],
      silenced_chats: [],
    });
  });

  it('reads whom the asker hears: the agents that answer to them, unless they chose otherwise', async () => {
    const follows = [
      { org_id: 'o', agent_id: main, follows: false },
      { org_id: 'o', agent_id: redes, follows: true },
    ];
    const ctx: SettingsContext = { client: client([], [], null, follows), orgId: 'o', agentId: main, userId: 'u' };
    const agents = (JSON.parse(await read.run(ctx, {})) as { agents: Array<{ hears: boolean }> }).agents;
    expect(agents.map((a) => a.hears)).toEqual([false, true]);
  });

  it('proposes, runs and undoes hearing an agent that is not theirs, through set_agent_follow', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx: SettingsContext = { client: client([], calls), orgId: 'o', agentId: main, userId: 'u' };
    const input = { hear: [{ agent_id: redes, on: true }] };
    expect((await tool.describe!(ctx, input)).preview).toBe('Ahora: lo que dice Redes: no\nDespués: lo que dice Redes: sí');
    expect(await tool.current!(ctx, input)).toEqual({ hear: [{ agent_id: redes, on: false }] });
    await tool.run(ctx, input);
    expect(calls).toEqual([['set_agent_follow', { target_agent: redes, turn_on: true }]]);
    await expect(tool.describe!(ctx, { hear: [{ agent_id: '20000000-0000-0000-0000-000000000099', on: true }] })).rejects.toThrow(/no está entre/);
    await expect(tool.describe!(ctx, { hear: [{ agent_id: redes }] })).rejects.toBeInstanceOf(SettingError);
  });

  it('reads, proposes, runs and undoes a programme\'s bell, only of an agent they see (escuchar.md, decision 9)', async () => {
    const program = '60000000-0000-0000-0000-000000000001';
    const hidden = '60000000-0000-0000-0000-000000000002';
    const calls: Array<[string, unknown]> = [];
    const extra = { programs: [{ id: program, agent_id: redes, name: 'La Mesa' }, { id: hidden, agent_id: 'unseen', name: 'Otro' }], program_bells: [] };
    const ctx: SettingsContext = { client: client([], calls, null, [], extra), orgId: 'o', agentId: main, userId: 'u' };
    expect(JSON.parse(await read.run(ctx, {})).programs).toEqual([{ program_id: program, name: 'La Mesa', new_episodes: false }]);
    const input = { programs: [{ program_id: program, on: true }] };
    expect((await tool.describe!(ctx, input)).preview).toBe('Ahora: episodios nuevos de «La Mesa»: no\nDespués: episodios nuevos de «La Mesa»: sí');
    expect(await tool.current!(ctx, input)).toEqual({ programs: [{ program_id: program, on: false }] });
    await tool.run(ctx, input);
    expect(calls).toEqual([['set_program_bell', { program, turn_on: true }]]);
    await expect(tool.describe!(ctx, { programs: [{ program_id: hidden, on: true }] })).rejects.toThrow(/no está entre/);
    await expect(tool.describe!(ctx, { programs: [{ program_id: program }] })).rejects.toBeInstanceOf(SettingError);
  });

  it('proposes a change the asker approves, saying what is and what will be', async () => {
    const ctx: SettingsContext = { client: client([]), orgId: 'o', agentId: main, userId: 'u' };
    const input = { daily_hour: 7, switches: [{ kind: 'reply', agent_id: redes, on: false }, { kind: 'general', on: false }] };
    expect(await tool.describe!(ctx, input)).toEqual({
      label: 'Cambiar tus avisos',
      preview: 'Ahora: resumen diario a las 9:00; Redes, cuando te contesta: sí; Chat General: sí\nDespués: resumen diario a las 7:00; Redes, cuando te contesta: no; Chat General: no',
      decider: 'requester',
    });
  });

  it('changes them through the functions the screen calls, as the person approving', async () => {
    const calls: Array<[string, unknown]> = [];
    // As actions.ts runs an approved card: the approver's session, no asker in the context.
    const ctx: SettingsContext = { client: client([], calls), orgId: 'o', agentId: main };
    await tool.run(ctx, { paused: true, daily_hour: 8, switches: [{ kind: 'failed', agent_id: redes, on: false }, { kind: 'all', on: true }] });
    expect(calls).toEqual([
      ['set_push_paused', { pause: true }],
      ['set_daily_push_hour', { hour: 8 }],
      ['set_push_switch', { target_org: 'o', target_agent: redes, push_kind: 'failed', turn_on: false }],
      ['set_push_switch', { target_org: 'o', target_agent: null, push_kind: 'all', turn_on: true }],
    ]);
  });

  it('can be undone: what is there now for what the change touches', async () => {
    const ctx: SettingsContext = { client: client([{ org_id: 'o', agent_id: redes, kind: 'reply' }], [], { paused: false, daily_hour: 10 }), orgId: 'o', agentId: main };
    expect(await tool.current!(ctx, { daily_hour: 7, switches: [{ kind: 'reply', agent_id: redes, on: true }] })).toEqual({
      daily_hour: 10,
      switches: [{ kind: 'reply', agent_id: redes, on: false }],
    });
  });

  it('reads which chats the asker silenced apart from the switches, and until when; an ended silence is gone', async () => {
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const ended = new Date(Date.now() - 60_000).toISOString();
    const ctx: SettingsContext = {
      client: client([
        { org_id: 'o', agent_id: null, kind: 'chat', until: null },
        { org_id: 'o', agent_id: redes, kind: 'chat', until: later },
        { org_id: 'o', agent_id: main, kind: 'chat', until: ended },
        { org_id: 'other', agent_id: null, kind: 'chat', until: null },
      ]),
      orgId: 'o',
      agentId: main,
      userId: 'u',
    };
    const out = JSON.parse(await read.run(ctx, {}));
    // General's switch is still on: what silences it is said apart, not mixed into the switch.
    expect(out.organization).toEqual({ all: true, daily: true, general: true });
    expect(out.silenced_chats).toEqual([
      { chat: 'General', until: 'always' },
      { chat: 'Redes', agent_id: redes, until: later },
    ]);
  });

  it('silences a chat as Equipo\'s «Silenciar» does, naming the real end, through the same function, and can undo it', async () => {
    const calls: Array<[string, unknown]> = [];
    const soon = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const asked: SettingsContext = {
      client: client([{ org_id: 'o', agent_id: null, kind: 'chat', until: soon }], calls),
      orgId: 'o',
      agentId: main,
      userId: 'u',
    };
    const input = { mute_chats: [{ agent_id: redes, for: 'always' }, { for: 'off' }] };
    const end = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(soon));
    expect((await tool.describe!(asked, input)).preview).toBe(
      `Ahora: Redes, silenciado: no; General, silenciado: hasta el ${end}\nDespués: Redes, silenciado: siempre; General, silenciado: no\n` +
        '«Deshacer» volvería a silenciarlo 8 horas o 1 semana, lo más cercano a como estaba.',
    );
    const week = (await tool.describe!(asked, { mute_chats: [{ agent_id: redes, for: 'week' }] })).preview;
    expect(week).toMatch(/Después: Redes, silenciado: hasta el \d+ \w+/);
    expect(week).not.toMatch(/Deshacer/);
    await tool.run({ ...asked, userId: undefined }, input);
    expect(calls).toEqual([
      ['set_chat_muted', { target_org: 'o', target_agent: redes, mute_for: 'always' }],
      ['set_chat_muted', { target_org: 'o', target_agent: null, mute_for: null }],
    ]);
    expect(await tool.current!(asked, input)).toEqual({ mute_chats: [{ agent_id: redes, for: 'off' }, { for: 'eight_hours' }] });
    await expect(tool.describe!(asked, { mute_chats: [{ for: 'month' }] })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(asked, { mute_chats: [{ agent_id: '20000000-0000-0000-0000-000000000099', for: 'week' }] })).rejects.toThrow(/no está entre/);
  });

  it('refuses without a person who asked, for another agent, an agent it can\'t see, a mixed-up switch and nothing to change', async () => {
    const ctx: SettingsContext = { client: client([]), orgId: 'o', agentId: main, userId: 'u' };
    await expect(tool.describe!({ ...ctx, userId: undefined }, { paused: true })).rejects.toThrow(/cada persona/);
    await expect(read.run({ ...ctx, userId: undefined }, {})).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!({ ...ctx, onlySelf: true }, { paused: true })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(ctx, { switches: [{ kind: 'reply', agent_id: '20000000-0000-0000-0000-000000000099', on: false }] })).rejects.toThrow(/no está entre/);
    await expect(tool.describe!(ctx, { switches: [{ kind: 'reply', on: false }] })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(ctx, { switches: [{ kind: 'daily', agent_id: redes, on: false }] })).rejects.toThrow(/sin agent_id/);
    await expect(tool.describe!(ctx, { daily_hour: 24 })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(ctx, {})).rejects.toThrow(/nada que cambiar/);
  });
});

describe('how much an agent decides alone, from the main agent (approvals-and-autonomy.md)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const redes = '20000000-0000-0000-0000-000000000002';
  const agent = (id: string, name: string, isMain: boolean) => ({
    id, org_id: 'o', name, ghost: 'base', is_main: isMain, department: 'marketing', member_default: 'read', runner: 'chat', accounts: null, created_at: '',
  });
  function harness() {
    const calls: unknown[][] = [];
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: [agent(main, 'Dirección', true), agent(redes, 'Redes', false)], error: null })) };
    const rows = [
      { agent_id: main, kind: 'tray:piezas', title: 'Otra', level: 'alone', current: true },
      { agent_id: redes, kind: 'decision:abrir-serie', title: 'abrir-serie', level: null, current: true },
      { agent_id: redes, kind: 'tray:piezas', title: 'Piezas', level: 'asks', current: true },
      { agent_id: redes, kind: 'tray:piezas-viejas', title: `Piezas\n\nDespués: nada ${'x'.repeat(200)}`, level: null, current: true },
      { agent_id: redes, kind: 'tray:piezas-dos', title: 'Piezas', level: null, current: true },
      { agent_id: redes, kind: 'tray:vieja', title: 'vieja', level: 'asks', current: false },
    ];
    const client = {
      from: () => query,
      rpc: async (fn: string, args: unknown) => {
        if (fn === 'list_agent_autonomy') return { data: rows, error: null };
        calls.push([fn, args]);
        return { data: null, error: null };
      },
    } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId: main } as SettingsContext, calls };
  }
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_agent_autonomy')!;

  it('shows the owner what it is and what it would be, and changes only that', async () => {
    const { ctx, calls } = harness();
    const input = { agent_id: redes, kind: 'tray:piezas', level: 'alone' };
    expect(await tool.describe!(ctx, input)).toEqual({
      label: 'Cuánto decide solo Redes: bandeja «Piezas»',
      preview: 'Bandeja: piezas\nAhora: Me pregunta antes\nDespués: Lo hace solo',
    });
    expect(calls).toEqual([]);
    await tool.run(ctx, input);
    expect(calls).toEqual([['set_agent_autonomy', { target_agent: redes, target_kind: 'tray:piezas', new_level: 'alone' }]]);
  });

  it('says nobody chose, and «unset» takes the choice back, which is what undoing needs', async () => {
    const { ctx, calls } = harness();
    const input = { agent_id: redes, kind: 'decision:abrir-serie', level: 'veto' };
    expect((await tool.describe!(ctx, input)).preview).toBe('Tipo de decisión: abrir-serie\nAhora: sin elegir, como digan sus instrucciones\nDespués: Lo hace y puedo vetarlo');
    const before = await tool.current!(ctx, input);
    expect(before).toEqual({ agent_id: redes, kind: 'decision:abrir-serie', level: 'unset' });
    await tool.run(ctx, before as Record<string, unknown>);
    expect(calls).toEqual([['set_agent_autonomy', { target_agent: redes, target_kind: 'decision:abrir-serie', new_level: null }]]);
  });

  it('tells two trays with one title apart, and a title never adds a line nor fills the card', async () => {
    const { ctx } = harness();
    const card = (kind: string) => tool.describe!(ctx, { agent_id: redes, kind, level: 'veto' });
    const [one, two, long] = [await card('tray:piezas'), await card('tray:piezas-dos'), await card('tray:piezas-viejas')];
    expect(one.label).toBe(two.label);
    expect(one.preview).toMatch(/^Bandeja: piezas\n/);
    expect(two.preview).toMatch(/^Bandeja: piezas-dos\n/);
    expect(long.label).toMatch(/^Cuánto decide solo Redes: bandeja «Piezas Después: nada x+…»$/);
    expect(long.label.length).toBeLessThan(110);
    expect(long.preview!.split('\n')).toHaveLength(3);
  });

  it('of a kind that is gone, only takes the choice back: the database refuses any other', async () => {
    const { ctx, calls } = harness();
    const input = { agent_id: redes, kind: 'tray:vieja' };
    for (const level of ['asks', 'veto', 'alone']) await expect(tool.describe!(ctx, { ...input, level })).rejects.toThrow(/ya no tiene bandeja «vieja»/);
    expect((await tool.describe!(ctx, { ...input, level: 'unset' })).preview).toContain('Después: sin elegir');
    await tool.run(ctx, { ...input, level: 'unset' });
    expect(calls).toEqual([['set_agent_autonomy', { target_agent: redes, target_kind: 'tray:vieja', new_level: null }]]);
  });

  it('never its own, nor a kind that agent has not, nor another level', async () => {
    const { ctx, calls } = harness();
    for (const input of [
      { agent_id: main, kind: 'tray:piezas', level: 'alone' },
      { agent_id: redes, kind: 'tray:otra', level: 'alone' },
      { agent_id: redes, kind: 'tray:piezas', level: 'todo' },
      { agent_id: redes, level: 'asks' },
    ]) {
      await expect(tool.describe!(ctx, input)).rejects.toBeInstanceOf(SettingError);
      await expect(tool.run(ctx, input)).rejects.toBeInstanceOf(SettingError);
    }
    expect(calls).toEqual([]);
  });
});

describe('an agent’s own timetable (agent-sheet.md, slice 2)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_agent_schedule')!;
  const main = '20000000-0000-0000-0000-000000000001';
  const desarrollo = '20000000-0000-0000-0000-000000000002';
  const comercial = '20000000-0000-0000-0000-000000000003';
  const rows = (schedule: string | null) => [
    { id: main, org_id: 'o', name: 'Dirección', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, schedule: null, created_at: '' },
    { id: desarrollo, org_id: 'o', name: 'Desarrollo', ghost: 'base', is_main: false, department: 'producto', member_default: 'read', runner: 'ghostaff', accounts: null, schedule, created_at: '' },
    { id: comercial, org_id: 'o', name: 'Comercial', ghost: 'base', is_main: false, department: 'marketing', member_default: 'read', runner: 'chat', accounts: null, schedule: null, created_at: '' },
  ];
  const ctxWith = (schedule: string | null = '0 2-5 * * *') => {
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: rows(schedule), error: null })) };
    const calls: unknown[] = [];
    const client = { from: () => query, rpc: async (...a: unknown[]) => (calls.push(a), { data: 'x', error: null }) } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId: main } as SettingsContext, calls };
  };
  const everyTwoHours = { agent_id: desarrollo, kind: 'hours', days: [5, 1, 2, 3, 4], hour: 8, every_hours: 2, until_hour: 20 };

  it('is a setting the main agent proposes and an owner approves', () => {
    expect(DATABASE_FUNCTIONS.set_agent_schedule).toEqual({ reach: 'agent', tool: 'settings_agent_schedule' });
    expect(DATABASE_FUNCTIONS.schedule_cron).toEqual({ reach: 'not_a_setting' });
    expect(tool.writes).toBe(true);
  });

  it('shows now and after in words, with what several times a day costs, and sets fields, never a cron', async () => {
    const { ctx, calls } = ctxWith();
    const card = await tool.describe!(ctx, everyTwoHours);
    expect(card).toEqual({
      label: 'Cambiar cuándo trabaja Desarrollo',
      preview: 'Ahora: Cada hora, de 2:00 a 5:00\nDespués: Cada 2 horas, de 8:00 a 20:00, de lunes a viernes\n35 ejecuciones a la semana, cada una con la suscripción de Claude.',
    });
    await tool.run(ctx, everyTwoHours);
    expect(calls).toEqual([
      ['set_agent_schedule', { target_agent: desarrollo, kind: 'hours', weekdays: [1, 2, 3, 4, 5], month_day: null, hour: 8, minute: 0, every_hours: 2, until_hour: 20 }],
    ]);
  });

  it('takes it away, so it works only when asked', async () => {
    const { ctx, calls } = ctxWith();
    expect((await tool.describe!(ctx, { agent_id: desarrollo, kind: 'none' })).preview).toBe('Ahora: Cada hora, de 2:00 a 5:00\nDespués: solo cuando se lo piden');
    await tool.run(ctx, { agent_id: desarrollo, kind: 'none' });
    expect(calls).toEqual([
      ['set_agent_schedule', { target_agent: desarrollo, kind: null, weekdays: null, month_day: null, hour: null, minute: null, every_hours: null, until_hour: null }],
    ]);
  });

  it('can put back what there was («Deshacer»), when its line has fields', async () => {
    expect(await tool.current!(ctxWith().ctx, { agent_id: desarrollo })).toEqual({
      agent_id: desarrollo, kind: 'hours', days: [1, 2, 3, 4, 5, 6, 7], month_day: undefined, hour: 2, minute: 0, every_hours: 1, until_hour: 5,
    });
    expect(await tool.current!(ctxWith(null).ctx, { agent_id: desarrollo })).toEqual({ agent_id: desarrollo, kind: 'none' });
    expect(await tool.current!(ctxWith('*/5 * * * *').ctx, { agent_id: desarrollo })).toBeNull();
  });

  it('refuses a chat agent and a timetable that does not hold, before any card', async () => {
    const { ctx, calls } = ctxWith();
    await expect(tool.describe!(ctx, { ...everyTwoHours, agent_id: comercial })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.describe!(ctx, { ...everyTwoHours, until_hour: 9 })).rejects.toThrow('Entre las dos horas no cabe una segunda vez');
    await expect(tool.run(ctx, { agent_id: desarrollo, kind: 'weekly', hour: 9 })).rejects.toBeInstanceOf(SettingError);
    expect(calls).toEqual([]);
  });

  it('is told in settings_read, with its words', async () => {
    const { ctx } = ctxWith('0 8-20/2 * * 1,2,3,4,5');
    const read = SETTING_TOOLS.find((t) => t.name === 'settings_read')!;
    const q = { select: () => q, eq: () => q, order: () => q, then: answers(() => ({ data: rows('0 8-20/2 * * 1,2,3,4,5'), error: null })), maybeSingle: async () => ({ data: { name: 'O', kind: 'company', logo_path: null }, error: null }) };
    const client = { from: () => q, rpc: () => ({ then: answers(() => ({ data: [], error: null })) }) } as unknown as SupabaseClient;
    const { agents } = JSON.parse(await read.run({ ...ctx, client }, {}));
    expect(agents[1].schedule).toEqual({ cron: '0 8-20/2 * * 1,2,3,4,5', timezone: 'Europe/Madrid', words: 'Cada 2 horas, de 8:00 a 20:00, de lunes a viernes' });
    expect(read.description).toMatch(/settings_agent_schedule/);
  });
});

describe('an agent\'s avisos (agent-pings.md, «Avisos»)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const redes = '20000000-0000-0000-0000-000000000002';
  const aviso = '50000000-0000-0000-0000-000000000001';
  const agentRows = [
    { id: main, org_id: 'o', name: 'Secretaría', ghost: 'secretaria', is_main: true, department: 'direccion', member_default: 'talk', runner: 'chat', accounts: null, created_at: '', reports_to: 'u' },
    { id: redes, org_id: 'o', name: 'Redes', ghost: 'redes', is_main: false, department: 'marketing', member_default: 'talk', runner: 'chat', accounts: null, created_at: '', reports_to: 'u' },
  ];
  const avisoRows = [{ id: aviso, org_id: 'o', agent_id: redes, key: 'reel-publicado', label: 'Reel publicado', created_by: 'u' }];
  function client(calls: Array<[string, unknown]>, mutes: unknown[] = []) {
    const rows: Record<string, unknown[]> = { agents: agentRows, push_mutes: mutes, push_follows: [], agent_avisos: avisoRows };
    const query = (t: string) => {
      const filters: Array<[string, unknown]> = [];
      const result = () => ({ data: (rows[t] ?? []).filter((r) => filters.every(([k, v]) => (r as Record<string, unknown>)[k] === v)), error: null });
      const q = {
        select: () => (t === 'push_mutes' || t === 'push_follows' ? Promise.resolve(result()) : q),
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        order: () => (t === 'agent_avisos' ? Promise.resolve(result()) : q),
        then: answers(() => result()),
        maybeSingle: async () => ({ data: null, error: null }),
        in: () => ({ eq: async () => ({ data: [], error: null }) }),
      };
      return q;
    };
    return {
      from: (t: string) => query(t),
      rpc: async (fn: string, args: Record<string, unknown>) => (calls.push([fn, args]), { data: null, error: null }),
    } as unknown as SupabaseClient;
  }
  const create = SETTING_TOOLS.find((t) => t.name === 'settings_create_aviso')!;
  const remove = SETTING_TOOLS.find((t) => t.name === 'settings_delete_aviso')!;
  const readAvisos = SETTING_TOOLS.find((t) => t.name === 'settings_read_avisos')!;
  const notifications = SETTING_TOOLS.find((t) => t.name === 'settings_notifications')!;
  const readNotifications = SETTING_TOOLS.find((t) => t.name === 'settings_read_notifications')!;

  it('is a setting every agent proposes for itself, through the functions the screen calls', () => {
    expect(DATABASE_FUNCTIONS.create_agent_aviso).toEqual({ reach: 'agent', tool: 'settings_create_aviso' });
    expect(DATABASE_FUNCTIONS.delete_agent_aviso).toEqual({ reach: 'agent', tool: 'settings_delete_aviso' });
    expect(DATABASE_FUNCTIONS.set_aviso_switch).toEqual({ reach: 'agent', tool: 'settings_notifications' });
  });

  it('proposes an aviso the asker approves, and makes it as them', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx: SettingsContext = { client: client(calls), orgId: 'o', agentId: redes, userId: 'u', onlySelf: true };
    const input = { agent_id: redes, key: 'Historia-subida', label: 'Historia subida' };
    expect(await create.describe!(ctx, input)).toMatchObject({ label: 'Aviso de Redes: «Historia subida»', decider: 'requester' });
    expect(calls).toEqual([]);
    expect(await create.run(ctx, input)).toMatch(/<aviso>historia-subida<\/aviso>/);
    expect(calls).toEqual([['create_agent_aviso', { target_agent: redes, aviso_key: 'historia-subida', aviso_label: 'Historia subida' }]]);
  });

  it('refuses an aviso nobody asked for, another agent\'s, a key it has, or a key that is not one', async () => {
    const calls: Array<[string, unknown]> = [];
    const self: SettingsContext = { client: client(calls), orgId: 'o', agentId: redes, userId: 'u', onlySelf: true };
    await expect(create.describe!({ ...self, userId: undefined }, { agent_id: redes, key: 'x', label: 'X' })).rejects.toThrow(/lo pide una persona/);
    await expect(create.describe!(self, { agent_id: main, key: 'x', label: 'X' })).rejects.toThrow(/avisos tuyos/);
    await expect(create.describe!(self, { agent_id: redes, key: 'reel-publicado', label: 'Otro' })).rejects.toThrow(/ya tiene un aviso con esa clave/);
    await expect(create.describe!(self, { agent_id: redes, key: 'reel publicado', label: 'X' })).rejects.toBeInstanceOf(SettingError);
    await expect(create.describe!(self, { agent_id: redes, key: 'x', label: 'y'.repeat(61) })).rejects.toBeInstanceOf(SettingError);
    expect(calls).toEqual([]);
  });

  it('lets the main agent propose one for another agent', async () => {
    const calls: Array<[string, unknown]> = [];
    await create.run({ client: client(calls), orgId: 'o', agentId: main, userId: 'u' }, { agent_id: redes, key: 'historia', label: 'Historia' });
    expect(calls).toEqual([['create_agent_aviso', { target_agent: redes, aviso_key: 'historia', aviso_label: 'Historia' }]]);
  });

  it('deletes one: its creator approves, anyone else asks an owner', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx: SettingsContext = { client: client(calls), orgId: 'o', agentId: redes, userId: 'u', onlySelf: true };
    expect((await remove.describe!(ctx, { aviso_id: aviso })).decider).toBe('requester');
    expect((await remove.describe!({ ...ctx, userId: 'other' }, { aviso_id: aviso })).decider).toBe('owner');
    await expect(remove.describe!({ ...ctx, agentId: main }, { aviso_id: aviso })).rejects.toThrow(/ningún aviso/);
    await remove.run(ctx, { aviso_id: aviso });
    expect(calls).toEqual([['delete_agent_aviso', { target_aviso: aviso }]]);
  });

  it('reads an agent\'s avisos with their ids and keys', async () => {
    const ctx: SettingsContext = { client: client([]), orgId: 'o', agentId: redes, userId: 'u', onlySelf: true };
    expect(JSON.parse(await readAvisos.run(ctx, { agent_id: redes }))).toEqual([{ aviso_id: aviso, key: 'reel-publicado', label: 'Reel publicado' }]);
  });

  it('switches one off for the asker, who approves it, and reads it back off', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx: SettingsContext = { client: client(calls), orgId: 'o', agentId: main, userId: 'u' };
    const input = { avisos: [{ aviso_id: aviso, on: false }] };
    expect(await notifications.describe!(ctx, input)).toMatchObject({
      preview: 'Ahora: Redes, «Reel publicado»: sí\nDespués: Redes, «Reel publicado»: no',
      decider: 'requester',
    });
    expect(await notifications.current!(ctx, input)).toEqual({ avisos: [{ aviso_id: aviso, on: true }] });
    await notifications.run(ctx, input);
    expect(calls).toEqual([['set_aviso_switch', { target_aviso: aviso, turn_on: false }]]);
    await expect(notifications.describe!(ctx, { avisos: [{ aviso_id: '50000000-0000-0000-0000-000000000099', on: false }] })).rejects.toThrow(/no está entre/);

    const off: SettingsContext = { ...ctx, client: client([], [{ org_id: 'o', agent_id: redes, kind: 'aviso', until: null, aviso_id: aviso }]) };
    const agents = (JSON.parse(await readNotifications.run(off, {})) as { agents: Array<{ avisos: unknown[]; reply: boolean }> }).agents;
    expect(agents[1]).toMatchObject({ reply: true, avisos: [{ aviso_id: aviso, label: 'Reel publicado', on: false }] });
  });
});

describe('settings_questions_a_day (company-runs-between-answers.md, slice 3)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_questions_a_day')!;
  const read = SETTING_TOOLS.find((t) => t.name === 'settings_read_notifications')!;
  function contextOf(on: boolean, prefs: unknown = null, calls: Array<[string, unknown]> = []): SettingsContext {
    const client = {
      from: (t: string) => {
        const none = Promise.resolve({ data: [], error: null });
        const q = {
          select: () => (t === 'push_mutes' || t === 'push_follows' ? none : q),
          eq: () => q,
          order: () => none,
          maybeSingle: async () => ({ data: prefs, error: null }),
          in: () => ({ eq: async () => ({ data: on ? [{ id: 'o' }] : [], error: null }) }),
        };
        return q;
      },
      rpc: async (fn: string, args: Record<string, unknown>) => (calls.push([fn, args]), { data: null, error: null }),
    } as unknown as SupabaseClient;
    return { client, orgId: 'o', agentId: main, userId: 'u' };
  }

  it('is each person\'s: five unless they chose, changed as them, and undone to what it was', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx = contextOf(true, null, calls);
    expect(await tool.describe!(ctx, { questions_a_day: 3 })).toEqual({ label: 'Cambiar cuántas preguntas te llegan al día', preview: 'Ahora: 5\nDespués: 3', decider: 'requester' });
    expect(await tool.current!(contextOf(true, { questions_a_day: 8 }), { questions_a_day: 3 })).toEqual({ questions_a_day: 8 });
    expect(calls).toEqual([]);
    await tool.run(ctx, { questions_a_day: 3 });
    expect(calls).toEqual([['set_questions_a_day', { a_day: 3 }]]);
  });

  it('refuses a number that is not one, a turn nobody asked for, another agent, and an organisation without the limit', async () => {
    for (const n of [0, 21, 2.5, '3', undefined]) await expect(tool.describe!(contextOf(true), { questions_a_day: n }), String(n)).rejects.toThrow(/de 1 a 20/);
    await expect(tool.describe!({ ...contextOf(true), userId: undefined }, { questions_a_day: 3 })).rejects.toThrow(/cada persona/);
    await expect(tool.run({ ...contextOf(true), onlySelf: true }, { questions_a_day: 3 })).rejects.toBeInstanceOf(SettingError);
    await expect(tool.run(contextOf(false), { questions_a_day: 3 })).rejects.toThrow(/no hay un límite/);
  });

  it('is read only where the organisation has the limit', async () => {
    expect(JSON.parse(await read.run(contextOf(true, { questions_a_day: 8 }), {}))).toMatchObject({ questions_a_day: 8 });
    expect(JSON.parse(await read.run(contextOf(false, { questions_a_day: 8 }), {}))).not.toHaveProperty('questions_a_day');
  });
});

describe('settings_show_growth (direccion-goes-after-you.md, decision 8)', () => {
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_show_growth')!;
  function contextOf(shown: boolean, calls: Array<[string, unknown]> = []): SettingsContext {
    const client = {
      rpc: (fn: string, args: unknown) => {
        if (fn === 'space_growth') return { single: async () => ({ data: { notes: 0, accounts: 0, ways: 0, agents: 0, routines: 0, rules: 0, shown }, error: null }) };
        calls.push([fn, args]);
        return Promise.resolve({ data: null, error: null });
      },
    } as unknown as SettingsContext['client'];
    return { client, orgId: 'o', agentId: '20000000-0000-0000-0000-000000000001', userId: 'u' };
  }

  it('is approved by who asked, changed as them, and undone to what it was', async () => {
    const calls: Array<[string, unknown]> = [];
    const ctx = contextOf(true, calls);
    expect(await tool.describe!(ctx, { shown: false })).toEqual({ label: 'Dejar de mostrarte mi nivel', preview: 'Ahora: se ve\nDespués: no se ve', decider: 'requester' });
    expect(await tool.current!(ctx, { shown: false })).toEqual({ shown: true });
    expect(calls).toEqual([]);
    await tool.run(ctx, { shown: false });
    expect(calls).toEqual([['show_growth', { shown: false }]]);
  });

  it('refuses anything but yes or no, a turn nobody asked for, and another agent', async () => {
    await expect(tool.describe!(contextOf(true), { shown: 'no' })).rejects.toThrow(/true o false/);
    await expect(tool.describe!({ ...contextOf(true), userId: undefined }, { shown: false })).rejects.toThrow(/cada persona/);
    await expect(tool.run({ ...contextOf(true), onlySelf: true }, { shown: false })).rejects.toBeInstanceOf(SettingError);
  });
});

describe('Google Cloud, by asking (customer-cloud-access.md, decision 8)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const seo = '20000000-0000-0000-0000-000000000002';
  const correo = '20000000-0000-0000-0000-000000000003';
  const agent = (id: string, name: string, google_access: string) => ({ id, org_id: 'o', name, ghost: 'base', is_main: id === main, department: 'finanzas', member_default: 'read', runner: 'ghostaff', accounts: null, google_access, created_at: '' });
  const tool = (name: string) => SETTING_TOOLS.find((t) => t.name === name)!;
  function setup() {
    const tables: Record<string, unknown[]> = {
      agents: [agent(main, 'Dirección', 'shared'), agent(seo, 'SEO', 'shared'), agent(correo, 'Correo', 'off')],
      google_settings: [{ project: 'ordago-prod' }],
      google_resources: [{ id: 'r1', agent_id: seo, resource: 'ordago-prod.bi', needs: 'read', why: 'Las visitas', added_by: null, access: 'none', checked_at: null }],
    };
    const calls: unknown[][] = [];
    const client = {
      from: (t: string) => {
        const data = tables[t] ?? [];
        const q = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: data[0] ?? null, error: null }), then: answers(() => ({ data, error: null })) };
        return q;
      },
      rpc: async (fn: string, args: unknown) => (calls.push([fn, args]), { data: null, error: null }),
    } as unknown as SettingsContext['client'];
    return { ctx: { client, orgId: 'o', agentId: main, userId: 'u' } as SettingsContext, calls };
  }

  it('reads what each agent needs and what Google said', async () => {
    expect(JSON.parse(await tool('settings_read_google').run(setup().ctx, {}))).toEqual({
      project: 'ordago-prod',
      resources: [{ resource: 'ordago-prod.bi', needs: 'read', agent_id: seo, why: 'Las visitas', found: 'Sin acceso', checked_at: null }],
    });
  });

  it('notes what an agent needs, says it still has to be granted, and undoes it', async () => {
    const { ctx, calls } = setup();
    const t = tool('settings_google_resource');
    const input = { resource: 'ordago-prod:bi', needs: 'write', agent_id: seo };
    expect(await t.describe!(ctx, input)).toEqual({ label: 'Apuntar un acceso de Google Cloud de SEO', preview: 'Ahora: SEO: leer en ordago-prod.bi\nDespués: SEO: leer y escribir en ordago-prod.bi' });
    expect(await t.current!(ctx, input)).toEqual({ resource: 'ordago-prod.bi', needs: 'read', agent_id: seo, why: 'Las visitas', needed: true });
    expect(await t.current!(ctx, { resource: 'gs://fotos', needs: 'read', agent_id: seo })).toMatchObject({ needed: false });
    expect(await t.run(ctx, input)).toContain('Falta concederlo');
    await t.run(ctx, { ...input, needed: false });
    expect(calls).toEqual([
      ['add_google_resource', { target_org: 'o', resource: 'ordago-prod.bi', needs: 'write', target_agent: seo }],
      ['remove_google_resource', { target_resource: 'r1' }],
    ]);
  });

  it('refuses what is no resource, reading a whole project, and an agent without Google Cloud', async () => {
    const { ctx } = setup();
    const t = tool('settings_google_resource');
    await expect(t.describe!(ctx, { resource: 'https://x.com', needs: 'read' })).rejects.toThrow(/resource es/);
    await expect(t.describe!(ctx, { resource: 'ordago-prod', needs: 'read' })).rejects.toThrow(/needs es/);
    await expect(t.describe!(ctx, { resource: 'ordago-prod.bi', needs: 'read', agent_id: correo })).rejects.toThrow(/no tiene Google Cloud/);
  });

  it('changes the project queries run in', async () => {
    const { ctx, calls } = setup();
    const t = tool('settings_google_project');
    expect((await t.describe!(ctx, { project: 'otro-proyecto' })).preview).toBe('Ahora: ordago-prod\nDespués: otro-proyecto');
    await t.run(ctx, { project: null });
    expect(calls).toEqual([['set_google_project', { target_org: 'o', google_project: null }]]);
    await expect(t.describe!(ctx, { project: 'No Vale' })).rejects.toThrow(/id de un proyecto/);
  });
});

describe('settings_end_agent_rule (company-runs-between-answers.md, slice 2)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const dev = '20000000-0000-0000-0000-000000000002';
  const ruleId = '50000000-0000-0000-0000-000000000001';
  const tool = SETTING_TOOLS.find((t) => t.name === 'settings_end_agent_rule')!;
  const harness = (signed = 'Añade pruebas sin preguntar.') => {
    const calls: unknown[][] = [];
    const row = { id: dev, org_id: 'o', name: 'Desarrollo', ghost: 'base', is_main: false, department: 'producto', member_default: 'read', runner: 'ghostaff', description: null, schedule: null, accounts: null, repos: [], secrets: {}, created_at: '' };
    const query = { select: () => query, eq: () => query, order: () => query, then: answers(() => ({ data: [row], error: null })) };
    const client = {
      from: () => query,
      rpc: async (fn: string, args: unknown) => {
        if (fn === 'agent_rules_in_force') return { data: [{ decision_id: ruleId, agent_id: dev, rule: 'tests', signed_text: signed, signed_by_name: 'Ana', signed_at: '2026-12-29T10:00:00Z' }], error: null };
        calls.push([fn, args]);
        return { data: null, error: null };
      },
    } as unknown as SupabaseClient;
    return { ctx: { client, orgId: 'o', agentId: main } as SettingsContext, calls };
  };

  it('shows the owner the rule as it was signed, and ends that one', async () => {
    const { ctx, calls } = harness();
    expect(await tool.describe!(ctx, { rule_id: ruleId })).toEqual({ label: 'Quitar una regla de Desarrollo', preview: 'Añade pruebas sin preguntar.\nLa firmó: Ana\nDespués: vuelve a preguntar antes' });
    expect(calls).toEqual([]);
    await tool.run(ctx, { rule_id: ruleId });
    expect(calls).toEqual([['end_agent_rule', { target_decision: ruleId }]]);
  });

  it('a long one is cut on the card and whole once opened', async () => {
    const long = `Añade ${'pruebas '.repeat(100)}siempre.`;
    const shown = await tool.describe!(harness(long).ctx, { rule_id: ruleId });
    expect(shown.preview).not.toContain('siempre.');
    expect(shown.full).toContain(long);
  });

  it('refuses one that is not in force', async () => {
    await expect(tool.describe!(harness().ctx, { rule_id: '50000000-0000-0000-0000-000000000009' })).rejects.toThrow(/no está en vigor/);
  });
});

describe('changing what an agent is, by asking (agent-builder.md, slice 4)', () => {
  const main = '20000000-0000-0000-0000-000000000001';
  const cobros = '20000000-0000-0000-0000-000000000002';
  const job = '20000000-0000-0000-0000-000000000003';
  const BEFORE = 'Lees las facturas.\nAvisas a Ana.';
  const row = (over: Record<string, unknown>) => ({ org_id: 'o', ghost: 'base', is_main: false, department: 'finanzas', member_default: 'talk', runner: 'chat', accounts: null, description: 'Lleva los cobros', created_at: '', ...over });

  /** The team, with the instructions as they are when read: `tasks` may change between proposing and approving. */
  function setup(tasks: Record<string, string | null> = { [cobros]: BEFORE, [main]: null }) {
    const calls: Array<[string, unknown]> = [];
    const rows = [row({ id: main, name: 'Dirección', is_main: true, department: 'direccion' }), row({ id: cobros, name: 'Cobros' }), row({ id: job, name: 'Antiguo', runner: 'ordago_job' })];
    const query = (id?: string) => ({
      select: () => query(id),
      eq: (col: string, v: string) => query(col === 'id' ? v : id),
      order: () => query(id),
      then: answers(() => ({ data: rows, error: null })),
      maybeSingle: async () => ({ data: { task: tasks[id!] ?? null }, error: null }),
    });
    const client = { from: () => query(), rpc: async (fn: string, args: unknown) => (calls.push([fn, args]), { error: null }) } as unknown as SupabaseClient;
    return { calls, tasks, asMain: { client, orgId: 'o', agentId: main } as SettingsContext, asCobros: { client, orgId: 'o', agentId: cobros, onlySelf: true } as SettingsContext };
  }
  const read = SETTING_TOOLS.find((t) => t.name === 'settings_read_agent')!;
  const update = SETTING_TOOLS.find((t) => t.name === 'settings_update_agent')!;
  const rewrite = { agent_id: cobros, instructions: 'Lees las facturas.\nAvisas a Bea.', instructions_version: instructionsVersion(BEFORE) };

  it('reads the instructions in full, with the version a change is written against', async () => {
    const { asMain, asCobros } = setup();
    const seen = JSON.parse(await read.run(asMain, { agent_id: cobros }));
    expect(seen).toMatchObject({ id: cobros, name: 'Cobros', instructions: BEFORE, instructions_version: instructionsVersion(BEFORE) });
    expect(JSON.parse(await read.run(asCobros, {}))).toEqual(seen);
  });

  it('shows the owner the lines that change, and the whole new text when opened', async () => {
    const { asMain, calls } = setup();
    const card = await update.describe!(asMain, rewrite);
    expect(card.label).toBe('Cambiar las instrucciones de Cobros');
    expect(card.preview).toBe('Instrucciones:\n− Avisas a Ana.\n+ Avisas a Bea.');
    expect(card.full).toContain(rewrite.instructions);
    expect(calls).toEqual([]);
    await update.run(asMain, rewrite);
    expect(calls).toEqual([['update_agent', { target_agent: cobros, patch: { task: rewrite.instructions } }]]);
  });

  it('refuses to write over instructions that changed after it was proposed', async () => {
    const { asMain, calls, tasks } = setup();
    await update.describe!(asMain, rewrite);
    tasks[cobros] = `${BEFORE}\nNunca pagas nada.`;
    await expect(update.run(asMain, rewrite)).rejects.toThrow('han cambiado desde esta propuesta');
    expect(calls).toEqual([]);
  });

  it('needs the instructions read before it proposes others', async () => {
    const { asMain } = setup();
    await expect(update.describe!(asMain, { agent_id: cobros, instructions: 'Otra cosa' })).rejects.toBeInstanceOf(SettingError);
  });

  it('lets an agent propose changing itself, and no other', async () => {
    const { asCobros } = setup();
    expect((await update.describe!(asCobros, { name: 'Facturas' })).preview).toBe('Nombre: Cobros → Facturas');
    await expect(update.describe!(asCobros, { agent_id: main, instructions: 'x', instructions_version: 'none' })).rejects.toBeInstanceOf(SettingError);
    await expect(read.run(asCobros, { agent_id: main })).rejects.toBeInstanceOf(SettingError);
  });

  it('keeps the main agent’s name and an old job’s definition out of reach, and proposes nothing that changes nothing', async () => {
    const { asMain } = setup();
    await expect(update.describe!(asMain, { name: 'Jefa' })).rejects.toBeInstanceOf(SettingError);
    await expect(update.describe!(asMain, { agent_id: job, name: 'Nuevo' })).rejects.toBeInstanceOf(SettingError);
    await expect(update.describe!(asMain, { agent_id: cobros })).rejects.toBeInstanceOf(SettingError);
    await expect(update.describe!(asMain, { agent_id: cobros, name: 'Cobros' })).rejects.toThrow('no cambia nada');
  });

  it('keeps what was there for «Deshacer», which runs without a version', async () => {
    const { asMain, calls } = setup();
    const before = await update.current!(asMain, { ...rewrite, description: null });
    expect(before).toEqual({ agent_id: cobros, description: 'Lleva los cobros', instructions: BEFORE });
    await update.run(asMain, before!);
    expect(calls).toEqual([['update_agent', { target_agent: cobros, patch: { description: 'Lleva los cobros', task: BEFORE } }]]);
    // An agent's first instructions have nothing to go back to.
    expect(await update.current!(asMain, { instructions: 'Contestas corto.' })).toBeNull();
  });
});
