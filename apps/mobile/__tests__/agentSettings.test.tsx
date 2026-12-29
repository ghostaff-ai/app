import { act, fireEvent, render, screen } from '@testing-library/react-native';
import AjustesDelAgente from '@/app/(app)/agente/[id]/ajustes';
import { clearCache, setCacheOwner, writeCache } from '@/lib/cache';
import { getAgent, listAgents, listMembers, listRoutines, setAgentFillsSpare } from '@ghostaff/shared/services';
import { seenLine, toolsLine, whenLine } from '@/lib/agentSheet';

// An agent's sheet, opened from its chat's header (agent-sheet.md).

let mockRole: 'owner' | 'member' = 'owner';
let mockLevel: 'talk' | 'read' = 'talk';
let mockFailMembers = false;
let mockChatError: string | null = null;
let mockDesktop = false;
let mockMain = false;
let mockAgentChange: Record<string, unknown> = {};
// The rest of the team, beside the agent itself.
let mockTeamAgents: unknown[] | 'fail' = [];
let mockParams: { id: string; thread?: string } = { id: 'a1' };
// Signed in as Bea, whom the agent answers to, unless a test says otherwise.
let mockMe = 'u2';
const mockFollow: Array<[string, boolean]> = [];
let mockAutonomy: unknown[] | 'fail' = [
  { agentId: 'a1', kind: 'tray:pagos', title: 'Pagos', level: 'veto', current: true },
  { agentId: 'a1', kind: 'decision:gasto', title: 'gasto', level: 'veto', current: true },
  { agentId: 'a9', kind: 'tray:otra', title: 'Otra', level: 'alone', current: true },
];
const agent = {
  id: 'a1',
  orgId: 'o1',
  name: 'Cuentas',
  ghost: 'finanzas',
  department: 'finanzas',
  runner: 'ghostaff',
  isMain: false,
  schedule: '30 9 * * 1',
  accounts: ['google'],
  secrets: { BUNQ: 'bunq' },
  reportsTo: 'u2',
  fillsSpare: false,
};
const members = [
  { userId: 'u1', displayName: 'Ana', role: 'owner' },
  { userId: 'u2', displayName: 'Bea', role: 'member' },
];
const access = [
  { userId: 'u1', displayName: 'Ana', role: 'owner', level: 'talk', isDefault: false },
  { userId: 'u2', displayName: 'Bea', role: 'member', level: 'read', isDefault: true },
];

let mockRules: unknown[] = [];
jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn(), dismissTo: jest.fn() },
  Stack: { Screen: () => null },
  // As on arriving at the screen, and again when what it reads changes.
  useFocusEffect: (f: () => void) => require('react').useEffect(() => f(), [f]),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole } }) }));
const mockReload = jest.fn();
jest.mock('@/lib/hooks/useChat', () => ({
  ...jest.requireActual('@/lib/hooks/useChat'),
  useMyLevels: () => ({ levels: { a1: mockLevel }, reload: mockReload }),
  useChatMembers: () => ({
    members: mockChatError
      ? []
      : [
          { userId: 'u1', displayName: 'Ana', role: 'owner', level: 'talk' },
          { userId: 'u2', displayName: 'Bea', role: 'member', level: 'read' },
        ],
    loading: false,
    error: mockChatError,
    reload: mockReload,
  }),
}));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => mockDesktop }));
jest.mock('@/lib/avatars', () => ({ useAvatars: () => ({ pathOf: () => null }), usePhoto: () => ({ url: null, failed: () => {} }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: mockMe } } }) }));
// agentJob and isMainAgent live in settings.ts, which loads after the fake is asked for: given here.
jest.mock('@ghostaff/shared/services', () => ({
  ...require('@/test/fakeServices').fakeServices({
    getAgent: jest.fn(async () => ({ ...agent, isMain: mockMain, ...mockAgentChange })),
    listMembers: jest.fn(async () => {
      if (mockFailMembers) throw new Error('boom');
      return members;
    }),
    listRoutines: jest.fn(async () => [{ id: 'r1', title: 'Cierre', paused: false, kind: 'monthly', weekdays: [], monthDay: 2, hour: 9, minute: 0 }]),
    listAgentAccess: async () => access,
    listAgents: jest.fn(async () => {
      if (mockTeamAgents === 'fail') throw new Error('boom');
      return [{ ...agent, isMain: mockMain, ...mockAgentChange }, ...mockTeamAgents];
    }),
    setAgentFillsSpare: jest.fn(async () => {}),
    listAgentRules: async () => mockRules,
    listAgentAutonomy: async () => {
      if (mockAutonomy === 'fail') throw new Error('boom');
      return mockAutonomy;
    },
    deleteAgent: jest.fn(),
    adjustAgent: jest.fn(async () => ({ id: 'd1' })),
    getPushSettings: async () => ({ paused: false, dailyHour: 9, mutes: [], follows: [] }),
    setAgentFollow: async (_c: unknown, agentId: string, on: boolean) => {
      mockFollow.push([agentId, on]);
    },
  }),
  agentJob: () => 'Lleva las cuentas',
  isMainAgent: (a: { isMain: boolean }) => a.isMain,
}));

// What is read is kept per person: each test starts with nothing kept.
beforeEach(() => setCacheOwner('u2'));
afterEach(async () => {
  setCacheOwner(null);
  await clearCache();
});

describe('an agent’s sheet', () => {
  beforeEach(() => jest.requireMock('expo-router').router.push.mockClear());

  it('shows someone who may only read it the same facts, without changing them', async () => {
    mockRole = 'member';
    mockLevel = 'read';
    await render(<AjustesDelAgente />);
    expect(await screen.findByText('Bea')).toBeOnTheScreen();
    expect(screen.queryByText('Quién lo ve')).toBeNull();
    expect(screen.queryByText('Quitar del equipo')).toBeNull();
    fireEvent.press(screen.getByText('Responde ante'));
    fireEvent.press(screen.getByText('Cuándo trabaja'));
    expect(jest.requireMock('expo-router').router.push).not.toHaveBeenCalled();
  });

  it('lets an owner change how it looks, quietly, under its job (ghost-creator.md)', async () => {
    mockRole = 'owner';
    await render(<AjustesDelAgente />);
    fireEvent.press(await screen.findByText('Cambiar su aspecto'));
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/agente/a1/aspecto');
  });

  it('opens its instructions, and an owner’s conversation to adjust it (agent-builder.md)', async () => {
    mockRole = 'owner';
    await render(<AjustesDelAgente />);
    const row = await screen.findByTestId('agent-instructions');
    await act(async () => {
      fireEvent.press(row);
    });
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/agente/a1/instrucciones');
    await act(async () => {
      fireEvent.press(screen.getByTestId('agent-adjust'));
    });
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/nuevo-agente?draft=d1');
  });

  it('offers to adjust neither the main agent, nor a job defined where it runs, nor to a member', async () => {
    mockRole = 'owner';
    mockMain = true;
    try {
      const main = await render(<AjustesDelAgente />);
      expect(await screen.findByTestId('agent-instructions')).toBeOnTheScreen();
      expect(screen.queryByTestId('agent-adjust')).toBeNull();
      await main.unmount();
    } finally {
      mockMain = false;
    }
    mockAgentChange = { runner: 'ordago_job' };
    try {
      const job = await render(<AjustesDelAgente />);
      expect(await screen.findByTestId('agent-instructions')).toBeOnTheScreen();
      expect(screen.queryByTestId('agent-adjust')).toBeNull();
      await job.unmount();
    } finally {
      mockAgentChange = {};
    }
    mockRole = 'member';
    await render(<AjustesDelAgente />);
    expect(await screen.findByTestId('agent-instructions')).toBeOnTheScreen();
    expect(screen.queryByTestId('agent-adjust')).toBeNull();
  });

  it('gives a member no way to change how it looks', async () => {
    mockRole = 'member';
    mockLevel = 'read';
    await render(<AjustesDelAgente />);
    expect(await screen.findByText('Bea')).toBeOnTheScreen();
    expect(screen.queryByText('Cambiar su aspecto')).toBeNull();
  });

  it('gives anyone who sees it their own notifications from it', async () => {
    mockRole = 'member';
    mockLevel = 'read';
    await render(<AjustesDelAgente />);
    fireEvent.press(await screen.findByText('Avisarme'));
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/agente/a1/notificaciones');
  });

  it('tells its own person everything it says, by default', async () => {
    mockRole = 'member';
    mockLevel = 'read';
    await render(<AjustesDelAgente />);
    expect(await screen.findByText('De todo lo que Cuentas dice en su chat')).toBeOnTheScreen();
    expect(screen.getByTestId('agent-follow').props.value).toBe(true);
  });

  it('tells someone else only its answers to them, until they switch it on right there', async () => {
    mockRole = 'member';
    mockLevel = 'read';
    mockMe = 'u3';
    mockFollow.length = 0;
    try {
      await render(<AjustesDelAgente />);
      expect(await screen.findByText('Solo de lo que Cuentas te contesta a ti')).toBeOnTheScreen();
      await act(async () => fireEvent(screen.getByTestId('agent-follow'), 'valueChange', true));
      expect(mockFollow).toEqual([['a1', true]]);
      expect(screen.getByText('De todo lo que Cuentas dice en su chat')).toBeOnTheScreen();
    } finally {
      mockMe = 'u2';
    }
  });

  it('says a line could not be read instead of a value that may be false', async () => {
    mockRole = 'member';
    mockLevel = 'read';
    mockFailMembers = true;
    try {
      await render(<AjustesDelAgente />);
      expect(await screen.findAllByText('No se ha podido leer')).toHaveLength(1);
      expect(screen.queryByText('Nadie todavía')).toBeNull();
      expect(screen.queryByText('Solo cuando se lo piden')).toBeNull();
    } finally {
      mockFailMembers = false;
    }
  });

  it('opens what it keeps, with no files of a chat it doesn’t know', async () => {
    await render(<AjustesDelAgente />);
    await fireEvent.press(await screen.findByText('Widgets'));
    expect(jest.requireMock('expo-router').router.dismissTo).toHaveBeenLastCalledWith('/chat/a1?ver=widgets');
    expect(screen.queryByText('Archivos')).toBeNull();
  });

  it('opens its chat’s files when it knows the chat', async () => {
    const push = jest.requireMock('expo-router').router.push;
    mockParams = { id: 'a1', thread: 't1' };
    try {
      await render(<AjustesDelAgente />);
      await fireEvent.press(await screen.findByText('Archivos'));
      expect(push).toHaveBeenLastCalledWith('/archivos?thread=t1');
    } finally {
      mockParams = { id: 'a1' };
    }
  });

  it('has no «Widgets» on a desktop, where they stand beside the chat', async () => {
    mockDesktop = true;
    try {
      await render(<AjustesDelAgente />);
      expect(await screen.findByText('Responde ante')).toBeOnTheScreen();
      expect(screen.queryByText('Widgets')).toBeNull();
    } finally {
      mockDesktop = false;
    }
  });

  it('shows anyone who is in its chat and how each takes part', async () => {
    mockRole = 'member';
    mockLevel = 'read';
    await render(<AjustesDelAgente />);
    expect(await screen.findByText('Propietario · escribe')).toBeOnTheScreen();
    expect(screen.getByText('Bea (tú)')).toBeOnTheScreen();
    expect(screen.getByText('Solo lee')).toBeOnTheScreen();
    expect(screen.getByText(/Si mencionas a otro agente con @, también contesta ahí/)).toBeOnTheScreen();
  });

  it('says so when who is in its chat could not be read', async () => {
    mockChatError = 'No hay conexión';
    try {
      await render(<AjustesDelAgente />);
      expect(await screen.findByText('No hay conexión')).toBeOnTheScreen();
      expect(screen.queryByText('En su chat')).toBeNull();
    } finally {
      mockChatError = null;
    }
  });

  it('removes the agent only after saying its chat goes too', async () => {
    mockRole = 'owner';
    const { deleteAgent } = jest.requireMock('@ghostaff/shared/services');
    await render(<AjustesDelAgente />);
    await fireEvent.press(await screen.findByText('Quitar del equipo'));
    expect(deleteAgent).not.toHaveBeenCalled();
    expect(screen.getByText('Se borra también su chat, para todos.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Sí, quitar a Cuentas'));
    expect(deleteAgent).toHaveBeenCalledWith({}, 'a1');
  });

  it('never offers to remove the main agent', async () => {
    mockRole = 'owner';
    mockMain = true;
    try {
      await render(<AjustesDelAgente />);
      expect(await screen.findByText('Responde ante')).toBeOnTheScreen();
      expect(screen.queryByText('Quitar del equipo')).toBeNull();
    } finally {
      mockMain = false;
    }
  });

  it('shows an owner every line with its value, and opens each to change it', async () => {
    mockRole = 'owner';
    mockLevel = 'talk';
    await render(<AjustesDelAgente />);
    expect(await screen.findByText('Bea')).toBeOnTheScreen();
    expect(screen.getByText('Cada lunes, 9:30 · Cierre: el día 2 de cada mes, 9:00')).toBeOnTheScreen();
    expect(await screen.findByText('Propietarios, Bea')).toBeOnTheScreen();
    expect(screen.getByText('Google · 1 clave')).toBeOnTheScreen();
    expect(screen.getByText('Quitar del equipo')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Responde ante'));
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/responsable/a1');
    await fireEvent.press(screen.getByText('Quién lo ve'));
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/acceso/a1');
    await fireEvent.press(screen.getByText('Cuándo trabaja'));
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/horario/a1');
  });

  it('opens its scheduled tasks for someone who talks to it but cannot change its timetable', async () => {
    mockRole = 'member';
    mockLevel = 'talk';
    await render(<AjustesDelAgente />);
    await fireEvent.press(await screen.findByText('Cuándo trabaja'));
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/tareas-programadas/a1');
  });

  it('opens a chat agent’s scheduled tasks, which are all its timetable', async () => {
    mockRole = 'owner';
    mockLevel = 'talk';
    mockAgentChange = { runner: 'chat', schedule: null };
    try {
      await render(<AjustesDelAgente />);
      await fireEvent.press(await screen.findByText('Cuándo trabaja'));
      expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/tareas-programadas/a1');
    } finally {
      mockAgentChange = {};
    }
  });
});

describe('opening at once (app-speed.md)', () => {
  const never = () => new Promise<never>(() => {});
  beforeEach(() => {
    mockRole = 'owner';
    mockLevel = 'talk';
    jest.mocked(getAgent).mockClear();
  });

  it('shows the kept agent with its people and tasks before any request answers', async () => {
    writeCache('agents:o1', [agent]);
    writeCache('members:o1', members);
    writeCache('routines:o1:a1', []);
    jest.mocked(listAgents).mockImplementationOnce(never);
    jest.mocked(listMembers).mockImplementationOnce(never);
    jest.mocked(listRoutines).mockImplementationOnce(never);
    await render(<AjustesDelAgente />);
    expect(screen.getByText('Cuentas')).toBeOnTheScreen();
    expect(screen.getByTestId('agent-reports-to')).toHaveTextContent(/Bea/);
    expect(screen.getByText('Cada lunes, 9:30')).toBeOnTheScreen();
    expect(getAgent).not.toHaveBeenCalled();
  });

  it('leaves blank the lines it has nothing kept for, until they are read', async () => {
    writeCache('agents:o1', [{ ...agent, schedule: null }]);
    jest.mocked(listAgents).mockImplementationOnce(never);
    jest.mocked(listMembers).mockImplementationOnce(never);
    jest.mocked(listRoutines).mockImplementationOnce(never);
    await render(<AjustesDelAgente />);
    expect(screen.getByText('Cuentas')).toBeOnTheScreen();
    expect(screen.queryByText('Nadie todavía')).toBeNull();
    expect(screen.queryByText('Solo cuando se lo piden')).toBeNull();
  });

  it('keeps a switch where it was put while an older read of the team is on its way', async () => {
    writeCache('agents:o1', [agent]);
    let answer: (team: never[]) => void = () => {};
    jest.mocked(listAgents).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await render(<AjustesDelAgente />);
    const on = () => screen.getByTestId('agent-fills-spare').props.value;
    await act(async () => fireEvent(screen.getByTestId('agent-fills-spare'), 'valueChange', true));
    expect(setAgentFillsSpare).toHaveBeenLastCalledWith({}, 'a1', true);
    // The read after the change, held too, so only the older one has answered.
    let reread: (team: never[]) => void = () => {};
    jest.mocked(listAgents).mockImplementationOnce(() => new Promise((resolve) => (reread = resolve)));
    await act(async () => answer([agent] as never[]));
    expect(on()).toBe(true);
    await act(async () => reread([{ ...agent, fillsSpare: true }] as never[]));
    expect(on()).toBe(true);
  });

  it('puts the switch back and says why when the database refuses', async () => {
    jest.mocked(setAgentFillsSpare).mockRejectedValueOnce(new Error('boom'));
    await render(<AjustesDelAgente />);
    await act(async () => fireEvent(await screen.findByTestId('agent-fills-spare'), 'valueChange', true));
    expect(screen.getByTestId('agent-fills-spare').props.value).toBe(false);
  });
});

describe('what an agent decides alone, on its sheet (approvals-and-autonomy.md)', () => {
  it('says it in a line, of this agent only, and opens it for anyone who sees it', async () => {
    mockRole = 'member';
    mockLevel = 'read';
    mockRules = [{ decisionId: 'd1', agentId: 'a1' }, { decisionId: 'd2', agentId: 'a2' }];
    await render(<AjustesDelAgente />);
    expect(await screen.findByText('Lo hace salvo veto en 2 cosas · 1 regla firmada')).toBeOnTheScreen();
    mockRules = [];
    fireEvent.press(screen.getByText('Qué decide solo'));
    expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/autonomia/a1');
  });

  it('says it could not be read rather than a level that may be false', async () => {
    const before = mockAutonomy;
    mockAutonomy = 'fail';
    try {
      await render(<AjustesDelAgente />);
      expect(await screen.findByText('No se ha podido leer')).toBeOnTheScreen();
      expect(screen.getByText('Bea')).toBeOnTheScreen();
    } finally {
      mockAutonomy = before;
    }
  });
});

describe('the sheet’s lines', () => {
  it('says when it works, from its own timetable and its live tasks', () => {
    expect(whenLine({ schedule: null }, [])).toBe('Solo cuando se lo piden');
    expect(whenLine({ schedule: '*/5 * * * *' }, [])).toBe('Con su propio horario');
    const task = { title: 'A', paused: false, kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7], monthDay: null, hour: 8, minute: 0 } as never;
    const paused = { ...(task as object), paused: true } as never;
    expect(whenLine({ schedule: null }, [task, paused])).toBe('A: cada día, 8:00');
    expect(whenLine({ schedule: '0 10 * * *' }, [task, task])).toBe('Cada día, 10:00 · 2 tareas programadas');
    expect(whenLine({ schedule: '0 8-20/2 * * 1,2,3,4,5' }, [])).toBe('Cada 2 horas, de 8:00 a 20:00, de lunes a viernes');
  });

  it('says what it works with', () => {
    expect(toolsLine({ accounts: null, secrets: {} })).toBe('Todas salvo bancos y brokers');
    expect(toolsLine({ accounts: [], secrets: { A: 'x', B: 'x', C: 'y' } })).toBe('Ninguna cuenta · 2 claves');
  });

  it('says who sees it', () => {
    const owner = { userId: 'u1', displayName: 'Ana', role: 'owner', level: 'talk', isDefault: false } as const;
    const p = (n: string, level: 'none' | 'read') => ({ userId: n, displayName: n, role: 'member' as const, level, isDefault: false });
    expect(seenLine([owner, p('Bea', 'none')])).toBe('Solo quien es propietario');
    expect(seenLine([owner, p('Bea', 'read'), p('Carla', 'read')])).toBe('Propietarios, Bea y Carla');
    expect(seenLine([owner, p('Bea', 'read'), p('Carla', 'read'), p('Dani', 'read')])).toBe('Propietarios, Bea y 2 personas más');
  });

  describe('who is under it and whom it answers to (agents-under-agents.md, decision 10)', () => {
    const correo = { id: 'h1', orgId: 'o1', name: 'Correo', ghost: 'redes', runner: 'ghostaff', reportsTo: null, reportsToAgent: 'a1' };
    afterEach(() => {
      mockTeamAgents = [];
      mockAgentChange = {};
    });

    it('shows no «A su cargo» to a member when nobody is under it', async () => {
      mockRole = 'member';
      mockLevel = 'read';
      mockTeamAgents = [];
      await render(<AjustesDelAgente />);
      expect(await screen.findByText('Bea')).toBeOnTheScreen();
      expect(screen.queryByText('A su cargo')).toBeNull();
      expect(screen.queryByText('Poner a alguien a su cargo')).toBeNull();
    });

    it('keeps the other lines when the team can’t be read, and says only that one is unknown', async () => {
      mockRole = 'owner';
      mockLevel = 'talk';
      mockTeamAgents = 'fail';
      await render(<AjustesDelAgente />);
      expect(await screen.findByText('No se ha podido leer quién está a cargo de Cuentas.')).toBeOnTheScreen();
      expect(screen.getByTestId('agent-reports-to')).toHaveTextContent(/Bea/);
    });

    it('says the agent it answers to when it is a helper', async () => {
      mockRole = 'member';
      mockLevel = 'read';
      mockAgentChange = { reportsTo: null, reportsToAgent: 'd1' };
      mockTeamAgents = [{ id: 'd1', orgId: 'o1', name: 'Dirección', ghost: 'secretaria', runner: 'chat', reportsTo: 'u1', reportsToAgent: null }];
      await render(<AjustesDelAgente />);
      expect(await screen.findByText('Dirección')).toBeOnTheScreen();
      expect(screen.getByText(/le llega primero a Dirección/)).toBeOnTheScreen();
    });

    it('lists its helpers, each opening its chat, and lets an owner put someone under it', async () => {
      mockRole = 'owner';
      mockLevel = 'talk';
      mockTeamAgents = [correo];
      await render(<AjustesDelAgente />);
      await fireEvent.press(await screen.findByText('Correo'));
      expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/chat/h1');
      await fireEvent.press(screen.getByText('Poner a alguien a su cargo'));
      expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith('/a-su-cargo/a1');
    });
  });
});
