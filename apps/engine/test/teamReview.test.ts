import { describe, expect, it } from 'vitest';
import { AGENT_OR_SKILL } from '@ghostaff/shared';
import { type AgentHealth, type AgentShape, againstItsAgent, creditFrom, dutyLine, type PastProposal, proposalRefusal, reviewHeld, shapeFrom, type TeamReport, unearnedRaise, worthADailyTurn } from '../src/teamReview';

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
  withoutWork: null,
  decisionsWaiting: 0,
  oldestWaitingDays: null,
  earned: [],
  widgets: { count: 3, updatedAt: '2026-12-11T07:00:00Z', proposing: false, unstyled: false },
  widgetsNeed: null,
};
const report = (agents: AgentHealth[], ai: TeamReport['aiAccounts'] = [{ name: 'Claude', status: 'ok', why: null, limits: null }], proposals: PastProposal[] = []): TeamReport => ({ agents, strays: [], aiAccounts: ai, proposals, credit: { weeks: [], agents: [] }, knowledge: { listed: true, unanswered: [] } });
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
  it('but not when Dirección alone still has its list of what to know to make or feed (agent-memory.md decision 18)', () => {
    expect(reviewHeld('team_weekly', { ...report([dir]), knowledge: { listed: false, unanswered: [] } })).toBeNull();
    expect(reviewHeld('team_weekly', { ...report([dir]), knowledge: { listed: true, unanswered: [{ at: '2026-12-15T10:00:00Z', agent: 'Dirección', missing: 'Cómo facturáis' }] } })).toBeNull();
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

  it('knows a decision it asked by its class and question, however it is written; one it withdrew is not a no', () => {
    const asked = { tipo: 'forma-del-equipo', pregunta: '¿Juntamos Correo con Dirección?' };
    const no = proposal({ tool: 'pedir_decision', input: asked, status: 'rejected', createdAt: '2026-11-01T08:30:00Z' });
    expect(proposalRefusal([no], 'pedir_decision', { tipo: 'Forma del equipo', pregunta: '¿juntamos correo con direccion?', contexto: 'otro' }, now)).toMatch(/rechazaron/);
    expect(proposalRefusal([no], 'pedir_decision', { tipo: 'forma-del-equipo', pregunta: '¿Separamos Redes?' }, now)).toBeNull();
    expect(proposalRefusal([{ ...no, status: 'withdrawn' }], 'pedir_decision', { ...asked }, now)).toBeNull();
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

  it('has the weekly review, and only it, name an agent left without work, its reason beside what it left', () => {
    const short = { ownRuns: 17, foundNothing: 15, reasons: { no_approved_work: 14, all_done: 1 }, contradicted: 1, left: { code: 1, filesOnly: 2, decisions: 0, told: 2 } };
    const weekly = dutyLine('team_weekly', 'x', report([{ ...quiet, withoutWork: short }]), '12/12', 'SIN NOVEDAD');
    expect(weekly).toContain('nómbralo siempre');
    expect(weekly).toContain('es lo que dice el propio agente, no algo comprobado');
    expect(weekly).toContain(
      '"left_without_work":{"own_runs":17,"found_nothing":15,"reasons":{"no_approved_work":14,"all_done":1},"contradicted":1,"left":{"code":1,"record_files_only":2,"decisions":0,"messages":2}}',
    );
    expect(dutyLine('team_daily', 'x', report([{ ...quiet, withoutWork: short }]), '12/12', 'SIN NOVEDAD')).not.toContain('left_without_work');
    expect(dutyLine('team_weekly', 'x', report([quiet]), '12/12', 'SIN NOVEDAD')).not.toContain('left_without_work');
  });

  it('gives the weekly review, and only it, the list to keep and what the record did not hold', () => {
    const gaps = { ...report([quiet]), knowledge: { listed: false, unanswered: [{ at: '2026-12-15T10:00:00Z', agent: 'Finanzas', missing: 'Cómo facturáis' }] } };
    const weekly = dutyLine('team_weekly', 'x', gaps, '12/12', 'SIN NOVEDAD');
    expect(weekly).toContain('guardar_claves');
    expect(weekly).toContain('"knowledge":{"listed":false,"unanswered":[{"asked_on":"2026-12-15","agent":"Finanzas","missing":"Cómo facturáis"}]}');
    const daily = dutyLine('team_daily', 'x', gaps, '12/12', 'SIN NOVEDAD');
    expect(daily).not.toContain('guardar_claves');
    expect(daily).not.toContain('"knowledge"');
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

  it('leaves the team’s shape to the monthly look, which has the rule for how granular agents should be', () => {
    const weekly = dutyLine('team_weekly', 'x', report([quiet]), '12/12', 'SIN NOVEDAD');
    expect(weekly).not.toContain(AGENT_OR_SKILL);
    expect(weekly).toContain('es de tu repaso mensual');
    expect(dutyLine('team_shape', 'x', report([quiet]), '12/12', 'SIN NOVEDAD')).toContain(AGENT_OR_SKILL);
  });

  it('sends what has a tool through it, and only what has none as a decision (rule 6)', () => {
    const line = dutyLine('team_shape', 'x', report([quiet]), '12/12', 'SIN NOVEDAD');
    expect(line).toContain('quitar un agente con settings_remove_agent');
    expect(line).toContain('el agente nuevo de una separación con settings_create_agent');
    expect(line).toContain('Lo que no tiene herramienta (juntar dos en uno, reescribir la descripción o las instrucciones de uno) como una sola decisión');
    expect(line).not.toContain('Lo que no sea configuración, dilo en el mensaje');
  });
});

describe('the monthly look at the team’s shape (agents-under-agents.md, decision 12)', () => {
  const shaped: AgentShape = {
    id: 'a1',
    name: 'Correo',
    description: 'Lee los buzones.',
    instructions: { start: 'Lee cada día los buzones', length: 4200 },
    keys: ['CORREO_PASSWORD'],
    accounts: null,
    google: 'off',
    timetable: 'Cada día, 9:00',
    routines: [{ title: 'Resumen', when: 'Los lunes a las 9:00', paused: false }],
    answersTo: { agent: 'Dirección' },
    helpers: [],
    runs: 29,
    useful: 4,
    decisions: { asked: 3, answered: 2, against: 1 },
  };

  it('takes no turn for a team that is only Dirección', () => {
    expect(reviewHeld('team_shape', report([quiet]))).toBe('no_team');
    expect(reviewHeld('team_shape', report([quiet, { ...quiet, id: 'a2' }]))).toBeNull();
  });

  it('reads each agent’s job, instructions, reach, timetables, whom it answers to and what came of its work and questions', () => {
    const line = dutyLine('team_shape', 'Mira la forma del equipo.', { ...report([quiet, { ...quiet, id: 'a2' }]), shape: [shaped] }, '1/1', 'SIN NOVEDAD');
    expect(line).toContain('Es tu repaso mensual de la forma del equipo');
    expect(line).toContain('settings_agent_reports_to con boss_agent_id');
    expect(line).toContain('pedir_decision');
    expect(line).toContain(
      '"shape":[{"id":"a1","name":"Correo","description":"Lee los buzones.","instructions":{"start":"Lee cada día los buzones","characters":4200},"keys":["CORREO_PASSWORD"],"accounts":"todas","google":"off","timetable":"Cada día, 9:00","scheduled_tasks":[{"title":"Resumen","when":"Los lunes a las 9:00","paused":false}],"answers_to":{"agent":"Dirección"},"helpers":[],"runs_30d":{"total":29,"left_something":4},"decisions_30d":{"asked":3,"answered":2,"against_its_recommendation":1}}]',
    );
    // Only the monthly look reads it, and it leaves the weekly's credit and widgets to the weekly.
    expect(dutyLine('team_weekly', 'x', { ...report([quiet]), shape: [shaped] }, '1/1', 'SIN NOVEDAD')).not.toContain('"shape"');
    expect(line).not.toContain('"credit"');
    expect(line).not.toContain('widgets_need');
  });

  it('counts a decision against its agent when people said no, picked another option or answered in their words', () => {
    const d = { agent_id: 'a1', answer: 'ok', answer_option: 'a', recommended_option: 'a', answer_note: null, answer_text: null };
    expect(againstItsAgent(d)).toBe(false);
    expect(againstItsAgent({ ...d, answer: null })).toBe(false);
    expect(againstItsAgent({ ...d, answer: 'no' })).toBe(true);
    expect(againstItsAgent({ ...d, answer: 'nota' })).toBe(true);
    expect(againstItsAgent({ ...d, answer_option: 'b' })).toBe(true);
    expect(againstItsAgent({ ...d, answer_note: '  ' })).toBe(false);
    expect(againstItsAgent({ ...d, answer_text: 'mejor el jueves' })).toBe(true);
    expect(againstItsAgent({ ...d, answer_option: null, recommended_option: null })).toBe(false);
  });

  it('shows only the agents every member sees, helpers and bosses included', () => {
    const row = (id: string, name: string, over: Record<string, unknown> = {}) => ({
      id, name, description: null, task: null, secrets: null, accounts: null, google_access: null, schedule: null, reports_to: null, reports_to_agent: null, ...over,
    });
    const agents = [
      row('d', 'Dirección', { reports_to: 'u1', task: 'x'.repeat(2000), secrets: { META_TOKEN: 'meta', GMAIL: 'correo', GMAIL_2: 'correo' } }),
      row('c', 'Correo', { reports_to_agent: 'd' }),
      row('h', 'Oculto', { reports_to_agent: 'd' }),
      row('s', 'Suelto', { reports_to_agent: 'h' }),
    ];
    const seen = new Set(['d', 'c', 's']);
    const shape = shapeFrom(agents, seen, new Map([['u1', 'Ana']]), [], [{ agent_id: 'c', runs: 5, useful: 2 }], [
      { agent_id: 'c', answer: 'no', answer_option: null, recommended_option: null, answer_note: null, answer_text: null },
      { agent_id: 'c', answer: null, answer_option: null, recommended_option: null, answer_note: null, answer_text: null },
    ]);
    expect(shape.map((a) => a.name)).toEqual(['Dirección', 'Correo', 'Suelto']);
    const [dir, correo, suelto] = shape;
    expect(dir).toMatchObject({ answersTo: { person: 'Ana' }, helpers: ['Correo'], keys: ['correo', 'meta'], instructions: { length: 2000 } });
    expect(dir!.instructions!.start).toHaveLength(1500);
    expect(correo).toMatchObject({ answersTo: { agent: 'Dirección' }, runs: 5, useful: 2, decisions: { asked: 2, answered: 1, against: 1 } });
    expect(suelto!.answersTo).toEqual({ agent: 'otro agente' });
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
