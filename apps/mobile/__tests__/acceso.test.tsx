import type { Agent, AgentAccess } from '@ghostaff/shared';
import { listAgentAccess, listAgents, setAgentAccess } from '@ghostaff/shared/services';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Acceso from '@/app/(app)/acceso/[id]';
import { clearCache, setCacheOwner, writeCache } from '@/lib/cache';

// Who may use one agent (team-chat.md): it opens from the kept team, and its people arrive.

let mockRole: 'owner' | 'member' = 'owner';
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: 'a1' }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole } }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({ listAgents: jest.fn(), listAgentAccess: jest.fn(), setAgentAccess: jest.fn() }),
);

const people = [
  { userId: 'u1', displayName: 'Ana', role: 'owner', level: 'talk', isDefault: false },
  { userId: 'u2', displayName: 'Bea', role: 'member', level: 'read', isDefault: true },
] as AgentAccess[];

beforeEach(() => {
  mockRole = 'owner';
  setCacheOwner('u1');
  writeCache('agents:o1', [{ id: 'a1', orgId: 'o1', name: 'Cuentas', memberDefault: 'read' } as Agent]);
  jest.mocked(listAgents).mockReturnValue(new Promise(() => {}));
});
afterEach(async () => {
  setCacheOwner(null);
  await clearCache();
});

it('shows the page at once with its people on the way, never that there is nobody', async () => {
  let answer: (list: AgentAccess[]) => void = () => {};
  jest.mocked(listAgentAccess).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await render(<Acceso />);
  expect(screen.getByText(/Con «Ver» lee/)).toBeOnTheScreen();
  expect(screen.getByTestId('skeleton')).toBeOnTheScreen();
  expect(screen.queryByText(/Aún no hay nadie más/)).toBeNull();
  await act(async () => answer(people));
  expect(screen.getByText('Bea')).toBeOnTheScreen();
  expect(screen.queryByTestId('skeleton')).toBeNull();
});

it('says who may see it when the database refuses, though the agent is kept', async () => {
  jest.mocked(listAgentAccess).mockRejectedValueOnce(Object.assign(new Error('owners only'), { code: '42501' }));
  await render(<Acceso />);
  expect(await screen.findByText('Solo quien es propietario de la empresa puede ver esto')).toBeOnTheScreen();
});

it('never shows the page to someone who may not read it, not even while it asks', async () => {
  mockRole = 'member';
  jest.mocked(listAgentAccess).mockReturnValueOnce(new Promise(() => {}));
  await render(<Acceso />);
  expect(screen.queryByText(/Con «Ver» lee/)).toBeNull();
});

it('goes back and says whose change was refused', async () => {
  jest.mocked(listAgentAccess).mockResolvedValueOnce(people);
  jest.mocked(setAgentAccess).mockRejectedValueOnce(new Error('boom'));
  await render(<Acceso />);
  await fireEvent.press(await screen.findByLabelText('Hablar, Bea, Cuentas'));
  expect(setAgentAccess).toHaveBeenCalledWith({}, 'a1', 'u2', 'talk');
  expect(await screen.findByText(/No se ha guardado lo de Bea/)).toBeOnTheScreen();
});
