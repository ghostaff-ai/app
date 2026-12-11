import type { AgentDraft } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
import { DraftCard } from '@/components/team/DraftCard';

// The card of an agent being created: «every account» never reads as every connected one, since banks and brokers
// are given one by one (personal-finance.md).

const draft = (over: Partial<AgentDraft> = {}): AgentDraft => ({
  id: 'd1',
  orgId: 'o',
  threadId: 't1',
  createdBy: 'u',
  agentId: null,
  name: 'Finanzas',
  ghost: 'base',
  department: null,
  description: null,
  task: 'Mira mis cuentas',
  accounts: null,
  routines: [],
  trial: null,
  status: 'open',
  createdAt: '',
  updatedAt: '',
  ...over,
});

describe('DraftCard', () => {
  it('says «every account» leaves out banks and brokers', async () => {
    await render(<DraftCard draft={draft()} startOpen />);
    expect(screen.getByText('Todas salvo bancos y brokers')).toBeTruthy();
    expect(screen.queryByText('Todas las cuentas conectadas')).toBeNull();
  });

  it('names the accounts of an explicit list, banks included', async () => {
    await render(<DraftCard draft={draft({ accounts: ['banco', 'correo'] })} startOpen />);
    expect(screen.getByText('Banco, Correo')).toBeTruthy();
  });
});
