import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Responsable from '@/app/(app)/responsable/[id]';

// Who one agent answers to (agent-sheet.md): one person who may see it, picked by an owner.

const mockSet = jest.fn();
const mockSetBoss = jest.fn();
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: 'a1' }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getAgent: jest.fn(async () => ({ id: 'a1', orgId: 'o1', name: 'Cuentas', reportsTo: 'u1', reportsToAgent: null, runner: 'ghostaff' })),
    listAgents: jest.fn(async () => [
      { id: 'a1', name: 'Cuentas', runner: 'ghostaff', reportsTo: 'u1', reportsToAgent: null },
      { id: 'dir', name: 'Dirección', runner: 'chat', reportsTo: 'u1', reportsToAgent: null },
      { id: 'job', name: 'Releaser', runner: 'ordago_job', reportsTo: 'u1', reportsToAgent: null },
      { id: 'legal', name: 'Legal', runner: 'ghostaff', reportsTo: null, reportsToAgent: 'a1' },
    ]),
    setAgentReportsToAgent: (...a: unknown[]) => mockSetBoss(...a),
    listAgentAccess: jest.fn(async () => [
      { userId: 'u1', displayName: 'Ana', role: 'owner', level: 'talk', isDefault: false },
      { userId: 'u2', displayName: 'Bea', role: 'member', level: 'read', isDefault: true },
      { userId: 'u3', displayName: 'Carla', role: 'member', level: 'none', isDefault: false },
    ]),
    setAgentReportsTo: (...a: unknown[]) => mockSet(...a),
  }),
);

describe('who an agent answers to', () => {
  beforeEach(() => {
    mockSet.mockReset();
    mockSetBoss.mockReset();
  });

  it('offers only whoever may see it, and says how to offer the rest', async () => {
    await render(<Responsable />);
    expect(await screen.findByText('Bea')).toBeOnTheScreen();
    expect(screen.queryByText('Carla')).toBeNull();
    expect(screen.getByText(/primero dale acceso en «Quién lo ve»/)).toBeOnTheScreen();
  });

  it('stores the pick', async () => {
    mockSet.mockResolvedValue(undefined);
    await render(<Responsable />);
    fireEvent.press(await screen.findByText('Bea'));
    expect(mockSet).toHaveBeenCalledWith({}, 'a1', 'u2');
    await waitFor(() => expect(screen.getByTestId('reports-to-u2')).toHaveProp('accessibilityState', expect.objectContaining({ checked: true })));
  });

  it('goes back and says so when the database refuses', async () => {
    mockSet.mockRejectedValue(Object.assign(new Error('that person cannot see this agent'), { code: '22023' }));
    await render(<Responsable />);
    fireEvent.press(await screen.findByText('Bea'));
    expect(await screen.findByText(/No se ha guardado/)).toBeOnTheScreen();
    await waitFor(() => expect(screen.getByTestId('reports-to-u1')).toHaveProp('accessibilityState', expect.objectContaining({ checked: true })));
  });

  it('offers another agent too, never itself, one under it or a job agent, and stores that pick (agents-under-agents.md)', async () => {
    mockSetBoss.mockResolvedValue(undefined);
    await render(<Responsable />);
    expect(await screen.findByText('Dirección')).toBeOnTheScreen();
    expect(screen.queryByTestId('reports-to-agent-a1')).toBeNull();
    expect(screen.queryByTestId('reports-to-agent-legal')).toBeNull();
    expect(screen.queryByTestId('reports-to-agent-job')).toBeNull();
    await fireEvent.press(screen.getByText('Dirección'));
    expect(mockSetBoss).toHaveBeenCalledWith({}, 'a1', 'dir');
    await waitFor(() => expect(screen.getByTestId('reports-to-agent-dir')).toHaveProp('accessibilityState', expect.objectContaining({ checked: true })));
    expect(screen.getByTestId('reports-to-u1')).toHaveProp('accessibilityState', expect.objectContaining({ checked: false }));
  });
});
