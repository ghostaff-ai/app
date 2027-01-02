import type { Episode, EpisodeProgress, Program } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import ProgramScreen from '@/app/(app)/programa/[id]';
import { cacheWritten, clearCache, peekCache, setCacheOwner } from '@/lib/cache';
import { player, PlayerProvider } from '@/lib/player';

// A programme's page stays open under the full player, so nothing reads it again when an episode ends or another
// one starts: how far each got must reach its row from the player itself (escuchar.md, decision 2).

type Status = { playing: boolean; currentTime: number; duration: number; didJustFinish: boolean };
let mockAudio: { status: Status; listeners: Set<() => void>; set: (s: Partial<Status>) => void };
jest.mock('expo-audio', () => {
  const React = require('react');
  const make = () => {
    const p = {
      status: { playing: false, currentTime: 0, duration: 0, didJustFinish: false },
      listeners: new Set<() => void>(),
      set: (s: Partial<Status>) => {
        p.status = { ...p.status, ...s };
        p.listeners.forEach((l) => l());
      },
      replace: () => p.set({ duration: 1000, currentTime: 0 }),
      play: () => p.set({ playing: true, didJustFinish: false }),
      pause: () => p.set({ playing: false }),
      seekTo: async (t: number) => p.set({ currentTime: t }),
      setPlaybackRate: () => {},
      setActiveForLockScreen: () => {},
    };
    mockAudio = p;
    return p;
  };
  return {
    useAudioPlayer: () => React.useState(make)[0],
    useAudioPlayerStatus: (p: typeof mockAudio) =>
      React.useSyncExternalStore(
        (l: () => void) => {
          p.listeners.add(l);
          return () => p.listeners.delete(l);
        },
        () => p.status,
      ),
    setAudioModeAsync: async () => {},
  };
});
let mockPrograms: Program[] = [];
const mockList = jest.fn(async () => mockPrograms);
const mockSave = jest.fn(async (..._: unknown[]): Promise<unknown> => ({}));
jest.mock('@/lib/push/PushProvider', () => ({ usePush: () => ({ permission: 'granted', ask: jest.fn() }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/hooks/useChat', () => ({ voiceNoteLink: async (p: string) => `https://storage.test/${p}`, useMyLevels: () => ({ levels: {} }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listPrograms: () => mockList(),
    getPushSettings: async () => ({ paused: false, dailyHour: 9, mutes: [], follows: [], chatMutes: [], avisoMutes: [], programBells: [] }),
    saveEpisodeProgress: (...a: unknown[]) => mockSave(...a),
  }),
);
/** What each hook on the page does when it comes back on view: its episodes and its bell. */
const mockFocused = new Set<() => void>();
const focus = () => mockFocused.forEach((f) => f());
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return {
    useLocalSearchParams: () => ({ id: 'p1' }),
    useFocusEffect: (f: () => void) => {
      useEffect(() => {
        mockFocused.add(f);
        f();
        return () => void mockFocused.delete(f);
      }, [f]);
    },
    Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true },
    Stack: { Screen: () => null },
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o' } }) }));
jest.mock('@/lib/layout', () => ({ ...jest.requireActual('@/lib/layout'), useIsDesktop: () => false }));

const episode = (id: string, day: string, progress: EpisodeProgress | null): Episode => ({
  id,
  programId: 'p1',
  number: Number(id.slice(1)),
  title: `Episodio ${id}`,
  publishedOn: day,
  summary: 'x',
  audios: [{ lang: 'es', path: `o/t/${id}.mp3`, mediaType: 'audio/mpeg', durationMs: null, sections: [] }],
  scriptPath: null,
  decisionRecordId: null,
  progress,
});
const half = (positionMs: number): EpisodeProgress => ({ positionMs, heard: false, lang: 'es', durationMs: 1_000_000 });
const fill = () => screen.getByTestId('episode-progress-fill').props.style.width;

beforeEach(async () => {
  jest.clearAllMocks();
  await cacheWritten();
  await clearCache();
  setCacheOwner('u');
  mockSave.mockImplementation(async () => ({}));
  mockPrograms = [
    {
      id: 'p1',
      orgId: 'o',
      agentId: 'a',
      agent: null,
      name: 'La Mesa',
      description: null,
      cover: null,
      episodes: [episode('e2', '2026-12-07', null), episode('e1', '2026-11-30', half(200_000))],
    },
  ];
  await render(
    <PlayerProvider>
      <ProgramScreen />
    </PlayerProvider>,
  );
  await screen.findByText('La Mesa');
  await act(async () => player.close());
  mockSave.mockClear();
});

describe('how far each episode got, with its page open under the player', () => {
  it('says «Escuchado» once an episode is heard to the end, not where it was left before', async () => {
    await fireEvent.press(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, a medias, quedan 13 min'));
    await act(async () => mockAudio.set({ playing: false, currentTime: 1000, didJustFinish: true }));
    expect(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, escuchado')).toBeTruthy();
    // Played again, it starts over, not from the old place.
    await act(async () => player.close());
    await fireEvent.press(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, escuchado'));
    expect(mockAudio.status.currentTime).toBe(0);
  });

  it('keeps an episode’s line where it was left when another one starts', async () => {
    await fireEvent.press(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, a medias, quedan 13 min'));
    await act(async () => mockAudio.set({ currentTime: 700 }));
    await fireEvent.press(screen.getByLabelText('Escuchar «2. Episodio e2», 7 dic, nuevo'));
    await act(async () => mockAudio.set({ playing: false }));
    expect(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, a medias, quedan 5 min')).toBeTruthy();
    expect(fill()).toBe('70%');
  });

  it('is not undone by a read made before its save arrived, and takes the database’s word after', async () => {
    let saved: (v: unknown) => void = () => {};
    mockSave.mockImplementation(() => new Promise((r) => (saved = r)));
    await fireEvent.press(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, a medias, quedan 13 min'));
    await act(async () => mockAudio.set({ currentTime: 700 }));
    await act(async () => player.close());
    await act(async () => focus());
    expect(fill()).toBe('70%');
    await act(async () => saved({}));
    // Heard further on the computer since.
    mockPrograms = [{ ...mockPrograms[0]!, episodes: [episode('e2', '2026-12-07', null), episode('e1', '2026-11-30', half(900_000))] }];
    await act(async () => focus());
    expect(fill()).toBe('90%');
  });

  it('keeps the place while no screen shows the list, so the next one opens with it', async () => {
    await fireEvent.press(screen.getByLabelText('Escuchar «1. Episodio e1», 30 nov, a medias, quedan 13 min'));
    await act(async () => screen.rerender(<PlayerProvider>{null}</PlayerProvider>));
    await act(async () => mockAudio.set({ currentTime: 700 }));
    await act(async () => player.close());
    expect(peekCache<Program[]>('programs:o')?.[0]?.episodes[1]?.progress?.positionMs).toBe(700_000);
  });
});
