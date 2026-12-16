import type { Connection } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
import { LimitBars } from '@/components/connections/AiUsage';

// Beta, 2026-11-30: a subscription last read on the 28th, its week renewed on Sunday the 29th at 8:00, showed
// «62 %» and «Se renueva ya», as if it were about to renew rather than renewed already.
describe('a subscription’s limit bars', () => {
  const sunday8 = new Date(2026, 10, 29, 8, 0);
  const connection = (resetsAt: string): Connection => ({
    id: 'c1',
    orgId: 'o',
    kind: 'ai',
    provider: 'claude',
    method: 'subscription',
    hint: 'abcd',
    settings: {},
    status: 'ok',
    statusReason: null,
    checkedAt: '',
    connectedByName: 'Ana',
    updatedAt: '',
    position: 1,
    label: null,
    limits: { sevenDay: { utilization: 0.62, resetsAt, status: 'allowed' }, readAt: new Date(2026, 10, 28, 9, 0).toISOString() },
    lastUsedAt: null, forAgents: true,
    agentId: null,
  });

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 10, 30, 10, 0) });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('a week that renewed since it was read says when it renewed, not its old use', async () => {
    await render(<LimitBars connection={connection(sunday8.toISOString())} />);
    expect(screen.getByText('Se renovó el domingo a las 8:00')).toBeTruthy();
    expect(screen.getByText('Dentro del límite')).toBeTruthy();
    expect(screen.queryByText('62 %')).toBeNull();
    expect(screen.queryByText(/Se renueva/)).toBeNull();
  });

  it('a week still running shows its use and when it renews', async () => {
    await render(<LimitBars connection={connection(new Date(2026, 11, 3, 8, 0).toISOString())} />);
    expect(screen.getByText('62 %')).toBeTruthy();
    expect(screen.getByText('Se renueva el jueves a las 8:00')).toBeTruthy();
  });
});
