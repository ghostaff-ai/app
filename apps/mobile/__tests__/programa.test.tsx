import type { Episode, Program } from '@ghostaff/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ProgramScreen from '@/app/(app)/programa/[id]';
import type { Track } from '@/lib/player';

// A programme's page (escuchar.md, decision 2): its cover, its episodes newest first, each with its title, day
// and state; «Seguir» goes on with the one left halfway, in the language chosen; who may talk to its agent may
// rename it and delete an episode (decision 6), and who may only see it can't.

const episode = (id: string, day: string, progress: Episode['progress'], langs = ['es', 'en']): Episode => ({
  id,
  programId: 'p1',
  title: `Episodio ${id}`,
  publishedOn: day,
  summary: `Lo que cuenta ${id}.`,
  audios: langs.map((lang) => ({ lang, path: `o/t/${id}-${lang}.mp3`, mediaType: 'audio/mpeg' })),
  scriptPath: null,
  decisionRecordId: null,
  progress,
});
let mockPrograms: Program[] = [];
let mockLevel = 'talk';
const mockRename = jest.fn(async (..._: unknown[]) => {});
const mockDelete = jest.fn(async (..._: unknown[]) => {});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listPrograms: async () => mockPrograms,
    myAgentLevels: async () => ({ 'a-prod': mockLevel }),
    renameProgram: (...a: unknown[]) => mockRename(...a),
    deleteEpisode: (...a: unknown[]) => mockDelete(...a),
    fileUrl: async (_: unknown, path: string) => `https://files.test/${path}`,
  }),
);
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return {
    useLocalSearchParams: () => ({ id: 'p1' }),
    useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]),
    router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true },
    Stack: { Screen: () => null },
  };
});
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' } }) }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => false }));
const mockPlay = jest.fn(async (_: Track) => {});
const mockToggle = jest.fn((_?: Track) => {});
jest.mock('@/lib/player', () => ({
  ...jest.requireActual('@/lib/player'),
  player: { play: (t: Track) => mockPlay(t), toggle: (t?: Track) => mockToggle(t) },
}));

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

beforeEach(() => {
  jest.clearAllMocks();
  mockLevel = 'talk';
  mockPrograms = [laMesa()];
});

describe('a programme’s page', () => {
  it('shows its episodes newest first, each with its title, day and whether it was heard; no summaries', async () => {
    await render(<ProgramScreen />);
    expect(await screen.findByText('Productor')).toBeTruthy();
    // Its name once: the cover draws no words.
    expect(screen.getAllByText('La Mesa')).toHaveLength(1);
    expect(screen.queryByText('La semana de la empresa, contada por dos voces.')).toBeNull();
    expect(screen.getAllByTestId(/^episode-row-/).map((n) => n.props.testID)).toEqual(['episode-row-2026-12-14', 'episode-row-2026-12-07', 'episode-row-2026-11-30']);
    expect(screen.getByLabelText('Escuchar «Episodio e3», 14 dic, nuevo')).toBeTruthy();
    expect(screen.getByLabelText('Escuchar «Episodio e2», 7 dic, a medias')).toBeTruthy();
    expect(screen.getByLabelText('Escuchar «Episodio e1», 30 nov, escuchado')).toBeTruthy();
    expect(screen.queryByText('Lo que cuenta e3.')).toBeNull();
    expect(screen.getAllByTestId('episode-new')).toHaveLength(1);
    // Halfway: a line of how far, from its kept length.
    expect(screen.getByTestId('episode-progress-fill').props.style).toMatchObject({ width: '50%' });
    expect(screen.queryByTestId('cover-picture')).toBeNull();
  });

  it('says «A medias» in words for a place kept before its length was', async () => {
    mockPrograms = [{ ...laMesa(), episodes: [episode('e2', '2026-12-07', { positionMs: 501_000, heard: false, lang: 'en', durationMs: null })] }];
    await render(<ProgramScreen />);
    expect(await screen.findByText('7 dic · A medias')).toBeTruthy();
    expect(screen.queryByTestId('episode-progress')).toBeNull();
  });

  it('draws the cover its agent made, when it has one', async () => {
    mockPrograms = [{ ...laMesa(), cover: 'o/t/m/portada.png' }];
    await render(<ProgramScreen />);
    const picture = await screen.findByTestId('cover-picture');
    expect(picture.props.source).toEqual({ uri: 'https://files.test/o/t/m/portada.png' });
  });

  it('«Seguir» goes on with the one left halfway, where it was, in the language last heard', async () => {
    await render(<ProgramScreen />);
    await fireEvent.press(await screen.findByText('Seguir: 7 dic'));
    expect(mockPlay).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'o/t/e2-en.mp3',
        title: 'Episodio e2',
        subtitle: 'La Mesa · Productor',
        episode: expect.objectContaining({ id: 'e2', lang: 'en', startAt: 501, programId: 'p1' }),
      }),
    );
  });

  it('plays an episode in the language chosen, from its start when it was heard', async () => {
    await render(<ProgramScreen />);
    await fireEvent.press(await screen.findByLabelText('Escuchar en ES'));
    await fireEvent.press(screen.getByLabelText('Escuchar «Episodio e1», 30 nov, escuchado'));
    expect(mockToggle).toHaveBeenCalledWith(expect.objectContaining({ path: 'o/t/e1-es.mp3', episode: expect.objectContaining({ lang: 'es', startAt: 0 }) }));
  });

  it('has no language switch when its episodes come in one', async () => {
    mockPrograms = [{ ...laMesa(), episodes: [episode('e3', '2026-12-14', null, ['es'])] }];
    await render(<ProgramScreen />);
    await screen.findByText('Escuchar: 14 dic');
    expect(screen.queryByLabelText('Idioma')).toBeNull();
  });

  it('lets who may talk to its agent rename it and delete an episode', async () => {
    await render(<ProgramScreen />);
    await fireEvent.press(await screen.findByText('Cambiar el nombre'));
    await fireEvent.changeText(screen.getByLabelText('Nombre del programa'), 'La Mesa de los lunes');
    await fireEvent.press(screen.getByText('Guardar'));
    await waitFor(() => expect(mockRename).toHaveBeenCalledWith({}, 'p1', 'La Mesa de los lunes'));

    await fireEvent(screen.getByLabelText('Escuchar «Episodio e1», 30 nov, escuchado'), 'longPress');
    expect(screen.getByText('¿Borrar este episodio? Desaparece para todos.')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText('Borrar')));
    expect(mockDelete).toHaveBeenCalledWith({}, 'e1');
  });

  it('shows who may only see it neither renaming nor deleting', async () => {
    mockLevel = 'read';
    await render(<ProgramScreen />);
    await screen.findByText('Productor');
    await waitFor(() => expect(screen.queryByText('Cambiar el nombre')).toBeNull());
    await fireEvent(screen.getByLabelText('Escuchar «Episodio e1», 30 nov, escuchado'), 'longPress');
    expect(screen.queryByText('Borrar')).toBeNull();
  });

  it('says so when the programme is gone', async () => {
    mockPrograms = [];
    await render(<ProgramScreen />);
    expect(await screen.findByText('Este programa ya no está')).toBeTruthy();
  });
});
