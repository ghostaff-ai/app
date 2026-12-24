import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import Autonomia from '@/app/(app)/autonomia/[id]';
import { listAgentAutonomy, listAgents } from '@ghostaff/shared/services';

// How much one agent decides alone, opened from its sheet (approvals-and-autonomy.md PR 2).

let mockRole: 'owner' | 'member' = 'owner';
let mockKinds: unknown[] = [];
let mockRefuse = false;
let mockRules: unknown[] = [];
// The agent when it is another organisation's, so not in the list of the one on screen; and whose the kinds are.
let mockElsewhere: unknown = null;
let mockKindsOrg = 'o1';
let mockActive = 'o1';
const mockEnd = jest.fn(async (..._a: unknown[]) => {});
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
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: mockActive, role: mockRole } }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listAgents: jest.fn(async (_c: unknown, orgId: string) => (orgId === 'o1' ? [agent] : [mockElsewhere])),
    getAgent: async () => mockElsewhere,
    listAgentAutonomy: jest.fn(async (_c: unknown, orgId: string) => (orgId === mockKindsOrg ? mockKinds : [])),
    listAgentRules: async () => mockRules,
    endAgentRule: (...a: unknown[]) => mockEnd(...a),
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
  mockRules = [];
  mockEnd.mockClear();
});

describe('the rules an owner signed for it', () => {
  const rule = { decisionId: 'd1', agentId: 'a1', text: 'Los fallos con prueba se arreglan sin preguntar', signedBy: 'Ana', signedAt: '2026-12-22T12:00:00Z' };
  beforeEach(() => {
    mockKinds = [];
    mockRules = [rule, { ...rule, decisionId: 'd2', agentId: 'a2', text: 'De otro agente' }];
  });

  it('shows them in the words signed, with who and when, and an owner ends one in two taps', async () => {
    await render(<Autonomia />);
    expect(await screen.findByText(rule.text)).toBeOnTheScreen();
    expect(screen.getByText('La firmó Ana el 22 dic')).toBeOnTheScreen();
    expect(screen.queryByText('De otro agente')).toBeNull();
    expect(screen.queryByText(/aún no deja nada/)).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('rule-end-d1')));
    expect(mockEnd).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByTestId('rule-end-confirm-d1')));
    expect(mockEnd).toHaveBeenCalledWith({}, 'd1');
    expect(screen.queryByText(rule.text)).toBeNull();
  });

  it('brings it back and says why when the database refuses', async () => {
    mockEnd.mockRejectedValueOnce(refusal());
    await render(<Autonomia />);
    await act(async () => fireEvent.press(await screen.findByTestId('rule-end-d1')));
    await act(async () => fireEvent.press(screen.getByTestId('rule-end-confirm-d1')));
    expect(screen.getByText(rule.text)).toBeOnTheScreen();
    expect(screen.getByText(/^No se ha terminado\./)).toBeOnTheScreen();
  });

  it('refused two at once, brings both back', async () => {
    const other = { ...rule, decisionId: 'd3', text: 'Las pruebas se arreglan solas' };
    mockRules = [rule, other];
    const refuse: ((e: unknown) => void)[] = [];
    mockEnd.mockImplementation(() => new Promise<void>((_, no) => refuse.push(no)));
    await render(<Autonomia />);
    for (const id of ['d1', 'd3']) {
      await act(async () => fireEvent.press(await screen.findByTestId(`rule-end-${id}`)));
      await act(async () => fireEvent.press(screen.getByTestId(`rule-end-confirm-${id}`)));
    }
    expect(screen.queryByText(rule.text)).toBeNull();
    await act(async () => refuse[0]!(refusal()));
    await act(async () => refuse[1]!(refusal()));
    expect(screen.getByText(rule.text)).toBeOnTheScreen();
    expect(screen.getByText(other.text)).toBeOnTheScreen();
    expect(screen.getAllByText(/^No se ha terminado\./)).toHaveLength(2);
    mockEnd.mockImplementation(async () => {});
  });

  it('leaves out one that had already ended elsewhere', async () => {
    mockEnd.mockImplementationOnce(async () => {
      mockRules = [];
      throw new Error('this rule is not in force');
    });
    await render(<Autonomia />);
    await act(async () => fireEvent.press(await screen.findByTestId('rule-end-d1')));
    await act(async () => fireEvent.press(screen.getByTestId('rule-end-confirm-d1')));
    expect(screen.queryByText(rule.text)).toBeNull();
    expect(screen.queryByText(/^No se ha terminado\./)).toBeNull();
  });

  it('are only read by anyone else', async () => {
    mockRole = 'member';
    await render(<Autonomia />);
    expect(await screen.findByText(rule.text)).toBeOnTheScreen();
    expect(screen.queryByTestId('rule-end-d1')).toBeNull();
  });
});

describe('what an agent decides alone', () => {
  it('reads what it decides without waiting for the agent', async () => {
    let answer: (team: never[]) => void = () => {};
    jest.mocked(listAgents).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await render(<Autonomia />);
    expect(listAgentAutonomy).toHaveBeenLastCalledWith({}, 'o1');
    expect(screen.queryByText('Bandeja «Piezas»')).toBeNull();
    await act(async () => answer([agent] as never[]));
    expect(screen.getByText('Bandeja «Piezas»')).toBeOnTheScreen();
  });

  it('of an agent of another organisation, reads them there', async () => {
    jest.mocked(listAgents).mockResolvedValueOnce([]);
    mockElsewhere = { ...agent, orgId: 'o2' };
    mockKindsOrg = 'o2';
    try {
      await render(<Autonomia />);
      expect(await screen.findByText('Bandeja «Piezas»')).toBeOnTheScreen();
      expect(screen.queryByTestId('autonomy-tray:piezas-alone')).toBeNull();
    } finally {
      mockElsewhere = null;
      mockKindsOrg = 'o1';
    }
  });

  it('waits, rather than say it can’t open, when the organisation on screen changes under it', async () => {
    mockElsewhere = { ...agent, orgId: 'o1' };
    try {
      const { rerender } = await render(<Autonomia />);
      await screen.findByText('Bandeja «Piezas»');
      // The agent is found again on its own; what it decides is still on its way.
      jest.mocked(listAgents).mockResolvedValueOnce([]);
      jest.mocked(listAgentAutonomy).mockReturnValueOnce(new Promise(() => {})).mockReturnValueOnce(new Promise(() => {}));
      mockActive = 'o2';
      await rerender(<Autonomia />);
      await act(async () => {});
      expect(jest.mocked(listAgentAutonomy)).toHaveBeenLastCalledWith({}, 'o1');
      expect(screen.queryByText('No hemos podido abrir esto')).toBeNull();
    } finally {
      mockElsewhere = null;
      mockActive = 'o1';
    }
  });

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
