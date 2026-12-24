import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Responsable from '@/app/(app)/responsable/[id]';
import { clearCache, setCacheOwner, writeCache } from '@/lib/cache';
import { listAgentAccess, listAgents } from '@ghostaff/shared/services';

// Who one agent answers to (agent-sheet.md): one person who may see it, picked by an owner.

const mockSet = jest.fn();
const mockSetBoss = jest.fn();
// Who the agent answers to in the database, changed by a pick it takes.
let mockStored: { reportsTo: string | null; reportsToAgent: string | null };
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: 'a1' }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: 'owner' } }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listAgents: jest.fn(async () => [
      { id: 'a1', orgId: 'o1', name: 'Cuentas', runner: 'ghostaff', ...mockStored },
      { id: 'dir', name: 'Dirección', runner: 'chat', reportsTo: 'u1', reportsToAgent: null },
      { id: 'job', name: 'Releaser', runner: 'ordago_job', reportsTo: 'u1', reportsToAgent: null },
      { id: 'legal', name: 'Legal', runner: 'ghostaff', reportsTo: null, reportsToAgent: 'a1' },
    ]),
    setAgentReportsToAgent: async (...a: unknown[]) => {
      await mockSetBoss(...a);
      mockStored = { reportsTo: null, reportsToAgent: a[2] as string };
    },
    listAgentAccess: jest.fn(async () => [
      { userId: 'u1', displayName: 'Ana', role: 'owner', level: 'talk', isDefault: false },
      { userId: 'u2', displayName: 'Bea', role: 'member', level: 'read', isDefault: true },
      { userId: 'u3', displayName: 'Carla', role: 'member', level: 'none', isDefault: false },
    ]),
    setAgentReportsTo: async (...a: unknown[]) => {
      await mockSet(...a);
      mockStored = { reportsTo: a[2] as string, reportsToAgent: null };
    },
  }),
);

describe('who an agent answers to', () => {
  beforeEach(() => {
    mockSet.mockReset();
    mockSetBoss.mockReset();
    mockStored = { reportsTo: 'u1', reportsToAgent: null };
    setCacheOwner('u1');
  });
  afterEach(async () => {
    setCacheOwner(null);
    await clearCache();
  });

  it('opens from the kept team before anything answers, saying the people are on their way', async () => {
    writeCache('agents:o1', [
      { id: 'a1', orgId: 'o1', name: 'Cuentas', runner: 'ghostaff', reportsTo: null, reportsToAgent: 'dir' },
      { id: 'dir', orgId: 'o1', name: 'Dirección', runner: 'chat', reportsTo: 'u1', reportsToAgent: null },
    ]);
    jest.mocked(listAgents).mockReturnValueOnce(new Promise(() => {}));
    let answer: (people: never[]) => void = () => {};
    jest.mocked(listAgentAccess).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await render(<Responsable />);
    expect(screen.getByTestId('reports-to-agent-dir')).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
    expect(screen.getByTestId('skeleton')).toBeOnTheScreen();
    await act(async () => answer([{ userId: 'u1', displayName: 'Ana', role: 'owner', level: 'talk', isDefault: false }] as never[]));
    expect(screen.getByText('Ana')).toBeOnTheScreen();
    expect(screen.queryByTestId('skeleton')).toBeNull();
  });

  it('says it could not be opened when who sees the agent can’t be read, though the agent is kept', async () => {
    jest.mocked(listAgentAccess).mockRejectedValueOnce(new Error('boom'));
    await render(<Responsable />);
    expect(await screen.findByText('No hemos podido abrir esto')).toBeOnTheScreen();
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
    await fireEvent.press(await screen.findByText('Bea'));
    expect(mockSet).toHaveBeenCalledWith({}, 'a1', 'u2');
    await waitFor(() => expect(screen.getByTestId('reports-to-u2')).toHaveProp('accessibilityState', expect.objectContaining({ checked: true })));
  });

  it('goes back and says so when the database refuses', async () => {
    mockSet.mockRejectedValue(Object.assign(new Error('that person cannot see this agent'), { code: '22023' }));
    await render(<Responsable />);
    await fireEvent.press(await screen.findByText('Bea'));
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
