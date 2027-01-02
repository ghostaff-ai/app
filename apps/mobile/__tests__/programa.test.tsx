import { describeError, type Episode, type Program } from '@ghostaff/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ProgramScreen from '@/app/(app)/programa/[id]';
import { cacheWritten, clearCache, setCacheOwner, writeCache } from '@/lib/cache';
import type { Track } from '@/lib/player';

// A programme's page (escuchar.md, decision 2): its cover and description, its episodes newest first, each with
// its title, state and day, played in the language chosen beside «Episodios»; who may talk to its agent may
// rename it and delete an episode from the three dots (decision 6), and who may only see it can't.

const episode = (id: string, day: string, progress: Episode['progress'], langs = ['es', 'en']): Episode => ({
  id,
  programId: 'p1',
  number: Number(id.slice(1)),
  title: `Episodio ${id}`,
  publishedOn: day,
  summary: `Lo que cuenta ${id}.`,
  audios: langs.map((lang) => ({ lang, path: `o/t/${id}-${lang}.mp3`, mediaType: 'audio/mpeg', durationMs: null, sections: [] })),
  scriptPath: null,
  decisionRecordId: null,
  progress,
});
let mockPrograms: Program[] | Promise<Program[]> = [];
let mockLevel = 'talk';
let mockLink: { episodio?: string; comentario?: string } = {};
const mockSetParams = jest.fn();
const mockRename = jest.fn(async (..._: unknown[]) => {});
const mockDelete = jest.fn(async (..._: unknown[]) => {});
const mockBell = jest.fn(async (..._: unknown[]) => {});
const settingsOf = (over: object = {}) => ({ paused: false, dailyHour: 9, mutes: [], follows: [], chatMutes: [], avisoMutes: [], programBells: [] as string[], ...over });
let mockSettings = settingsOf();
let mockPermission = 'granted';
const mockAsk = jest.fn(async () => mockPermission);
jest.mock('@/lib/push/PushProvider', () => ({ usePush: () => ({ permission: mockPermission, ask: mockAsk }) }));
jest.mock('@/lib/haptics', () => ({ ...jest.requireActual('@/lib/haptics'), selection: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listPrograms: async () => mockPrograms,
    myAgentLevels: async () => ({ 'a-prod': mockLevel }),
    renameProgram: (...a: unknown[]) => mockRename(...a),
    deleteEpisode: (...a: unknown[]) => mockDelete(...a),
    getPushSettings: async () => mockSettings,
    setProgramBell: (...a: unknown[]) => mockBell(...a),
    fileUrl: async (_: unknown, path: string) => `https://files.test/${path}`,
  }),
);
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return {
    useLocalSearchParams: () => ({ id: 'p1', ...mockLink }),
    useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]),
    Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true, setParams: (p: object) => mockSetParams(p) },
    // The header's right side, drawn in place so its three dots can be pressed.
    Stack: { Screen: ({ options }: { options?: { headerRight?: () => unknown } }) => options?.headerRight?.() ?? null },
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' } }) }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => false }));
const mockPlay = jest.fn(async (_: Track) => {});
const mockCue = jest.fn();
const mockOpenSheet = jest.fn();
jest.mock('@/components/player/NowPlaying', () => ({ ...jest.requireActual('@/components/player/NowPlaying'), openFullPlayer: (c?: string) => mockOpenSheet(c) }));
jest.mock('@/lib/player', () => ({
  ...jest.requireActual('@/lib/player'),
  player: { play: (t: Track) => mockPlay(t), cue: (t: Track) => mockCue(t) },
}));

const noNetwork = new Error('Network request failed');
const laMesa = (): Program => ({
  id: 'p1',
  orgId: 'o',
  agentId: 'a-prod',
  agent: { name: 'Productor', ghost: 'base' },
  name: 'La Mesa',
  description: 'La semana de la empresa, contada por dos voces.',
  cover: null,
  episodes: [
    episode('e3', '2026-12-14', null),
    episode('e2', '2026-12-07', { positionMs: 501_000, heard: false, lang: 'en', durationMs: 1_002_000 }),
    episode('e1', '2026-11-30', { positionMs: 0, heard: true, lang: 'es', durationMs: 1_000_000 }),
  ],
});

beforeEach(async () => {
  await cacheWritten();
  await clearCache();
  setCacheOwner('u');
  jest.clearAllMocks();
  mockLevel = 'talk';
  mockSettings = settingsOf();
  mockPermission = 'granted';
  mockPrograms = [laMesa()];
});

/** From the three dots, the programme's new name typed and saved. */
async function rename(to: string) {
  await fireEvent.press(await screen.findByTestId('chat-menu'));
  await fireEvent.press(screen.getByTestId('chat-menu-rename'));
  await fireEvent.changeText(screen.getByLabelText('Nombre del programa'), to);
  await act(async () => fireEvent.press(screen.getByText('Guardar')));
}

describe('a programme’s page', () => {
  it('shows its description, and its episodes newest first, each with its number, day, title, what it is about and where the person is in it', async () => {
    await render(<ProgramScreen />);
    expect(await screen.findByText('La Mesa')).toBeTruthy();
    // Its name once: the cover draws no words. Its agent isn't named (Álvaro, 2026-12-19).
    expect(screen.getAllByText('La Mesa')).toHaveLength(1);
    expect(screen.queryByText('Productor')).toBeNull();
    expect(screen.getByTestId('program-description')).toHaveTextContent('La semana de la empresa, contada por dos voces.');
    // No «Seguir» button, and no hint to hold an episode: deleting is in the three dots.
    expect(screen.queryByTestId('program-resume')).toBeNull();
    expect(screen.queryByText('Mantén pulsado un episodio para borrarlo.')).toBeNull();
    expect(screen.getAllByTestId('episode-number').map((n) => n.props.children)).toEqual(['Episodio 3 · 14 dic', 'Episodio 2 · 7 dic', 'Episodio 1 · 30 nov']);
    expect(screen.getAllByTestId('episode-summary').map((n) => n.props.children)).toEqual(['Lo que cuenta e3.', 'Lo que cuenta e2.', 'Lo que cuenta e1.']);
    expect(screen.getAllByTestId('episode-time').map((n) => n.props.children)).toEqual(['Nuevo', 'Quedan 8 min', 'Escuchado']);
    expect(screen.getAllByTestId(/^episode-row-/).map((n) => n.props.testID)).toEqual(['episode-row-2026-12-14', 'episode-row-2026-12-07', 'episode-row-2026-11-30']);
    expect(screen.getByLabelText('Escuchar «3. Episodio e3», 14 dic, nuevo')).toBeTruthy();
    expect(screen.getByLabelText('Escuchar «2. Episodio e2», 7 dic, a medias, quedan 8 min')).toBeTruthy();
    expect(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, escuchado')).toBeTruthy();
    expect(screen.getAllByTestId('episode-new')).toHaveLength(1);
    // Halfway: a line of how far, from its kept length.
    expect(screen.getByTestId('episode-progress-fill').props.style).toMatchObject({ width: '50%' });
    expect(screen.queryByTestId('cover-picture')).toBeNull();
  });

  it('says «A medias» in words for a place kept before its length was', async () => {
    mockPrograms = [{ ...laMesa(), episodes: [episode('e2', '2026-12-07', { positionMs: 501_000, heard: false, lang: 'en', durationMs: null })] }];
    await render(<ProgramScreen />);
    expect(await screen.findByText('A medias')).toBeTruthy();
    expect(screen.queryByTestId('episode-progress')).toBeNull();
  });

  it('says how long an episode is before it was ever played, in the language chosen, and what is left from its file’s length', async () => {
    const long = (e: Episode, ms: Record<string, number>): Episode => ({ ...e, audios: e.audios.map((a) => ({ ...a, durationMs: ms[a.lang]! })) });
    mockPrograms = [
      {
        ...laMesa(),
        episodes: [
          long(episode('e3', '2026-12-14', null), { es: 598_786, en: 720_000 }),
          long(episode('e2', '2026-12-07', { positionMs: 550_000, heard: false, lang: 'es', durationMs: null }), { es: 600_000, en: 720_000 }),
        ],
      },
    ];
    await render(<ProgramScreen />);
    await fireEvent.press(await screen.findByLabelText('Escuchar en ES'));
    const times = () => screen.getAllByTestId('episode-time').map((n) => n.props.children);
    expect(times()).toEqual(['10 min', 'Queda 1 min']);
    expect(screen.getByTestId('episode-progress-fill').props.style).toMatchObject({ width: '92%' });
    await fireEvent.press(screen.getByLabelText('Escuchar en EN'));
    // What is left is of the language it was heard in.
    expect(times()).toEqual(['12 min', 'Queda 1 min']);
  });

  it('draws the cover its agent made, when it has one', async () => {
    mockPrograms = [{ ...laMesa(), cover: 'o/t/m/portada.png' }];
    await render(<ProgramScreen />);
    const picture = await screen.findByTestId('cover-picture');
    expect(picture.props.source).toEqual({ uri: 'https://files.test/o/t/m/portada.png' });
  });

  it('plays an episode in the language chosen, from its start when it was heard, and raises the full player', async () => {
    await render(<ProgramScreen />);
    await fireEvent.press(await screen.findByLabelText('Escuchar en ES'));
    await fireEvent.press(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, escuchado'));
    expect(mockPlay).toHaveBeenCalledWith(expect.objectContaining({ path: 'o/t/e1-es.mp3', episode: expect.objectContaining({ lang: 'es', startAt: 0 }) }));
    expect(mockOpenSheet).toHaveBeenCalledTimes(1);
  });

  it('has no language switch when its episodes come in one', async () => {
    mockPrograms = [{ ...laMesa(), episodes: [episode('e3', '2026-12-14', null, ['es'])] }];
    await render(<ProgramScreen />);
    await screen.findByText('La Mesa');
    expect(screen.queryByLabelText('Idioma')).toBeNull();
  });

  it('lets who may talk to its agent rename it and delete an episode', async () => {
    await render(<ProgramScreen />);
    await fireEvent.press(await screen.findByTestId('chat-menu'));
    await fireEvent.press(screen.getByTestId('chat-menu-rename'));
    await fireEvent.changeText(screen.getByLabelText('Nombre del programa'), 'La Mesa de los lunes');
    await fireEvent.press(screen.getByText('Guardar'));
    await waitFor(() => expect(mockRename).toHaveBeenCalledWith({}, 'p1', 'La Mesa de los lunes'));
    await waitFor(() => expect(screen.queryByLabelText('Nombre del programa')).toBeNull());

    expect(screen.queryByTestId('episode-delete-2026-11-30')).toBeNull();
    await fireEvent.press(screen.getByTestId('chat-menu'));
    await fireEvent.press(screen.getByTestId('chat-menu-delete'));
    await fireEvent.press(screen.getByTestId('episode-delete-2026-11-30'));
    expect(screen.getByText('¿Borrar este episodio? Desaparece para todos.')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText('Borrar')));
    expect(mockDelete).toHaveBeenCalledWith({}, 'e1');
  });

  it('shows the new name at once, and the old one again with why if it is refused (AGENTS.md, «It feels instant»)', async () => {
    let refuse: (e: Error) => void = () => {};
    mockRename.mockImplementationOnce(() => new Promise((_, rej) => (refuse = rej)));
    await render(<ProgramScreen />);
    await fireEvent.press(await screen.findByTestId('chat-menu'));
    await fireEvent.press(screen.getByTestId('chat-menu-rename'));
    await fireEvent.changeText(screen.getByLabelText('Nombre del programa'), 'La Mesa de los lunes');
    await fireEvent.press(screen.getByText('Guardar'));
    expect(screen.queryByLabelText('Nombre del programa')).toBeNull();
    expect(screen.getByText('La Mesa de los lunes')).toBeTruthy();
    await act(async () => refuse(new Error('sin red')));
    expect(await screen.findByText('La Mesa')).toBeTruthy();
    expect(screen.queryByText('La Mesa de los lunes')).toBeNull();
  });

  it('says why a new name was refused until the next try, though the list reads fine after', async () => {
    mockRename.mockRejectedValueOnce(noNetwork);
    await render(<ProgramScreen />);
    await rename('La Mesa de los lunes');
    expect(await screen.findByText(describeError(noNetwork).text)).toBeTruthy();
    await rename('La Mesa de hoy');
    await waitFor(() => expect(screen.queryByText(describeError(noNetwork).text)).toBeNull());
  });

  it('opens at once with what it had, while the list is read again', async () => {
    writeCache('programs:o', [laMesa()]);
    let land: (list: Program[]) => void = () => {};
    mockPrograms = new Promise((r) => (land = r));
    await render(<ProgramScreen />);
    expect(screen.getByText('La Mesa')).toBeTruthy();
    await act(async () => land([laMesa()]));
  });

  it('keeps a new name and a deletion when a read from before them lands after', async () => {
    writeCache('programs:o', [laMesa()]);
    let land: (list: Program[]) => void = () => {};
    mockPrograms = new Promise((r) => (land = r));
    await render(<ProgramScreen />);
    await rename('La Mesa de los lunes');
    await fireEvent.press(screen.getByTestId('chat-menu'));
    await fireEvent.press(screen.getByTestId('chat-menu-delete'));
    await fireEvent.press(screen.getByTestId('episode-delete-2026-11-30'));
    await act(async () => fireEvent.press(screen.getByText('Borrar')));
    expect(screen.queryByTestId('episode-row-2026-11-30')).toBeNull();
    // From before both; the read after them has yet to answer.
    let next: (list: Program[]) => void = () => {};
    mockPrograms = new Promise((r) => (next = r));
    await act(async () => land([laMesa()]));
    expect(screen.getByText('La Mesa de los lunes')).toBeTruthy();
    expect(screen.queryByTestId('episode-row-2026-11-30')).toBeNull();
    // Then the database's word stands.
    const [now] = [laMesa()];
    await act(async () => next([{ ...now, name: 'La Mesa de Ana', episodes: now.episodes.slice(0, 2) }]));
    expect(screen.getByText('La Mesa de Ana')).toBeTruthy();
  });

  it('keeps an episode the database would not delete, and says why', async () => {
    mockDelete.mockRejectedValueOnce(noNetwork);
    await render(<ProgramScreen />);
    await fireEvent.press(await screen.findByTestId('chat-menu'));
    await fireEvent.press(screen.getByTestId('chat-menu-delete'));
    await fireEvent.press(screen.getByTestId('episode-delete-2026-11-30'));
    await act(async () => fireEvent.press(screen.getByText('Borrar')));
    expect(screen.getByTestId('episode-row-2026-11-30')).toBeTruthy();
    expect(screen.getByText(describeError(noNetwork).text)).toBeTruthy();
  });

  it('shows who may only see it neither renaming nor deleting', async () => {
    mockLevel = 'read';
    await render(<ProgramScreen />);
    await screen.findByText('La Mesa');
    await waitFor(() => expect(screen.queryByTestId('chat-menu')).toBeNull());
    expect(screen.queryByTestId('episode-delete-2026-11-30')).toBeNull();
  });

  it('says so when the programme is gone', async () => {
    mockPrograms = [];
    await render(<ProgramScreen />);
    expect(await screen.findByText('Este programa ya no está')).toBeTruthy();
  });

  it('opened from a push about a comment, shows its episode at the comment without playing it, once', async () => {
    mockPrograms = [laMesa()];
    const linked = laMesa().episodes[0]!;
    mockLink = { episodio: linked.id, comentario: 'c9' };
    await render(<ProgramScreen />);
    await waitFor(() => expect(mockOpenSheet).toHaveBeenCalledWith('c9'));
    mockLink = {};
    expect(mockCue.mock.calls[0]![0].episode).toMatchObject({ id: linked.id, agentId: 'a-prod', title: linked.title });
    expect(mockPlay).not.toHaveBeenCalled();
    expect(mockSetParams).toHaveBeenCalledWith({ episodio: undefined, comentario: undefined });
  });
});

describe('its bell (decision 9)', () => {
  const bell = () => screen.findByTestId('program-bell');
  const checked = () => screen.getByTestId('program-bell').props.accessibilityState.checked;

  it('starts off and turns on at once, for who may only see its agent too', async () => {
    mockLevel = 'read';
    let stored = () => {};
    mockBell.mockImplementationOnce(() => new Promise<void>((r) => (stored = r)));
    await render(<ProgramScreen />);
    await fireEvent.press(await bell());
    expect(checked()).toBe(true);
    expect(mockBell).toHaveBeenCalledWith({}, 'p1', true);
    expect(mockAsk).not.toHaveBeenCalled();
    expect(screen.queryByTestId('bell-blocked')).toBeNull();
    await act(async () => stored());
    expect(checked()).toBe(true);
  });

  it('turns off', async () => {
    mockSettings = settingsOf({ programBells: ['p1'] });
    await render(<ProgramScreen />);
    await fireEvent.press(await bell());
    expect(mockBell).toHaveBeenCalledWith({}, 'p1', false);
    expect(checked()).toBe(false);
  });

  it('goes back and says why when the database refuses', async () => {
    mockBell.mockRejectedValueOnce(noNetwork);
    await render(<ProgramScreen />);
    await fireEvent.press(await bell());
    await waitFor(() => expect(checked()).toBe(false));
  });

  it('asks for the phone’s permission where it never was, and says so if it isn’t given', async () => {
    mockPermission = 'undetermined';
    await render(<ProgramScreen />);
    await fireEvent.press(await bell());
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Este móvil aún no deja que Ghostaff te avise.')).toBeTruthy();
  });

  it.each([
    ['the phone says no', 'denied', {}, 'Este móvil no deja que Ghostaff te avise.'],
    ['everything is paused', 'granted', { paused: true }, 'Tienes todos los avisos apagados.'],
    ['the space is off', 'granted', { mutes: [{ orgId: 'o', agentId: null, kind: 'all' }] }, 'Tienes apagados los avisos de este espacio.'],
  ])('on, says nothing will come when %s', async (_, permission, over, text) => {
    mockPermission = permission;
    mockSettings = settingsOf({ programBells: ['p1'], ...over });
    await render(<ProgramScreen />);
    expect(await screen.findByText(text)).toBeTruthy();
  });
});
