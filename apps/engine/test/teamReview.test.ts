import { describe, expect, it } from 'vitest';
import { type AgentHealth, creditFrom, dutyLine, type PastProposal, proposalRefusal, reviewHeld, type TeamReport, unearnedRaise, worthADailyTurn } from '../src/teamReview';

const quiet: AgentHealth = {
  id: 'a1',
  name: 'Redes',
  department: 'marketing',
  runs: 'own_runner',
  timetable: 'Cada día, 8:00',
  answersTo: 'Ana',
  lastRunAt: '2026-12-11T07:00:00Z',
  day: { done: 1, failed: 0, skipped: 0 },
  week: { done: 7, failed: 0, skipped: 0 },
  failures: [],
  skippedWhy: {},
  daySkippedWhy: [],
  idle: false,
  decisionsWaiting: 0,
  oldestWaitingDays: null,
  earned: [],
  widgets: { count: 3, updatedAt: '2026-12-11T07:00:00Z', proposing: false },
  widgetsNeed: null,
};
const report = (agents: AgentHealth[], ai: TeamReport['aiAccounts'] = [{ name: 'Claude', status: 'ok', why: null, limits: null }], proposals: PastProposal[] = []): TeamReport => ({ agents, strays: [], aiAccounts: ai, proposals, credit: { weeks: [], agents: [] } });
const now = new Date('2026-12-12T08:30:00Z');
const proposal = (over: Partial<PastProposal>): PastProposal => ({
  tool: 'settings_agent_reports_to',
  input: { agent_id: 'a1', user_id: 'u1' },
  label: 'Redes responde ante Bea',
  status: 'done',
  createdAt: '2026-12-10T08:30:00Z',
  decidedAt: '2026-12-10T09:00:00Z',
  ...over,
});

describe('the daily review (agent-sheet.md, slice 3)', () => {
  it('costs no turn on a quiet day', () => {
    expect(worthADailyTurn(report([quiet]))).toBe(false);
  });

  it('looks when a run failed or a fire was held back in the last day, or an AI account is not working', () => {
    expect(worthADailyTurn(report([{ ...quiet, day: { done: 0, failed: 1, skipped: 0 } }]))).toBe(true);
    expect(worthADailyTurn(report([{ ...quiet, day: { done: 0, failed: 0, skipped: 1 }, daySkippedWhy: ['daily_cap'] }]))).toBe(true);
    expect(worthADailyTurn(report([quiet], [{ name: 'Claude', status: 'failing', why: 'refused', limits: null }]))).toBe(true);
  });

  it('takes fires held back by design (another run going, the CI busy) as no news', () => {
    expect(worthADailyTurn(report([{ ...quiet, day: { done: 0, failed: 0, skipped: 2 }, daySkippedWhy: ['busy', 'ci_busy'] }]))).toBe(false);
  });

  it('looks when a job of the old system tried to work without its row in Ghostaff (slice 4)', () => {
    expect(worthADailyTurn({ ...report([quiet]), strays: [{ slug: 'releaser', alreadyInGhostaff: false, account: 'ordago-releaser@p.iam.gserviceaccount.com', lastSeenAt: '2026-12-12T06:00:00Z', times: 3 }] })).toBe(true);
  });

  it('leaves what lasts to the weekly review, so it does not repeat it every day', () => {
    expect(worthADailyTurn(report([{ ...quiet, idle: true, answersTo: null, decisionsWaiting: 3, oldestWaitingDays: 9 }]))).toBe(false);
  });
});

describe('when a review takes no turn', () => {
  const dir = { ...quiet, id: 'd', name: 'Dirección' };
  it('with no AI account working, since the turn could not be written', () => {
    expect(reviewHeld('team_weekly', report([dir, quiet], [{ name: 'Claude', status: 'failing', why: null, limits: null }]))).toBe('no_ai_account');
  });
  it('the weekly one, when the team is Dirección alone', () => {
    expect(reviewHeld('team_weekly', report([dir]))).toBe('no_team');
    expect(reviewHeld('team_weekly', report([dir, quiet]))).toBeNull();
  });
  it('the daily one, on a quiet day', () => {
    expect(reviewHeld('team_daily', report([dir, quiet]))).toBe('quiet');
    expect(reviewHeld('team_daily', report([dir, { ...quiet, day: { done: 0, failed: 1, skipped: 0 } }]))).toBeNull();
  });
});

describe('what the reviews may propose', () => {
  it('lets a first proposal through', () => {
    expect(proposalRefusal([], 'settings_agent_reports_to', { agent_id: 'a1', user_id: 'u1' }, now)).toBeNull();
  });

  it('never makes again one said no to, whatever order its fields come in', () => {
    const past = [proposal({ status: 'rejected', createdAt: '2026-11-01T08:30:00Z', decidedAt: '2026-11-02T10:00:00Z' })];
    expect(proposalRefusal(past, 'settings_agent_reports_to', { user_id: 'u1', agent_id: 'a1' }, now)).toMatch(/rechazaron el 2026-11-02/);
  });

  it('but one that changes something else is a new proposal', () => {
    const past = [proposal({ status: 'rejected', createdAt: '2026-11-01T08:30:00Z' })];
    expect(proposalRefusal(past, 'settings_agent_reports_to', { agent_id: 'a1', user_id: 'u2' }, now)).toBeNull();
  });

  it('knows a reworded copy for the same proposal', () => {
    const routine = proposal({ tool: 'settings_update_routine', input: { routine_id: 'r1', title: 'Ventas', instruction: 'A', hour: 9 }, status: 'rejected', createdAt: '2026-11-01T08:30:00Z' });
    expect(proposalRefusal([routine], 'settings_update_routine', { routine_id: 'r1', title: 'Ventas del lunes', instruction: 'B', hour: 10 }, now)).toMatch(/rechazaron/);
    const agent = proposal({ tool: 'settings_create_agent', input: { name: 'Ventas', department: 'marketing' }, status: 'rejected', createdAt: '2026-11-01T08:30:00Z' });
    expect(proposalRefusal([agent], 'settings_create_agent', { name: 'Comercial', department: 'marketing' }, now)).toMatch(/rechazaron/);
    expect(proposalRefusal([agent], 'settings_create_agent', { name: 'Cuentas', department: 'finanzas' }, now)).toBeNull();
  });

  it('takes each kind of thing an agent decides alone for a proposal of its own, whatever the level', () => {
    const past = [proposal({ tool: 'settings_agent_autonomy', input: { agent_id: 'a1', kind: 'tray:piezas', level: 'veto' }, status: 'rejected', createdAt: '2026-11-01T08:30:00Z' })];
    expect(proposalRefusal(past, 'settings_agent_autonomy', { agent_id: 'a1', kind: 'tray:piezas', level: 'alone' }, now)).toMatch(/rechazaron/);
    expect(proposalRefusal(past, 'settings_agent_autonomy', { agent_id: 'a1', kind: 'decision:precio', level: 'veto' }, now)).toBeNull();
  });

  it('raises how much an agent decides alone only by the step its streak earned', () => {
    const agents = [{ ...quiet, earned: [{ kind: 'tray:piezas', title: 'Piezas', level: null, next: 'veto' as const, yes: 'Que salga' }] }];
    const raise = (kind: string, level: string, agent_id = 'a1') => unearnedRaise(agents, 'settings_agent_autonomy', { agent_id, kind, level });
    expect(raise('tray:piezas', 'veto')).toBeNull();
    expect(raise('tray:piezas', 'alone')).toMatch(/solo puedes proponer «veto»/);
    expect(raise('decision:precio', 'veto')).toMatch(/10 OK seguidos/);
    expect(raise('tray:piezas', 'veto', 'a2')).toMatch(/10 OK seguidos/);
    // Less is always allowed.
    expect(raise('decision:precio', 'asks')).toBeNull();
    expect(unearnedRaise(agents, 'settings_remove_agent', { agent_id: 'a1' })).toBeNull();
  });

  it('does not repeat one still waiting', () => {
    expect(proposalRefusal([proposal({ status: 'pending', createdAt: '2026-11-20T08:30:00Z', decidedAt: null })], 'settings_agent_reports_to', { agent_id: 'a1', user_id: 'u1' }, now)).toMatch(/esperando/);
  });

  it('makes at most two a week, between both reviews', () => {
    const week = [proposal({ tool: 'settings_remove_agent', input: { agent_id: 'a2' } }), proposal({ createdAt: '2026-12-08T08:30:00Z' })];
    expect(proposalRefusal(week, 'settings_agent_fills_spare', { agent_id: 'a1', fills: true }, now)).toMatch(/2 propuestas esta semana/);
    const older = [week[0]!, proposal({ createdAt: '2026-12-04T08:30:00Z' })];
    expect(proposalRefusal(older, 'settings_agent_fills_spare', { agent_id: 'a1', fills: true }, now)).toBeNull();
  });
});

describe('what Dirección is told', () => {
  it('gives the daily review how each agent did, what it was asked and how to stay silent', () => {
    const line = dutyLine('team_daily', 'Mira lo que falló.', report([{ ...quiet, failures: [{ at: '2026-12-12T03:00:00Z', said: 'Sin cuenta de Claude' }] }], undefined, [proposal({ status: 'rejected' })]), '12/12 9:30', 'SIN NOVEDAD');
    expect(line).toContain('repaso diario');
    expect(line).toContain('Mira lo que falló.');
    expect(line).toContain('"said":"Sin cuenta de Claude"');
    expect(line).toContain('"recent_proposals":[{"label":"Redes responde ante Bea","status":"rejected"');
    expect(line).toContain('exactamente SIN NOVEDAD');
    expect(line).not.toContain('Junta dos');
  });

  it('names a job of the old system without its row, in both reviews', () => {
    const strays = [{ slug: 'releaser', alreadyInGhostaff: false, account: 'ordago-releaser@p.iam.gserviceaccount.com', lastSeenAt: '2026-12-12T06:00:00Z', times: 3 }];
    for (const duty of ['team_daily', 'team_weekly'] as const) {
      const line = dutyLine(duty, 'x', { ...report([quiet]), strays }, '12/12', 'SIN NOVEDAD');
      expect(line).toContain('"old_system_without_ghostaff":[{"agent":"releaser"');
      expect(line).toContain('nómbralo siempre');
      // One moved to another runner is not to be imported again, only switched off there.
      expect(line).toContain('"already_in_ghostaff":false');
      expect(line).toContain('solo queda apagar su horario en el sistema antiguo: no hay que darlo de alta');
    }
  });

  it('tells the weekly review, and only it, which steps in deciding alone were earned', () => {
    const agent = { ...quiet, earned: [{ kind: 'tray:piezas', title: 'Piezas', level: 'asks' as const, next: 'veto' as const, yes: 'Que salga' }] };
    const weekly = dutyLine('team_weekly', 'x', report([agent]), '12/12', 'SIN NOVEDAD');
    expect(weekly).toContain('"earned_autonomy":[{"kind":"tray:piezas","name":"Piezas","said":"Que salga","level_now":"Me pregunta antes","next_level":"veto","next_level_means":"Lo hace y puedo vetarlo"}]');
    expect(weekly).toContain('las últimas 10 veces');
    expect(dutyLine('team_weekly', 'x', report([quiet]), '12/12', 'SIN NOVEDAD')).not.toContain('"earned_autonomy"');
    expect(dutyLine('team_daily', 'x', report([agent]), '12/12', 'SIN NOVEDAD')).not.toContain('earned_autonomy');
  });

  it('gives the weekly review, and only it, what became of the credit', () => {
    const credit = creditFrom(
      [
        { connection_id: 'c1', resets_at: '2026-12-13T07:00:00+00:00', used: 0.594, read_at: '2026-12-13T04:00:00+00:00' },
        { connection_id: 'c1', resets_at: '2026-12-20T07:00:00+00:00', used: 0.1, read_at: '2026-12-14T07:00:00+00:00' },
        { connection_id: 'gone', resets_at: '2026-12-20T07:00:00+00:00', used: 0.1, read_at: '2026-12-14T07:00:00+00:00' },
      ],
      [
        { agent_id: 'a1', model: 'claude-opus-5-5', input_tokens: 1_000_000, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 },
        { agent_id: 'secreto', model: 'claude-opus-5-5', input_tokens: 500_000, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 },
        { agent_id: null, model: 'claude-opus-5-5', input_tokens: 250_000, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 },
      ],
      [
        { agent_id: 'a1', runs: 9, useful: 2, extra_runs: 4, extra_useful: 1 },
        { agent_id: 'secreto', runs: 1, useful: 1, extra_runs: 0, extra_useful: 0 },
      ],
      { accounts: new Map([['c1', 'Jaime']]), agents: new Map([['a1', 'Redes']]) },
      new Date('2026-12-14T08:00:00Z'),
    );
    const weekly = dutyLine('team_weekly', 'x', { ...report([quiet]), credit }, '14/12', 'SIN NOVEDAD');
    expect(weekly).toContain(
      '"credit":{"weeks":[{"account":"Jaime","resets_at":"2026-12-13T07:00:00.000Z","used_percent":59,"hours_before_reset":3,"over":true},' +
        '{"account":"Jaime","resets_at":"2026-12-20T07:00:00.000Z","used_percent":10,"hours_before_reset":144,"over":false}],' +
        // An agent not every member may see is not named.
        '"agents":[{"name":"Redes","usd":4,"runs":9,"useful":2,"extra_runs":4,"extra_useful":1},{"name":"otros","usd":3,"runs":1,"useful":1,"extra_runs":0,"extra_useful":0}]}',
    );
    expect(weekly).toContain('no propongas trabajo de relleno');
    expect(dutyLine('team_daily', 'x', { ...report([quiet]), credit }, '14/12', 'SIN NOVEDAD')).not.toContain('"credit"');
  });

  it('gives the weekly review the rule for how granular agents should be', () => {
    expect(dutyLine('team_weekly', 'x', report([quiet]), '12/12', 'SIN NOVEDAD')).toContain('Junta dos cuando leen lo mismo');
  });
});

describe('the team’s widgets', () => {
  it('are the weekly review’s, which names what each is missing', () => {
    const r = report([quiet, { ...quiet, id: 'a2', name: 'Legal', widgets: null, widgetsNeed: 'none_yet' }]);
    const weekly = dutyLine('team_weekly', 'x', r, 'hoy', 'SIN NOVEDAD');
    expect(weekly).toContain('"widgets":0,"widgets_updated_on":null,"widgets_need":"none_yet"');
    expect(weekly).toContain('"widgets":3,"widgets_updated_on":"2026-12-11","widgets_need":null');
    expect(dutyLine('team_daily', 'x', r, 'hoy', 'SIN NOVEDAD')).not.toContain('widgets');
    expect(worthADailyTurn(r)).toBe(false);
  });
});
