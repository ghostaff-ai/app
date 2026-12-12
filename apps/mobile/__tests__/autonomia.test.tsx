import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import Autonomia from '@/app/(app)/autonomia/[id]';

// How much one agent decides alone, opened from its sheet (approvals-and-autonomy.md PR 2).

let mockRole: 'owner' | 'member' = 'owner';
let mockKinds: unknown[] = [];
let mockRefuse = false;
// When set, each save waits here until the test settles it.
let mockHeld: { resolve: () => void; reject: (e: unknown) => void }[] | null = null;
const refusal = () => Object.assign(new Error('only an owner chooses how much an agent decides alone'), { code: '42501' });
const mockSet: unknown[][] = [];
const agent = { id: 'a1', orgId: 'o1', name: 'Redes', ghost: 'redes', department: 'marketing', runner: 'ghostaff', isMain: false };
const kinds = () => [
  { agentId: 'a1', kind: 'tray:piezas', title: 'Piezas', level: 'asks', current: true },
  { agentId: 'a1', kind: 'tray:piezas-dos', title: 'Piezas', level: null, current: true },
  { agentId: 'a1', kind: 'decision:abrir-serie', title: 'abrir-serie', level: 'veto', current: true },
  { agentId: 'a1', kind: 'tray:vieja', title: 'vieja', level: 'asks', current: false },
  { agentId: 'a2', kind: 'tray:ajena', title: 'Ajena', level: 'alone', current: true },
];

jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: 'a1' }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole } }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getAgent: async () => agent,
    listAgentAutonomy: async () => mockKinds,
    setAgentAutonomy: async (...args: unknown[]) => {
      mockSet.push(args.slice(1));
      if (mockHeld) return new Promise<void>((resolve, reject) => mockHeld?.push({ resolve, reject }));
      if (mockRefuse) throw refusal();
    },
  }),
);

beforeEach(() => {
  mockRole = 'owner';
  mockKinds = kinds();
  mockRefuse = false;
  mockHeld = null;
  mockSet.length = 0;
});

describe('what an agent decides alone', () => {
  it('lists each kind of this agent by its real name, and says a decision of high importance always waits', async () => {
    await render(<Autonomia />);
    expect(await screen.findByText('Bandeja «Piezas»')).toBeOnTheScreen();
    expect(screen.getByText('Bandeja «Piezas» (piezas-dos)')).toBeOnTheScreen();
    expect(screen.getByText('Decisiones de tipo «abrir-serie»')).toBeOnTheScreen();
    expect(screen.queryByText(/ajena/)).toBeNull();
    expect(screen.getByText(/una decisión de importancia alta espera siempre a una persona/)).toBeOnTheScreen();
  });

  it('lets an owner choose, through the same service function as the main agent', async () => {
    await render(<Autonomia />);
    expect((await screen.findByTestId('autonomy-tray:piezas-asks')).props.accessibilityState).toMatchObject({ checked: true });
    await act(async () => fireEvent.press(screen.getByTestId('autonomy-tray:piezas-alone')));
    expect(mockSet).toEqual([['a1', 'tray:piezas', 'alone']]);
    expect(screen.getByTestId('autonomy-tray:piezas-alone').props.accessibilityState).toMatchObject({ checked: true });
    await act(async () => fireEvent.press(screen.getByTestId('autonomy-decision:abrir-serie-unset')));
    expect(mockSet[1]).toEqual(['a1', 'decision:abrir-serie', null]);
  });

  it('goes back and says why when the database refuses', async () => {
    mockRefuse = true;
    await render(<Autonomia />);
    await act(async () => fireEvent.press(await screen.findByTestId('autonomy-tray:piezas-veto')));
    expect(screen.getByTestId('autonomy-tray:piezas-asks').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText(/^No se ha guardado\./)).toBeOnTheScreen();
  });

  it('saves two quick picks of one kind one after the other, so the last one picked is what stays', async () => {
    const held: NonNullable<typeof mockHeld> = [];
    mockHeld = held;
    await render(<Autonomia />);
    await act(async () => fireEvent.press(await screen.findByTestId('autonomy-tray:piezas-alone')));
    await act(async () => fireEvent.press(screen.getByTestId('autonomy-tray:piezas-veto')));
    expect(mockSet).toEqual([['a1', 'tray:piezas', 'alone']]);
    await act(async () => held[0]?.resolve());
    expect(mockSet).toEqual([
      ['a1', 'tray:piezas', 'alone'],
      ['a1', 'tray:piezas', 'veto'],
    ]);
    await act(async () => held[1]?.resolve());
    expect(screen.getByTestId('autonomy-tray:piezas-veto').props.accessibilityState).toMatchObject({ checked: true });
  });

  it('when quick picks are all refused, goes back to what was saved and says why under that kind', async () => {
    const held: NonNullable<typeof mockHeld> = [];
    mockHeld = held;
    await render(<Autonomia />);
    await act(async () => fireEvent.press(await screen.findByTestId('autonomy-tray:piezas-alone')));
    await act(async () => fireEvent.press(screen.getByTestId('autonomy-tray:piezas-veto')));
    await act(async () => held[0]?.reject(refusal()));
    await act(async () => held[1]?.reject(refusal()));
    expect(screen.getByTestId('autonomy-tray:piezas-asks').props.accessibilityState).toMatchObject({ checked: true });
    expect(within(screen.getByTestId('autonomy-section-tray:piezas')).getByText(/^No se ha guardado\./)).toBeOnTheScreen();
    expect(within(screen.getByTestId('autonomy-section-decision:abrir-serie')).queryByText(/No se ha guardado/)).toBeNull();
  });

  it('of a tray it no longer has, only takes the choice back', async () => {
    await render(<Autonomia />);
    expect(await screen.findByText(/Redes ya no la tiene/)).toBeOnTheScreen();
    expect(screen.queryByTestId('autonomy-tray:vieja-veto')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('autonomy-tray:vieja-unset')));
    expect(mockSet).toEqual([['a1', 'tray:vieja', null]]);
    expect(screen.queryByText('Bandeja «vieja»')).toBeNull();
  });

  it('shows anyone else the levels, without changing them', async () => {
    mockRole = 'member';
    await render(<Autonomia />);
    expect(await screen.findAllByText('Me pregunta antes')).toHaveLength(2);
    expect(screen.getByText('Lo hace y puedo vetarlo')).toBeOnTheScreen();
    expect(screen.queryByTestId('autonomy-tray:piezas-alone')).toBeNull();
    expect(screen.queryByText('Quitar lo elegido')).toBeNull();
    expect(screen.getByText(/Lo cambia quien es propietario/)).toBeOnTheScreen();
  });

  it('says what will show here when it leaves nothing to a person yet', async () => {
    mockKinds = [];
    await render(<Autonomia />);
    expect(await screen.findByText(/Redes aún no deja nada para una persona/)).toBeOnTheScreen();
  });
});
