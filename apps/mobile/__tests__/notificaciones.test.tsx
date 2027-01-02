import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Notificaciones from '@/app/(app)/(tabs)/empresa/notificaciones';
import NotificacionesDeUnEspacio from '@/app/(app)/(tabs)/empresa/notificaciones/[org]';
import HoraDelResumen from '@/app/(app)/(tabs)/empresa/notificaciones/hora';
import PreguntasAlDia from '@/app/(app)/(tabs)/empresa/notificaciones/preguntas';
import NotificacionesDelAgente from '@/app/(app)/agente/[id]/notificaciones';

// «Notificaciones» under Tu cuenta, a space's switches and an agent's (decision-notifications.md, «Settings»).

type Settings = {
  paused: boolean;
  dailyHour: number;
  mutes: Array<{ orgId: string; agentId: string | null; kind: string }>;
  follows: Array<{ orgId: string; agentId: string; on: boolean }>;
  chatMutes: Array<{ orgId: string; agentId: string | null; until: string | null }>;
  avisoMutes: string[];
  programBells: string[];
};
type Aviso = { id: string; orgId: string; agentId: string; key: string; label: string; createdBy: string | null };
let mockAvisos: Aviso[];
let mockPrograms: unknown[] = [];
let mockSettings: Settings;
let mockADay: number | null;
let mockParams: Record<string, string> = {};
const company = { id: 'o1', slug: 'panaderia', name: 'Panadería', kind: 'company', role: 'member', displayName: 'Bea' };
const personal = { id: 'p1', slug: 'personal', name: 'Personal', kind: 'personal', role: 'owner', displayName: 'Bea' };
// Redes answers to Bea, who is signed in: she hears it unless she switches it off.
const redes = { id: 'a2', orgId: 'o1', name: 'Redes', ghost: 'redes', department: 'marketing', runner: 'chat', isMain: false, reportsTo: 'u-bea' };

jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/haptics', () => ({ selection: jest.fn() }));
jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: (f: () => void) => require('react').useEffect(f, [f]),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: company, organizations: [company, personal] }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u-bea' } } }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getPushSettings: jest.fn(async () => mockSettings),
    setPushSwitch: jest.fn(async () => undefined),
    setAgentFollow: jest.fn(async () => undefined),
    setPushPaused: jest.fn(async () => undefined),
    setDailyPushHour: jest.fn(async () => undefined),
    getQuestionsADay: jest.fn(async () => mockADay),
    setQuestionsADay: jest.fn(async () => undefined),
    listAgents: jest.fn(async () => [redes]),
    getAgent: jest.fn(async () => redes),
    listAgentAvisos: jest.fn(async () => mockAvisos),
    listPrograms: jest.fn(async () => mockPrograms),
    setProgramBell: jest.fn(async () => undefined),
    setAvisoSwitch: jest.fn(async () => undefined),
    deleteAgentAviso: jest.fn(async () => undefined),
  }),
);
const services = jest.requireMock('@ghostaff/shared/services');
const { router } = jest.requireMock('expo-router');

beforeEach(() => {
  mockSettings = { paused: false, dailyHour: 9, mutes: [], follows: [], chatMutes: [], avisoMutes: [], programBells: [] };
  mockAvisos = [];
  mockPrograms = [];
  mockADay = null;
  mockParams = {};
  jest.clearAllMocks();
});

describe('Notificaciones', () => {
  it('starts with everything on, the summary at 9 and each space to open', async () => {
    await render(<Notificaciones />);
    expect(await screen.findByText('9:00')).toBeOnTheScreen();
    expect(screen.getByTestId('push-all').props.value).toBe(true);
    fireEvent.press(screen.getByText('Personal'));
    expect(router.push).toHaveBeenCalledWith('/empresa/notificaciones/p1');
  });

  it('turns everything off at once, and says so', async () => {
    await render(<Notificaciones />);
    await act(async () => fireEvent(await screen.findByTestId('push-all'), 'valueChange', false));
    expect(services.setPushPaused).toHaveBeenCalledWith({}, true);
    expect(screen.getByText('Ahora no te llega ningún aviso.')).toBeOnTheScreen();
    expect(screen.queryByText('Panadería')).toBeNull();
  });

  it('shows the switch back and the error when the database refuses', async () => {
    services.setPushPaused.mockRejectedValueOnce(new Error('sin red'));
    await render(<Notificaciones />);
    await act(async () => fireEvent(await screen.findByTestId('push-all'), 'valueChange', false));
    await waitFor(() => expect(screen.getByTestId('push-all').props.value).toBe(true));
    expect(services.getPushSettings).toHaveBeenCalledTimes(2);
  });

  it('marks a space switched off', async () => {
    mockSettings.mutes = [{ orgId: 'o1', agentId: null, kind: 'all' }];
    await render(<Notificaciones />);
    expect(await screen.findByText('Apagados')).toBeOnTheScreen();
  });
});

describe('a programme’s bell among a space’s switches (escuchar.md, decision 9)', () => {
  it('starts off, and turns on for the person', async () => {
    mockPrograms = [{ id: 'pr1', orgId: 'o1', agentId: 'a2', agent: null, name: 'La Mesa', description: null, cover: null, episodes: [] }];
    mockParams = { org: 'o1' };
    await render(<NotificacionesDeUnEspacio />);
    const row = await screen.findByTestId('push-program-pr1');
    expect(row.props.value).toBe(false);
    await act(async () => fireEvent(row, 'valueChange', true));
    expect(services.setProgramBell).toHaveBeenCalledWith({}, 'pr1', true);
    expect(screen.getByTestId('push-program-pr1').props.value).toBe(true);
  });
});

describe('questions a day', () => {
  it('has a row where a space has the limit, also with every push off, and none elsewhere', async () => {
    const { unmount } = await render(<Notificaciones />);
    expect(await screen.findByText('9:00')).toBeOnTheScreen();
    expect(screen.queryByTestId('questions-a-day')).toBeNull();
    await unmount();
    mockADay = 5;
    mockSettings.paused = true;
    await render(<Notificaciones />);
    expect(services.getQuestionsADay).toHaveBeenCalledWith({}, ['o1', 'p1']);
    fireEvent.press(await screen.findByTestId('questions-a-day'));
    expect(router.push).toHaveBeenCalledWith('/empresa/notificaciones/preguntas');
  });

  it('keeps the number chosen and goes back', async () => {
    mockADay = 5;
    await render(<PreguntasAlDia />);
    expect((await screen.findByTestId('questions-a-day-5')).props.accessibilityState).toMatchObject({ checked: true });
    await act(async () => fireEvent.press(screen.getByTestId('questions-a-day-3')));
    expect(services.setQuestionsADay).toHaveBeenCalledWith({}, 3);
    expect(router.back).toHaveBeenCalled();
  });

  it('stays with the old number, saying why, when it isn\'t kept', async () => {
    mockADay = 5;
    services.setQuestionsADay.mockRejectedValueOnce(new Error('sin red'));
    await render(<PreguntasAlDia />);
    await act(async () => fireEvent.press(await screen.findByTestId('questions-a-day-3')));
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByTestId('questions-a-day-5').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText(/Prueba otra vez/)).toBeOnTheScreen();
  });

  it('goes back once, however many quick taps', async () => {
    mockADay = 5;
    let kept = () => {};
    services.setQuestionsADay.mockImplementationOnce(() => new Promise<void>((yes) => (kept = yes)));
    await render(<PreguntasAlDia />);
    await act(async () => fireEvent.press(await screen.findByTestId('questions-a-day-3')));
    await act(async () => fireEvent.press(screen.getByTestId('questions-a-day-4')));
    await act(async () => kept());
    expect(services.setQuestionsADay).toHaveBeenCalledTimes(1);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('questions-a-day-3').props.accessibilityState).toMatchObject({ checked: true });
  });
});

describe('the summary\'s hour', () => {
  it('saves the hour chosen and goes back', async () => {
    await render(<HoraDelResumen />);
    await act(async () => fireEvent.press(await screen.findByText('7:00')));
    expect(services.setDailyPushHour).toHaveBeenCalledWith({}, 7);
    expect(router.back).toHaveBeenCalled();
  });

  it('stays, saying why, when the hour isn\'t kept', async () => {
    services.setDailyPushHour.mockRejectedValueOnce(new Error('sin red'));
    await render(<HoraDelResumen />);
    await act(async () => fireEvent.press(await screen.findByText('7:00')));
    expect(router.back).not.toHaveBeenCalled();
    // The hour goes back to what the database holds.
    expect(services.getPushSettings).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByTestId('push-hour-9').props.accessibilityState).toMatchObject({ checked: true }));
  });
});

describe('a space\'s notifications', () => {
  it('switches a company\'s General off, and lists its agents with what each sends', async () => {
    mockParams = { org: 'o1' };
    mockSettings.mutes = [{ orgId: 'o1', agentId: 'a2', kind: 'reply' }];
    await render(<NotificacionesDeUnEspacio />);
    expect(await screen.findByText('Solo fallos')).toBeOnTheScreen();
    await act(async () => fireEvent(screen.getByTestId('push-org-general'), 'valueChange', false));
    expect(services.setPushSwitch).toHaveBeenCalledWith({}, { orgId: 'o1', agentId: null, kind: 'general', on: false });
    fireEvent.press(screen.getByText('Redes'));
    expect(router.push).toHaveBeenCalledWith('/agente/a2/notificaciones');
  });

  it('has no General in a personal space', async () => {
    mockParams = { org: 'p1' };
    await render(<NotificacionesDeUnEspacio />);
    expect(await screen.findByTestId('push-org-daily')).toBeOnTheScreen();
    expect(screen.queryByTestId('push-org-general')).toBeNull();
  });

  it('hides the rest while the whole space is off', async () => {
    mockParams = { org: 'o1' };
    mockSettings.mutes = [{ orgId: 'o1', agentId: null, kind: 'all' }];
    await render(<NotificacionesDeUnEspacio />);
    expect(await screen.findByText('No te llega nada de Panadería.')).toBeOnTheScreen();
    expect(screen.queryByTestId('push-org-daily')).toBeNull();
  });
});

describe('General silenced from Equipo', () => {
  it('says so under General\'s switch, which stays on', async () => {
    mockParams = { org: 'o1' };
    mockSettings.chatMutes = [{ orgId: 'o1', agentId: null, until: null }];
    await render(<NotificacionesDeUnEspacio />);
    expect(await screen.findByText('Has silenciado el chat General para siempre: no te llega nada de él. Mantén pulsada su tarjeta en Equipo para quitarlo.')).toBeOnTheScreen();
    expect(screen.getByTestId('push-org-general').props.value).toBe(true);
  });

  it('says nothing when another space\'s General is silenced', async () => {
    mockParams = { org: 'o1' };
    mockSettings.chatMutes = [{ orgId: 'p1', agentId: null, until: null }];
    await render(<NotificacionesDeUnEspacio />);
    expect(await screen.findByTestId('push-org-general')).toBeOnTheScreen();
    expect(screen.queryByText(/Has silenciado/)).toBeNull();
  });
});

describe('an agent\'s notifications', () => {
  it('switches its answers and its failures apart', async () => {
    mockParams = { id: 'a2' };
    await render(<NotificacionesDelAgente />);
    await act(async () => fireEvent(await screen.findByTestId('push-agent-failed'), 'valueChange', false));
    expect(services.setPushSwitch).toHaveBeenCalledWith({}, { orgId: 'o1', agentId: 'a2', kind: 'failed', on: false });
    expect(screen.getByTestId('push-agent-reply').props.value).toBe(true);
    expect(screen.getByTestId('push-agent-failed').props.value).toBe(false);
  });

  it('hears an agent that answers to her by default, and switches it off', async () => {
    mockParams = { id: 'a2' };
    await render(<NotificacionesDelAgente />);
    expect(await screen.findByText('Te llega lo que Redes dice en su chat.')).toBeOnTheScreen();
    await act(async () => fireEvent(screen.getByTestId('push-agent-follow'), 'valueChange', false));
    expect(services.setAgentFollow).toHaveBeenCalledWith({}, 'a2', false);
    expect(screen.getByText('Solo te llega lo que Redes te contesta a ti, o si te nombra.')).toBeOnTheScreen();
  });

  it('marks an agent she chose not to hear in its space', async () => {
    mockParams = { org: 'o1' };
    mockSettings.follows = [{ orgId: 'o1', agentId: 'a2', on: false }];
    await render(<NotificacionesDeUnEspacio />);
    expect(await screen.findByText('Solo si le preguntas')).toBeOnTheScreen();
  });

  it('says when its space is off', async () => {
    mockParams = { id: 'a2' };
    mockSettings.mutes = [{ orgId: 'o1', agentId: null, kind: 'all' }];
    await render(<NotificacionesDelAgente />);
    expect(await screen.findByText('Tienes apagados los avisos de Panadería: no te llega nada de Redes.')).toBeOnTheScreen();
  });

  it('says when its chat is silenced from Equipo', async () => {
    mockParams = { id: 'a2' };
    mockSettings.chatMutes = [{ orgId: 'o1', agentId: 'a2', until: null }];
    await render(<NotificacionesDelAgente />);
    expect(await screen.findByText('Has silenciado este chat para siempre: no te llega nada de Redes. Mantén pulsada su tarjeta en Equipo para quitarlo.')).toBeOnTheScreen();
  });
});

describe('an agent\'s avisos (agent-pings.md)', () => {
  const release = { id: 'v1', orgId: 'o1', agentId: 'a2', key: 'release-publicada', label: 'Release publicada', createdBy: 'u-bea' };
  const reel = { id: 'v2', orgId: 'o1', agentId: 'a2', key: 'reel-publicado', label: 'Reel publicado', createdBy: 'u-ana' };

  it('says how to get one when the agent has none', async () => {
    mockParams = { id: 'a2' };
    await render(<NotificacionesDelAgente />);
    expect(await screen.findByText('Pídele a Redes en su chat que te avise de algo («avísame cuando…») y aparecerá aquí.')).toBeOnTheScreen();
  });

  it('switches one off for her, and keeps the other on', async () => {
    mockParams = { id: 'a2' };
    mockAvisos = [release, reel];
    mockSettings.avisoMutes = ['v2'];
    await render(<NotificacionesDelAgente />);
    expect((await screen.findByTestId('push-aviso-reel-publicado')).props.value).toBe(false);
    await act(async () => fireEvent(screen.getByTestId('push-aviso-release-publicada'), 'valueChange', false));
    expect(services.setAvisoSwitch).toHaveBeenCalledWith({}, 'v1', false);
    expect(screen.getByTestId('push-aviso-release-publicada').props.value).toBe(false);
  });

  it('deletes the one she made, after she confirms, and offers no delete for another member\'s', async () => {
    mockParams = { id: 'a2' };
    mockAvisos = [release, reel];
    await render(<NotificacionesDelAgente />);
    const del = await screen.findByTestId('aviso-delete-release-publicada');
    await act(async () => fireEvent.press(del));
    expect(services.deleteAgentAviso).not.toHaveBeenCalled();
    expect(screen.queryByTestId('aviso-delete-reel-publicado')).toBeNull();
    await act(async () => fireEvent.press(await screen.findByTestId('aviso-delete-confirm-release-publicada')));
    expect(services.deleteAgentAviso).toHaveBeenCalledWith({}, 'v1');
    await waitFor(() => expect(screen.queryByTestId('push-aviso-release-publicada')).toBeNull());
  });
});
