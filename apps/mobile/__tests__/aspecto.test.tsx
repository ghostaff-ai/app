import { fireEvent, render, screen } from '@testing-library/react-native';
import Aspecto from '@/app/(app)/agente/[id]/aspecto';

// How an agent's ghost looks (ghost-creator.md): the live ghost on top, one row per slot, «Guardar».

let mockRole: 'owner' | 'member' = 'owner';
let mockAppearance: unknown = null;
let mockSaveFails = false;
const mockSaved: unknown[] = [];
const mockViewed: unknown[] = [];

jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'a1' }),
}));
jest.mock('@/components/ghost/GhostViewer', () => ({
  GhostViewer: (p: { appearance: unknown }) => {
    mockViewed.push(p.appearance);
    return null;
  },
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole } }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const mockRefreshed: string[] = [];
jest.mock('@/lib/hooks/useAgents', () => ({
  refreshAgents: async (orgId: string) => {
    mockRefreshed.push(orgId);
  },
}));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getAgent: async () => ({ id: 'a1', orgId: 'o1', name: 'Finanzas', ghost: 'finanzas', appearance: mockAppearance }),
    setAgentAppearance: async (_c: unknown, id: string, a: unknown) => {
      if (mockSaveFails) throw new Error('only an owner changes how an agent looks');
      mockSaved.push([id, a]);
    },
  }),
);

const back = () => jest.requireMock('expo-router').router.back as jest.Mock;

describe('an agent’s look', () => {
  beforeEach(() => {
    mockRole = 'owner';
    mockAppearance = null;
    mockSaveFails = false;
    mockSaved.length = 0;
    mockViewed.length = 0;
    mockRefreshed.length = 0;
    back().mockClear();
  });

  it('dresses an agent nobody dressed, from the bare base, and saves what it shows', async () => {
    await render(<Aspecto />);
    expect(await screen.findByText('Hasta que guardes, Finanzas sigue con su fantasma de siempre.')).toBeOnTheScreen();
    for (const slot of ['Cabeza', 'Cuello', 'Cuerpo']) expect(screen.getByText(slot)).toBeOnTheScreen();
    expect(screen.queryByText('Pecho')).toBeNull();
    expect(screen.getByTestId('appearance-head-none').props.accessibilityState).toEqual({ checked: true });
    await fireEvent.press(screen.getByText('Boina'));
    await fireEvent.press(screen.getByText('Bufanda'));
    expect(mockViewed.at(-1)).toEqual({ parts: { head: 'beret', neck: 'scarf' } });
    await fireEvent.press(screen.getByText('Guardar'));
    expect(mockSaved).toEqual([['a1', { parts: { head: 'beret', neck: 'scarf' } }]]);
    // The agent's page underneath reads the team again, so it shows the new look.
    expect(mockRefreshed).toEqual(['o1']);
    expect(back()).toHaveBeenCalled();
  });

  it('starts from what it wears, keeps one part a slot, and saves only a change', async () => {
    mockAppearance = { parts: { head: 'bun', body: 'jacket' } };
    await render(<Aspecto />);
    expect(await screen.findByTestId('appearance-head-bun')).toBeOnTheScreen();
    expect(screen.getByTestId('appearance-head-bun').props.accessibilityState).toEqual({ checked: true });
    expect(screen.getByTestId('appearance-save').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByText('Cascos'));
    expect(screen.getByTestId('appearance-head-bun').props.accessibilityState).toEqual({ checked: false });
    await fireEvent.press(screen.getByTestId('appearance-body-none'));
    await fireEvent.press(screen.getByText('Guardar'));
    expect(mockSaved).toEqual([['a1', { parts: { head: 'headphones' } }]]);
  });

  it('puts its own ghost back', async () => {
    mockAppearance = { parts: { head: 'bun' } };
    await render(<Aspecto />);
    await fireEvent.press(await screen.findByText('Volver a su fantasma de siempre'));
    expect(mockSaved).toEqual([['a1', null]]);
  });

  it('says it was not saved, next to the button, and stays', async () => {
    mockSaveFails = true;
    await render(<Aspecto />);
    await fireEvent.press(await screen.findByText('Moño'));
    await fireEvent.press(screen.getByText('Guardar'));
    expect(screen.getByText(/^No se ha guardado\./)).toBeOnTheScreen();
    expect(mockRefreshed).toEqual([]);
    expect(back()).not.toHaveBeenCalled();
  });

  it('is only for an owner', async () => {
    mockRole = 'member';
    await render(<Aspecto />);
    expect(await screen.findByText('Lo cambia quien es propietario')).toBeOnTheScreen();
    expect(screen.queryByText('Guardar')).toBeNull();
  });
});
