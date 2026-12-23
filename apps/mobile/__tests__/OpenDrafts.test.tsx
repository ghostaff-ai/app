import type { AgentDraft } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { OpenDrafts } from '@/components/team/OpenDrafts';

// Equipo's rows for the agents left half made in «Nuevo agente» (agent-builder.md): owners only, a tap
// goes back to the conversation, the cross discards it.

const draft = (id: string, name: string | null, task: string | null = null): AgentDraft => ({
  id,
  orgId: 'o',
  threadId: `t-${id}`,
  createdBy: 'u',
  agentId: null,
  name,
  ghost: 'finanzas',
  department: null,
  description: null,
  task,
  accounts: null,
  routines: [],
  trial: null,
  status: 'open',
  createdAt: '',
  updatedAt: '',
});

const mockList = jest.fn();
const mockAbandon = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() }, useFocusEffect: (f: () => void) => require('react').useEffect(f, [f]) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listOpenAgentDrafts: (...a: unknown[]) => mockList(...a),
    abandonAgentDraft: (...a: unknown[]) => mockAbandon(...a),
  }),
);

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  mockList.mockReset().mockResolvedValue([draft('d1', 'Facturas', 'Lees las facturas'), draft('d2', null)]);
  mockAbandon.mockReset().mockResolvedValue(undefined);
});

it('lists each draft quietly, with what is settled, and reopens it', async () => {
  await render(<OpenDrafts orgId="o" owner />);
  expect(await screen.findByText('Facturas')).toBeOnTheScreen();
  expect(screen.getByText('A medio crear · Qué hace ✓ · Conectores … · Cuándo …')).toBeOnTheScreen();
  expect(screen.getByText('Agente a medio crear')).toBeOnTheScreen();
  await act(async () => {
    fireEvent.press(screen.getByText('Facturas'));
  });
  expect(router.push).toHaveBeenCalledWith('/nuevo-agente?draft=d1');
});

it('discards one, and it goes', async () => {
  await render(<OpenDrafts orgId="o" owner />);
  await screen.findByText('Facturas');
  await act(async () => {
    fireEvent.press(screen.getByLabelText('Descartar Facturas'));
  });
  expect(mockAbandon).toHaveBeenCalledWith({}, 'd1');
  expect(screen.queryByText('Facturas')).toBeNull();
});

it('shows nothing to someone who isn’t an owner, and asks for nothing', async () => {
  await render(<OpenDrafts orgId="o" owner={false} />);
  expect(screen.queryByTestId('open-draft')).toBeNull();
  expect(mockList).not.toHaveBeenCalled();
});
