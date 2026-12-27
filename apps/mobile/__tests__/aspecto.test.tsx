import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Aspecto from '@/app/(app)/agente/[id]/aspecto';

// How an agent's ghost looks (ghost-creator.md): the live ghost with a pair of arrows per slot, «Al azar», «Guardar».
// The parts are the database's list (public.ghost_parts), in its order, so one no build knows shows too.

let mockRole: 'owner' | 'member' = 'owner';
let mockAppearance: unknown = null;
let mockSaveFails = false;
const mockSaved: unknown[] = [];
const mockViewed: unknown[] = [];
let mockSpins = 0;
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
  GhostViewer: (p: { appearance: unknown; onMissing?: (words: string | null) => void; spins?: number }) => {
    mockViewed.push(p.appearance);
    mockSpins = p.spins ?? 0;
    mockMissing = p.onMissing;
    return null;
  },
}));
let mockStill = false;
jest.mock('@/lib/motion', () => ({ useReducedMotion: () => mockStill }));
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

// What it wears, as its arrows say it to a screen reader («Nada» for an empty slot); no line of it is shown.
const wearing = () =>
  ['head', 'body']
    .map((slot) => screen.getByTestId(`appearance-${slot}-next`).props.accessibilityValue.text)
    .filter((name: string) => name !== 'Nada')
    .join(' · ');
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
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
    mockSpins = 0;
    mockStill = false;
    back().mockClear();
  });

  it('dresses an agent nobody dressed, from the bare base, and saves what it shows', async () => {
    await render(<Aspecto />);
    await screen.findByTestId('appearance-random');
    expect(screen.queryByText(/Hasta que guardes/)).toBeNull();
    // No words for what it wears: the ghost shows it.
    expect(screen.queryByTestId('appearance-current')).toBeNull();
    expect(wearing()).toBe('');
    expect(screen.getByLabelText('Cabeza: siguiente')).toBeOnTheScreen();
    expect(screen.getByLabelText('Cuerpo: anterior')).toBeOnTheScreen();
    await press('appearance-head-next');
    await press('appearance-head-next');
    await press('appearance-body-next');
    expect(wearing()).toBe('Boina · Cuello y corbata');
    expect(mockViewed.at(-1)).toEqual({ parts: { head: 'beret', body: 'collar-tie' } });
    await press('appearance-save');
    expect(mockSaved).toEqual([['a1', { parts: { head: 'beret', body: 'collar-tie' } }]]);
    // The agent's page underneath reads the team again, so it shows the new look.
    expect(mockRefreshed).toEqual(['o1']);
    // It spins once, then the screen closes.
    expect(mockSpins).toBe(1);
    expect(back()).not.toHaveBeenCalled();
    await waitFor(() => expect(back()).toHaveBeenCalled(), { timeout: 3000 });
  });

  it('steps each slot through «Nada» and its parts, both ways round', async () => {
    await render(<Aspecto />);
    await screen.findByTestId('appearance-head-prev');
    // back from «Nada» wraps to the last part, forward from the last part wraps to «Nada»
    await press('appearance-head-prev');
    expect(wearing()).toBe('Cascos');
    await press('appearance-head-prev');
    expect(wearing()).toBe('Boina');
    await press('appearance-head-next');
    await press('appearance-head-next');
    expect(wearing()).toBe('');
    expect(mockViewed.at(-1)).toEqual({ parts: {} });
    await press('appearance-body-prev');
    expect(wearing()).toBe('Bolsillo');
    await press('appearance-body-next');
    await press('appearance-body-next');
    expect(wearing()).toBe('Cuello y corbata');
  });

  it('starts from what it wears, steps from there, and saves only a change', async () => {
    mockAppearance = { parts: { head: 'bun', body: 'jacket' } };
    await render(<Aspecto />);
    await screen.findByTestId('appearance-head-next');
    expect(wearing()).toBe('Moño · Chaqueta');
    expect(screen.getByTestId('appearance-save').props.accessibilityState.disabled).toBe(true);
    await press('appearance-head-next');
    await press('appearance-head-prev');
    expect(screen.getByTestId('appearance-save').props.accessibilityState.disabled).toBe(true);
    await press('appearance-head-next');
    await press('appearance-head-next');
    await press('appearance-body-next');
    expect(wearing()).toBe('Cascos · Bolsillo');
    await press('appearance-save');
    expect(mockSaved).toEqual([['a1', { parts: { head: 'headphones', body: 'pocket' } }]]);
  });

  it('dresses every slot at random, never with «Nada», never the same outfit twice running', async () => {
    const random = jest.spyOn(Math, 'random');
    try {
      await render(<Aspecto />);
      await screen.findByTestId('appearance-random');
      random.mockReturnValueOnce(0.5).mockReturnValueOnce(0.5); // Boina, Acreditación
      await press('appearance-random');
      expect(wearing()).toBe('Boina · Acreditación');
      expect(mockViewed.at(-1)).toEqual({ parts: { head: 'beret', body: 'badge' } });
      // The same draw again: one slot moves to another part.
      random.mockReturnValue(0.5);
      await press('appearance-random');
      expect(wearing()).not.toBe('Boina · Acreditación');
      expect(wearing()).toMatch(/^[^·]+ · [^·]+$/); // a part in each slot, never «Nada»
      await press('appearance-save');
    } finally {
      random.mockRestore();
    }
    expect(mockSaved).toHaveLength(1);
    const [, saved] = mockSaved[0] as [string, { parts: Record<string, string> }];
    expect(Object.keys(saved.parts).sort()).toEqual(['body', 'head']);
    expect(saved.parts).not.toEqual({ head: 'beret', body: 'badge' });
  });

  it('puts its own ghost back', async () => {
    mockAppearance = { parts: { head: 'bun' } };
    await render(<Aspecto />);
    await fireEvent.press(await screen.findByText('Volver a su fantasma de siempre'));
    expect(mockSaved).toEqual([['a1', null]]);
    // Back to its own ghost: no spin, the screen closes at once.
    expect(mockSpins).toBe(0);
    expect(back()).toHaveBeenCalled();
  });

  it('closes at once without the spin when the phone asks for less motion', async () => {
    mockStill = true;
    await render(<Aspecto />);
    await fireEvent.press(await screen.findByTestId('appearance-head-next'));
    await press('appearance-save');
    expect(mockSaved).toEqual([['a1', { parts: { head: 'bun' } }]]);
    expect(mockSpins).toBe(0);
    expect(back()).toHaveBeenCalled();
  });

  it('says it was not saved, next to the button, and stays', async () => {
    mockSaveFails = true;
    await render(<Aspecto />);
    await fireEvent.press(await screen.findByTestId('appearance-head-next'));
    await fireEvent.press(screen.getByText('Guardar'));
    expect(screen.getByText(/^No se ha guardado\./)).toBeOnTheScreen();
    expect(mockRefreshed).toEqual([]);
    expect(back()).not.toHaveBeenCalled();
  });

  it('offers a part only the database knows, and saves it', async () => {
    mockRows.push(part('crown', 'head', 'Corona'));
    try {
      await render(<Aspecto />);
      await fireEvent.press(await screen.findByTestId('appearance-head-prev'));
      expect(wearing()).toBe('Corona');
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
    await screen.findByTestId('appearance-head-next');
    expect(wearing()).toBe('Bufanda');
    expect(mockViewed.at(-1)).toEqual({ parts: { body: 'scarf' } });
    await fireEvent.press(screen.getByText('Guardar'));
    expect(mockSaved).toEqual([['a1', { parts: { body: 'scarf' } }]]);
  });

  it('says when the parts could not be read, and reads them again on «Reintentar»', async () => {
    mockPartsFail = 1;
    await render(<Aspecto />);
    expect(await screen.findByText(/^No hemos podido traer las partes\./)).toBeOnTheScreen();
    expect(screen.getByTestId('appearance-save').props.accessibilityState.disabled).toBe(true);
    expect(screen.queryByTestId('appearance-head-next')).toBeNull();
    await fireEvent.press(screen.getByText('Reintentar'));
    expect(await screen.findByTestId('appearance-head-next')).toBeOnTheScreen();
  });

  it('says under the ghost a part that did not come', async () => {
    await render(<Aspecto />);
    await fireEvent.press(await screen.findByTestId('appearance-head-next'));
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
