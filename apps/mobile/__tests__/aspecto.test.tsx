import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Aspecto from '@/app/(app)/agente/[id]/aspecto';

// How an agent's ghost looks (ghost-creator.md): the live ghost on top, one row per slot, «Guardar». The parts are
// the database's list (public.ghost_parts), so one no build knows shows too.

let mockRole: 'owner' | 'member' = 'owner';
let mockAppearance: unknown = null;
let mockSaveFails = false;
const mockSaved: unknown[] = [];
const mockViewed: unknown[] = [];
let mockMissing: ((words: string | null) => void) | undefined;
const part = (part: string, slot: string, name: string) => ({ part, slot, name, model: `${part}-0123456789ab.glb`, model_bytes: 1000 });
const mockRows = [
  part('bun', 'head', 'Moño'),
  part('beret', 'head', 'Boina'),
  part('headphones', 'head', 'Cascos'),
  part('collar-tie', 'body', 'Cuello y corbata'),
  part('scarf', 'body', 'Bufanda'),
  part('badge', 'body', 'Acreditación'),
  part('jacket', 'body', 'Chaqueta'),
  part('pocket', 'body', 'Bolsillo'),
];
let mockPartsFail = 0;

jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link, router: { back: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'a1' }),
}));
jest.mock('@/components/ghost/GhostViewer', () => ({
  GhostViewer: (p: { appearance: unknown; onMissing?: (words: string | null) => void }) => {
    mockViewed.push(p.appearance);
    mockMissing = p.onMissing;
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
    listGhostParts: async () => {
      if (mockPartsFail > 0) {
        mockPartsFail -= 1;
        throw new Error('Network request failed');
      }
      return require('@ghostaff/shared').ghostPartsFrom(mockRows);
    },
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
    mockPartsFail = 0;
    mockMissing = undefined;
    back().mockClear();
  });

  it('dresses an agent nobody dressed, from the bare base, and saves what it shows', async () => {
    await render(<Aspecto />);
    expect(await screen.findByText('Hasta que guardes, Finanzas sigue con su fantasma de siempre.')).toBeOnTheScreen();
    for (const slot of ['Cabeza', 'Cuerpo']) expect(screen.getByText(slot)).toBeOnTheScreen();
    expect(screen.queryByText('Cuello')).toBeNull();
    expect(screen.getByTestId('appearance-head-none').props.accessibilityState).toEqual({ checked: true });
    await fireEvent.press(screen.getByText('Boina'));
    await fireEvent.press(screen.getByText('Bufanda'));
    expect(mockViewed.at(-1)).toEqual({ parts: { head: 'beret', body: 'scarf' } });
    // the neck is the body's: a jacket takes the scarf's place
    await fireEvent.press(screen.getByText('Chaqueta'));
    expect(screen.getByTestId('appearance-body-scarf').props.accessibilityState).toEqual({ checked: false });
    await fireEvent.press(screen.getByText('Guardar'));
    expect(mockSaved).toEqual([['a1', { parts: { head: 'beret', body: 'jacket' } }]]);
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

  it('offers a part only the database knows, and saves it', async () => {
    mockRows.push(part('crown', 'head', 'Corona'));
    try {
      await render(<Aspecto />);
      await fireEvent.press(await screen.findByText('Corona'));
      expect(mockViewed.at(-1)).toEqual({ parts: { head: 'crown' } });
      await fireEvent.press(screen.getByText('Guardar'));
    } finally {
      mockRows.pop();
    }
    expect(mockSaved).toEqual([['a1', { parts: { head: 'crown' } }]]);
  });

  it('leaves off a stored part the list no longer has, so saving never sends it', async () => {
    mockAppearance = { parts: { head: 'crown', body: 'scarf' } };
    await render(<Aspecto />);
    expect(await screen.findByTestId('appearance-head-none')).toBeOnTheScreen();
    expect(screen.getByTestId('appearance-head-none').props.accessibilityState).toEqual({ checked: true });
    expect(mockViewed.at(-1)).toEqual({ parts: { body: 'scarf' } });
    await fireEvent.press(screen.getByText('Guardar'));
    expect(mockSaved).toEqual([['a1', { parts: { body: 'scarf' } }]]);
  });

  it('says when the parts could not be read, and reads them again on «Reintentar»', async () => {
    mockPartsFail = 1;
    await render(<Aspecto />);
    expect(await screen.findByText(/^No hemos podido traer las partes\./)).toBeOnTheScreen();
    expect(screen.getByTestId('appearance-save').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByText('Reintentar'));
    expect(await screen.findByText('Boina')).toBeOnTheScreen();
  });

  it('says under the ghost a part that did not come', async () => {
    await render(<Aspecto />);
    await fireEvent.press(await screen.findByText('Boina'));
    await act(async () => mockMissing?.('No ha llegado: boina. Revisa la conexión y vuelve a abrirlo.'));
    expect(screen.getByText('No ha llegado: boina. Revisa la conexión y vuelve a abrirlo.')).toBeOnTheScreen();
    await act(async () => mockMissing?.(null));
    expect(screen.queryByText(/^No ha llegado/)).toBeNull();
  });

  it('is only for an owner', async () => {
    mockRole = 'member';
    await render(<Aspecto />);
    expect(await screen.findByText('Lo cambia quien es propietario')).toBeOnTheScreen();
    expect(screen.queryByText('Guardar')).toBeNull();
  });
});
