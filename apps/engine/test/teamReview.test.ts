import { describe, expect, it } from 'vitest';
import { type AgentHealth, dutyLine, type PastProposal, proposalRefusal, type TeamReport, worthADailyTurn } from '../src/teamReview';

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
  idle: false,
  decisionsWaiting: 0,
  oldestWaitingDays: null,
};
const report = (agents: AgentHealth[], ai: TeamReport['aiAccounts'] = [{ name: 'Claude', status: 'ok', why: null, limits: null }], proposals: PastProposal[] = []): TeamReport => ({ agents, aiAccounts: ai, proposals });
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
    expect(worthADailyTurn(report([{ ...quiet, day: { done: 0, failed: 0, skipped: 2 } }]))).toBe(true);
    expect(worthADailyTurn(report([quiet], [{ name: 'Claude', status: 'failing', why: 'refused', limits: null }]))).toBe(true);
  });

  it('leaves what lasts to the weekly review, so it does not repeat it every day', () => {
    expect(worthADailyTurn(report([{ ...quiet, idle: true, answersTo: null, decisionsWaiting: 3, oldestWaitingDays: 9 }]))).toBe(false);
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

  it('gives the weekly review the rule for how granular agents should be', () => {
    expect(dutyLine('team_weekly', 'x', report([quiet]), '12/12', 'SIN NOVEDAD')).toContain('Junta dos cuando leen lo mismo');
  });
});
