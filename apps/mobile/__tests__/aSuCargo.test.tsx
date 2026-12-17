import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ASuCargo from '@/app/(app)/a-su-cargo/[id]';

// Who an agent has under it (agents-under-agents.md, decision 10): an owner puts another agent at its charge.

const mockSetBoss = jest.fn();
let mockTeamFails = false;
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: 'dir' }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getAgent: jest.fn(async () => ({ id: 'dir', orgId: 'o1', name: 'Dirección', runner: 'chat', reportsTo: 'u1', reportsToAgent: null })),
    listAgents: jest.fn(async () => {
      if (mockTeamFails) throw new Error('boom');
      return [
      { id: 'dir', name: 'Dirección', runner: 'chat', reportsTo: 'u1', reportsToAgent: null },
      { id: 'correo', name: 'Correo', runner: 'ghostaff', reportsTo: null, reportsToAgent: 'dir' },
      { id: 'seo', name: 'SEO', runner: 'ghostaff', reportsTo: 'u1', reportsToAgent: null },
      { id: 'web', name: 'Web', runner: 'ghostaff', reportsTo: 'u1', reportsToAgent: null },
      ];
    }),
    setAgentReportsToAgent: (...a: unknown[]) => mockSetBoss(...a),
  }),
);

describe('putting an agent under another', () => {
  beforeEach(() => {
    mockSetBoss.mockReset();
    mockTeamFails = false;
  });

  it('shows who is under it already, and puts another there', async () => {
    mockSetBoss.mockResolvedValue(undefined);
    await render(<ASuCargo />);
    expect(await screen.findByTestId('put-under-correo')).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
    expect(screen.queryByTestId('put-under-dir')).toBeNull();
    await fireEvent.press(screen.getByText('SEO'));
    expect(mockSetBoss).toHaveBeenCalledWith({}, 'seo', 'dir');
    await waitFor(() => expect(screen.getByTestId('put-under-seo')).toHaveProp('accessibilityState', expect.objectContaining({ checked: true })));
  });

  it('goes back and says so when the database refuses', async () => {
    mockSetBoss.mockRejectedValue(new Error('that would make a loop'));
    await render(<ASuCargo />);
    await fireEvent.press(await screen.findByText('SEO'));
    expect(await screen.findByText(/No se ha guardado/)).toBeOnTheScreen();
    expect(screen.getByTestId('put-under-seo')).toHaveProp('accessibilityState', expect.objectContaining({ checked: false }));
  });

  it('rolls back only the one whose save failed, even when another was tapped after it', async () => {
    let failSeo: (e: Error) => void = () => {};
    mockSetBoss.mockImplementation((_c: unknown, helper: string) =>
      helper === 'seo' ? new Promise((_r, reject) => (failSeo = reject)) : Promise.resolve(),
    );
    await render(<ASuCargo />);
    await fireEvent.press(await screen.findByText('SEO'));
    await fireEvent.press(screen.getByText('Web'));
    await act(async () => failSeo(new Error('that would make a loop')));
    expect(await screen.findByText(/No se ha guardado SEO/)).toBeOnTheScreen();
    expect(screen.getByTestId('put-under-seo')).toHaveProp('accessibilityState', expect.objectContaining({ checked: false }));
    expect(screen.getByTestId('put-under-web')).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
  });

  it('says it couldn’t read the team, never that nobody can be put here', async () => {
    mockTeamFails = true;
    await render(<ASuCargo />);
    expect(await screen.findByText('No hemos podido abrir esto')).toBeOnTheScreen();
    expect(screen.queryByText(/No hay ningún agente/)).toBeNull();
  });
});
