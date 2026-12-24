import type { EpisodeComment } from '@ghostaff/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { type ReactElement, useEffect } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AudioClip } from '@/components/chat/AudioClip';
import { NowPlayingBand, NowPlayingTop, openFullPlayer } from '@/components/player/NowPlaying';
import { audioTrack } from '@/lib/chat';
import { followAudios } from '@/lib/playback';
import { KEEP_EPISODE_EVERY_MS, player, PlayerProvider, type Track } from '@/lib/player';

// One player for the whole app, on top (escuchar.md, decision 3): an episode starts where the person left it,
// its place is kept in the database, it changes language from the same place, and the bar on top of every
// screen plays, pauses, closes and opens the full player, with what the episode asks for (decision 4).

type MockPlayer = {
  status: { playing: boolean; currentTime: number; duration: number; didJustFinish: boolean };
  uri: string | null;
  listeners: Set<() => void>;
  set: (s: Partial<MockPlayer['status']>) => void;
  replace: jest.Mock;
  play: jest.Mock;
  pause: jest.Mock;
  seekTo: jest.Mock;
  setPlaybackRate: jest.Mock;
  setActiveForLockScreen: jest.Mock;
};
let mockPlayer: MockPlayer;
jest.mock('expo-audio', () => {
  const React = require('react');
  const make = (): MockPlayer => {
    const p: MockPlayer = {
      status: { playing: false, currentTime: 0, duration: 0, didJustFinish: false },
      uri: null,
      listeners: new Set(),
      set: (s) => {
        p.status = { ...p.status, ...s };
        p.listeners.forEach((l) => l());
      },
      replace: jest.fn((src: { uri: string }) => {
        p.uri = src.uri;
        p.set({ duration: 1320, currentTime: 0 });
      }),
      play: jest.fn(() => p.set({ playing: true, didJustFinish: false })),
      pause: jest.fn(() => p.set({ playing: false })),
      seekTo: jest.fn(async (t: number) => p.set({ currentTime: t })),
      setPlaybackRate: jest.fn(),
      setActiveForLockScreen: jest.fn(),
    };
    mockPlayer = p;
    return p;
  };
  return {
    useAudioPlayer: () => React.useState(make)[0],
    useAudioPlayerStatus: (p: MockPlayer) =>
      React.useSyncExternalStore(
        (cb: () => void) => {
          p.listeners.add(cb);
          return () => p.listeners.delete(cb);
        },
        () => p.status,
      ),
    setAudioModeAsync: async () => {},
  };
});
const mockLink = jest.fn(async (path: string) => `https://storage.test/${path}`);
jest.mock('@/lib/hooks/useChat', () => {
  const members = [{ userId: 'u-ana', displayName: 'Ana' }, { userId: 'u-jaime', displayName: 'Jaime' }, { userId: 'u-dani', displayName: 'Dani' }];
  return {
    voiceNoteLink: (path: string) => mockLink(path),
    useMembers: () => ({ members }),
    // Dani doesn't see Productor, so can't hear its programme.
    useChatMembers: () => ({ members: members.slice(0, 2) }),
    useMyLevels: () => ({ levels: { 'a-prod': 'talk', 'a-legal': 'read' } }),
  };
});
let mockAvatars: Record<string, string> = {};
jest.mock('@/lib/avatars', () => ({
  useAvatars: () => ({ pathOf: (id: string) => mockAvatars[id] ?? null, reload: () => {} }),
  usePhoto: (path: string | null) => ({ url: path ? `https://photos.test/${path}` : null, failed: () => {} }),
}));
const mockSave = jest.fn(async (..._: unknown[]) => ({ positionMs: 0, heard: false, lang: null }));
const mockDecision = jest.fn(async (..._: unknown[]) => ({ id: 'd1', question: '¿Qué hacemos con los torneos con premio?' }));
let mockComments: EpisodeComment[] = [];
const mockList = jest.fn(async (): Promise<EpisodeComment[]> => mockComments);
let mockLive: ((c: EpisodeComment) => void) | null = null;
let mockBack: (() => void) | null = null;
const mockAdd = jest.fn(async (..._: unknown[]): Promise<EpisodeComment[]> => []);
const mockRemove = jest.fn(async (..._: unknown[]) => {});
const mockAsk = jest.fn(async (..._: unknown[]) => ({ replied: true }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    saveEpisodeProgress: (...a: unknown[]) => mockSave(...a),
    episodeDecision: (...a: unknown[]) => mockDecision(...a),
    listEpisodeComments: () => mockList(),
    subscribeToEpisodeComments: (_: unknown, _id: string, on: (c: EpisodeComment) => void, back: () => void) => {
      mockLive = on;
      mockBack = back;
      return () => {
        mockLive = null;
      };
    },
    addEpisodeComment: (...a: unknown[]) => mockAdd(...a),
    deleteEpisodeComment: (...a: unknown[]) => mockRemove(...a),
    askTaggedAgents: (...a: unknown[]) => mockAsk(...a),
  }),
);
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++mockUuid}` }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => 'engine' }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [{ id: 'a-prod', name: 'Productor', ghost: 'base' }, { id: 'a-legal', name: 'Legal', ghost: 'base' }] }) }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u-ana' } } }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1' } }) }));
const mockPush = jest.fn();
// The screen open: the bar stays off the one its audio was started on.
const mockRoute = { at: '/chat/a1', listeners: new Set<() => void>() };
jest.mock('expo-router', () => ({
  Link: jest.requireActual('../test/routerLink').Link, router: { push: (p: string) => mockPush(p) },
  usePathname: () =>
    require('react').useSyncExternalStore(
      (l: () => void) => {
        mockRoute.listeners.add(l);
        return () => mockRoute.listeners.delete(l);
      },
      () => mockRoute.at,
    ),
}));
const go = (at: string) =>
  act(async () => {
    mockRoute.at = at;
    for (const l of mockRoute.listeners) l();
  });

const episode = (p: Partial<NonNullable<Track['episode']>> = {}): Track => ({
  path: 'o1/t/es.mp3',
  title: 'La semana floja de torneos',
  subtitle: 'La Mesa · Productor',
  coverPath: null,
  coverColour: '#4B3FC7',
  durationMs: null,
  episode: {
    id: 'e1',
    programId: 'p1',
    programName: 'La Mesa',
    agentId: 'a-prod',
    number: 7,
    title: 'La semana floja de torneos',
    publishedOn: '2026-12-14',
    audios: [
      { lang: 'es', path: 'o1/t/es.mp3', mediaType: 'audio/mpeg', durationMs: null, sections: [] },
      { lang: 'en', path: 'o1/t/en.mp3', mediaType: 'audio/mpeg', durationMs: null, sections: [] },
    ],
    lang: 'es',
    scriptPath: 'podcast/episodes/2026-12-14.md',
    decisionRecordId: 'productor-torneos',
    startAt: 0,
    ...p,
  },
});

const settle = () => act(async () => {});
const app = (screenText = 'Equipo') => (
  <PlayerProvider>
    <NowPlayingTop>
      <Text>{screenText}</Text>
    </NowPlayingTop>
  </PlayerProvider>
);
const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const mount = async (ui: ReactElement = app()) => {
  mockRoute.at = '/chat/a1';
  await render(<SafeAreaProvider initialMetrics={METRICS}>{ui}</SafeAreaProvider>);
  await act(async () => player.close());
  jest.clearAllMocks();
};

describe('an episode in the app’s player', () => {
  it('starts where the person left it, and keeps its place in the database as it plays and when paused', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(100_000);
    await mount();
    await act(async () => player.play(episode({ startAt: 501 })));
    expect(mockPlayer.uri).toBe('https://storage.test/o1/t/es.mp3');
    expect(mockPlayer.seekTo).toHaveBeenCalledWith(501);
    expect(mockPlayer.seekTo.mock.invocationCallOrder[0]!).toBeLessThan(mockPlayer.play.mock.invocationCallOrder[0]!);
    expect(mockPlayer.setActiveForLockScreen).toHaveBeenCalledWith(true, { title: 'La semana floja de torneos', artist: 'La Mesa · Productor' });

    now.mockReturnValue(100_000 + KEEP_EPISODE_EVERY_MS);
    await act(async () => mockPlayer.set({ currentTime: 503.2 }));
    expect(mockSave).toHaveBeenLastCalledWith(expect.anything(), 'e1', 503_200, false, 'es', 1_320_000);
    mockSave.mockClear();
    // Sooner than that again: not yet.
    await act(async () => mockPlayer.set({ currentTime: 504 }));
    expect(mockSave).not.toHaveBeenCalled();
    await act(async () => player.pause());
    expect(mockSave).toHaveBeenLastCalledWith(expect.anything(), 'e1', 504_000, false, 'es', 1_320_000);
    now.mockRestore();
  });

  it('heard to the end: kept as heard, from the start; and nothing plays next', async () => {
    await mount();
    await act(async () => player.play(episode()));
    await act(async () => mockPlayer.set({ playing: false, currentTime: 1320, didJustFinish: true }));
    expect(mockSave).toHaveBeenLastCalledWith(expect.anything(), 'e1', 0, true, 'es', 1_320_000);
    expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(0);
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  });

  it('changes language from the same place, keeping where it was in the other', async () => {
    await mount();
    await act(async () => player.play(episode()));
    await act(async () => mockPlayer.set({ currentTime: 300 }));
    await act(async () => player.setLang('en'));
    expect(mockSave).toHaveBeenCalledWith(expect.anything(), 'e1', 300_000, false, 'es', 1_320_000);
    expect(mockPlayer.uri).toBe('https://storage.test/o1/t/en.mp3');
    expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(300);
    expect(mockPlayer.status.playing).toBe(true);
  });

  it('a chat’s audio started takes over from the episode, which keeps its place', async () => {
    await mount(
      <PlayerProvider>
        <NowPlayingTop>
          <AudioClip path="o1/t/nota.m4a" durationMs={20_000} author="Ana" labels={{ play: 'Escuchar nota', pause: 'Pausar nota', position: 'Posición' }} />
        </NowPlayingTop>
      </PlayerProvider>,
    );
    await act(async () => player.play(episode()));
    await act(async () => mockPlayer.set({ currentTime: 42 }));
    await fireEvent.press(screen.getByLabelText('Escuchar nota'));
    await waitFor(() => expect(mockPlayer.uri).toBe('https://storage.test/o1/t/nota.m4a'));
    expect(mockSave).toHaveBeenCalledWith(expect.anything(), 'e1', 42_000, false, 'es', 1_320_000);
    // Played in the chat, the chat shows it: the bar comes once you leave.
    expect(screen.queryByTestId('now-playing')).toBeNull();
    await go('/equipo');
    expect(screen.getByText('Nota de voz')).toBeTruthy();
    expect(screen.getByText('Ana')).toBeTruthy();
    expect(screen.queryByText('Nota de voz · Ana')).toBeNull();
  });
});

/** Starts it, then goes to another screen, where the bar shows. */
const playAndLeave = async (t: Track) => {
  await act(async () => player.play(t));
  await go('/equipo');
};

describe('the bar on top', () => {
  it('stays off the screen the audio started on, and comes once you leave it', async () => {
    await mount();
    await act(async () => player.play(episode()));
    expect(mockPlayer.status.playing).toBe(true);
    expect(screen.queryByTestId('now-playing')).toBeNull();
    await go('/equipo');
    expect(screen.getByTestId('now-playing')).toBeTruthy();
    // Back where it started: that screen shows it again itself.
    await go('/chat/a1');
    expect(screen.queryByTestId('now-playing')).toBeNull();
  });

  it('shows the photo of whoever sent a voice note, and how long it is in all', async () => {
    mockAvatars = { ana: 'ana/photo.jpg' };
    await mount();
    await playAndLeave(audioTrack({ path: 'o1/t/nota.m4a', durationMs: 84_000, author: 'Ana', authorId: 'ana' }));
    await act(async () => mockPlayer.set({ duration: 84, currentTime: 12 }));
    expect(screen.getByTestId('avatar-photo', { includeHiddenElements: true }).props.source).toEqual({ uri: 'https://photos.test/ana/photo.jpg' });
    expect(screen.getByTestId('now-playing-times')).toHaveTextContent('0:12 / 1:24');
  });

  it('stays on the screen the person went to when the chat\'s next audio starts by itself', async () => {
    await mount();
    const note = (path: string): Track => ({ path, title: 'Nota de voz', subtitle: 'Ana', coverColour: '#4B3FC7', durationMs: 84_000 });
    followAudios(new Map([['o1/a.m4a', 'o1/b.m4a']]), new Map([['o1/a.m4a', note('o1/a.m4a')], ['o1/b.m4a', note('o1/b.m4a')]]));
    await act(async () => player.play(note('o1/a.m4a')));
    await go('/equipo');
    expect(screen.getByTestId('now-playing')).toBeTruthy();
    await act(async () => mockPlayer.set({ playing: false, didJustFinish: true }));
    await waitFor(() => expect(mockPlayer.replace).toHaveBeenLastCalledWith({ uri: 'https://storage.test/o1/b.m4a' }));
    await settle();
    expect(mockPlayer.status.playing).toBe(true);
    expect(screen.getByTestId('now-playing')).toBeTruthy();
    // Back in the chat, the bubble shows it itself.
    await go('/chat/a1');
    expect(screen.queryByTestId('now-playing')).toBeNull();
  });

  it('rises the full player from the bottom when a screen asks, with no bar while on it', async () => {
    await mount();
    await act(async () => player.play(episode()));
    await act(async () => openFullPlayer());
    await settle();
    expect(screen.getByTestId('full-player')).toBeTruthy();
    expect(screen.queryByTestId('now-playing')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Bajar el reproductor'));
    await waitFor(() => expect(screen.queryByTestId('full-player')).toBeNull());
    expect(mockPlayer.status.playing).toBe(true);
  });

  it('is there only while something plays or is paused, and pauses, plays and closes it', async () => {
    await mount();
    expect(screen.queryByTestId('now-playing')).toBeNull();
    await playAndLeave(episode());
    expect(screen.getByTestId('now-playing')).toBeTruthy();
    expect(screen.getByText('La semana floja de torneos')).toBeTruthy();
    expect(screen.getByText('La Mesa · Productor')).toBeTruthy();
    expect(screen.getByText('Equipo')).toBeTruthy();
    // Pause comes first in the bar, before what plays and the close.
    const order = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    expect(order.indexOf('Pausar')).toBeLessThan(order.indexOf('Abrir el reproductor: La semana floja de torneos'));

    await fireEvent.press(screen.getByLabelText('Pausar'));
    expect(mockPlayer.status.playing).toBe(false);
    expect(screen.getByTestId('now-playing')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Reproducir'));
    expect(mockPlayer.status.playing).toBe(true);

    await act(async () => mockPlayer.set({ currentTime: 61 }));
    await fireEvent.press(screen.getByLabelText('Cerrar el reproductor'));
    expect(screen.queryByTestId('now-playing')).toBeNull();
    expect(mockPlayer.status.playing).toBe(false);
    expect(mockSave).toHaveBeenLastCalledWith(expect.anything(), 'e1', 61_000, false, 'es', 1_320_000);
  });

  it('says so when the audio can’t be loaded', async () => {
    await mount();
    mockLink.mockRejectedValueOnce(new Error('Object not found'));
    await playAndLeave(episode());
    expect(screen.getByText('No se ha podido cargar el audio')).toBeTruthy();
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });

  it('takes the top of the screen: the screens under it no longer touch the clock', async () => {
    let mounted = 0;
    const Top = () => {
      useEffect(() => {
        mounted++;
      }, []);
      return <Text>{`arriba ${useSafeAreaInsets().top}`}</Text>;
    };
    await mount(
      <PlayerProvider>
        <NowPlayingTop>
          <Top />
        </NowPlayingTop>
      </PlayerProvider>,
    );
    expect(screen.getByText('arriba 47')).toBeTruthy();
    await playAndLeave(episode());
    expect(screen.getByText('arriba 0')).toBeTruthy();
    await act(async () => player.close());
    expect(screen.getByText('arriba 47')).toBeTruthy();
    // The screen under it stayed as it was, not drawn anew.
    expect(mounted).toBe(1);
  });

  it('opens the full player: its day, −15 / +30, speed, language, and the decision it asks for', async () => {
    await mount();
    await playAndLeave(episode());
    await act(async () => mockPlayer.set({ currentTime: 100 }));
    await fireEvent.press(screen.getByLabelText('Abrir el reproductor: La semana floja de torneos'));
    await settle();
    expect(screen.getByTestId('full-player')).toBeTruthy();
    expect(screen.getByText('Episodio 7 · 14 dic')).toBeTruthy();
    expect(screen.getByText('−20:20')).toBeTruthy();
    expect(screen.getByLabelText('Posición').props.accessibilityValue).toEqual({ text: '1:40 de 22:00' });

    await fireEvent.press(screen.getByLabelText('Atrás 15 segundos'));
    expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(85);
    await fireEvent.press(screen.getByLabelText('Adelante 30 segundos'));
    expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(115);

    await fireEvent.press(screen.getByLabelText('Velocidad 1×, cambiar'));
    expect(mockPlayer.setPlaybackRate).toHaveBeenLastCalledWith(1.5);
    await fireEvent.press(screen.getByLabelText('Velocidad 1,5×, cambiar'));
    await fireEvent.press(screen.getByLabelText('Velocidad 2×, cambiar'));
    expect(mockPlayer.setPlaybackRate).toHaveBeenLastCalledWith(1);

    await fireEvent.press(screen.getByLabelText('Idioma ES, cambiar a EN'));
    await waitFor(() => expect(mockPlayer.uri).toBe('https://storage.test/o1/t/en.mp3'));

    expect(mockDecision).toHaveBeenCalledWith(expect.anything(), 'o1', 'productor-torneos');
    expect(screen.getByText('¿Qué hacemos con los torneos con premio?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Ver la decisión'));
    expect(mockPush).toHaveBeenCalledWith('/decision/d1');
    expect(screen.queryByTestId('full-player')).toBeNull();
    // The audio plays on under the bar.
    expect(screen.getByTestId('now-playing')).toBeTruthy();
  });

  it('the full player goes back down from its ⌄, and the audio plays on', async () => {
    await mount();
    await playAndLeave(episode());
    await fireEvent.press(screen.getByLabelText('Abrir el reproductor: La semana floja de torneos'));
    await settle();
    expect(screen.getAllByLabelText('Bajar el reproductor')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('full-player-handle'));
    await waitFor(() => expect(screen.queryByTestId('full-player')).toBeNull());
    expect(screen.getByTestId('now-playing')).toBeTruthy();
    expect(mockPlayer.status.playing).toBe(true);
  });

  describe('an episode’s sections', () => {
    const section = (name: string, topic: string | null, startMs: number) => ({ name, topic, startMs });
    const withSections = (): Track =>
      episode({
        audios: [
          {
            lang: 'es',
            path: 'o1/t/es.mp3',
            mediaType: 'audio/mpeg',
            // The last starts past the end (1320 s): it can't be played.
            durationMs: null, sections: [section('La mesa', 'Menos torneos', 0), section('Lo que se rompió', null, 330_000), section('El envite', 'La consulta legal', 990_000), section('De más', null, 1_400_000)],
          },
          { lang: 'en', path: 'o1/t/en.mp3', mediaType: 'audio/mpeg', durationMs: null, sections: [section('La mesa', 'Fewer tournaments', 0), section('El envite', 'The legal opinion', 900_000)] },
        ],
      });
    const openIt = async (t: Track) => {
      await mount();
      await act(async () => player.play(t));
      await act(async () => openFullPlayer());
      await settle();
    };

    it('lists them with what each is about and when it starts, the one playing marked, and jumps to one', async () => {
      await openIt(withSections());
      expect(screen.getByLabelText('Ir a La mesa, Menos torneos, 0:00').props.accessibilityState).toMatchObject({ selected: true });
      expect(screen.queryByText('De más')).toBeNull();
      await act(async () => player.pause());
      await fireEvent.press(screen.getByLabelText('Ir a Lo que se rompió, 5:30'));
      expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(330);
      expect(mockPlayer.status.playing).toBe(true);
      expect(screen.getByLabelText('Ir a Lo que se rompió, 5:30').props.accessibilityState).toMatchObject({ selected: true });
      expect(screen.getByLabelText('Ir a La mesa, Menos torneos, 0:00').props.accessibilityState).toMatchObject({ selected: false });
    });

    it('cuts the line where each starts, filled up to where it is', async () => {
      await openIt(withSections());
      await act(async () => mockPlayer.set({ currentTime: 660 }));
      const stretches = screen.getAllByTestId('scrubber-stretch', { includeHiddenElements: true });
      expect(stretches.map((v) => v.props.style.flexGrow)).toEqual([330, 660, 330]);
      expect(stretches.map((v) => (v.children[0] as unknown as { props: { style: { width: string } } }).props.style.width)).toEqual(['100%', '50%', '0%']);
    });

    it('shows the other language’s own times when it changes', async () => {
      await openIt(withSections());
      await fireEvent.press(screen.getByLabelText('Idioma ES, cambiar a EN'));
      expect(await screen.findByLabelText('Ir a El envite, The legal opinion, 15:00')).toBeTruthy();
      expect(screen.queryByText('Lo que se rompió')).toBeNull();
    });

    it('shows no list and one whole line for an episode without them', async () => {
      await openIt(episode());
      expect(screen.queryByTestId('sections')).toBeNull();
      expect(screen.getAllByTestId('scrubber-stretch', { includeHiddenElements: true })).toHaveLength(1);
    });
  });

  describe('an episode’s comments', () => {
    const comment = (id: string, p: Partial<EpisodeComment> = {}): EpisodeComment => ({
      id, episodeId: 'e1', authorKind: 'person', authorId: 'u-jaime', authorName: 'Jaime', body: `Dice ${id}`, atMs: null, lang: null, parentId: null, answers: null,
      state: 'done', createdAt: '2026-12-22T10:00:00Z', deletedAt: null, ...p,
    });
    const openWith = async (list: EpisodeComment[], at?: string) => {
      mockComments = list;
      await mount();
      await act(async () => player.play(episode()));
      await act(async () => openFullPlayer(at));
      await settle();
    };
    const write = async (text: string) => {
      await fireEvent.press(screen.getByTestId('comment-write'));
      await fireEvent.changeText(screen.getByTestId('comment-input'), text);
    };

    it('lists them with their answers, a face on the line where each is, and jumps to its minute', async () => {
      await openWith([comment('c1', { atMs: 130_000, lang: 'es' }), comment('c2', { parentId: 'c1', authorKind: 'agent', authorId: 'a-prod', authorName: 'Productor', answers: 'c1' })]);
      expect(screen.getByLabelText('Ir a los comentarios, hay 2')).toBeTruthy();
      expect(screen.getByText('Dice c2')).toBeTruthy();
      expect(screen.getAllByTestId('comment-mark', { includeHiddenElements: true })).toHaveLength(1);
      await fireEvent.press(screen.getByLabelText('Ir al 2:10'));
      expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(130);
    });

    it('shows a new one at once with the minute it was opened at, and asks the agents it tags', async () => {
      await openWith([]);
      await act(async () => mockPlayer.set({ currentTime: 252.7 }));
      let keep: (c: EpisodeComment[]) => void = () => {};
      mockAdd.mockImplementationOnce(() => new Promise((r) => (keep = r)));
      await write('¿De dónde sale? @Pro');
      await act(async () => mockPlayer.set({ currentTime: 260 }));
      await fireEvent.press(screen.getByLabelText('Mencionar a Productor'));
      await fireEvent.press(screen.getByTestId('comment-send'));
      expect(screen.queryByTestId('comment-box')).toBeNull();
      expect(screen.getByLabelText('Ir al 4:12')).toBeTruthy();
      expect(mockAsk).not.toHaveBeenCalled();
      const sent = mockAdd.mock.calls[0]![1] as { id: string };
      expect(sent).toEqual({ id: expect.any(String), episodeId: 'e1', body: '¿De dónde sale? @Productor', atMs: 252_000, lang: 'es', parentId: null });
      const waiting = comment('w1', { authorKind: 'agent', authorId: 'a-prod', authorName: 'Productor', body: '', parentId: sent.id, answers: sent.id, state: 'working' });
      await act(async () => keep([comment(sent.id, { authorId: 'u-ana', authorName: 'Ana', body: '¿De dónde sale? @Productor', atMs: 252_000, lang: 'es' }), waiting]));
      expect(mockAsk).toHaveBeenCalledWith('engine', sent.id);
      expect(screen.getByText('Contestando…')).toBeTruthy();
      await act(async () => mockLive!({ ...waiting, state: 'done', body: 'Del informe.' }));
      expect(screen.getByText('Del informe.')).toBeTruthy();
      // An older copy, late, doesn't undo it.
      await act(async () => mockLive!(waiting));
      expect(screen.queryByText('Contestando…')).toBeNull();
    });

    it('offers only who hears the episode and the agents one may talk to', async () => {
      await openWith([]);
      await write('@');
      expect(screen.getByLabelText('Mencionar a Jaime')).toBeTruthy();
      expect(screen.getByLabelText('Mencionar a Productor')).toBeTruthy();
      for (const no of ['Ana', 'Dani', 'Legal']) expect(screen.queryByLabelText(`Mencionar a ${no}`)).toBeNull();
    });

    it('keeps one that can’t be sent, says why and sends it again, with another being written meanwhile', async () => {
      await openWith([]);
      let refuse: (e: Error) => void = () => {};
      mockAdd.mockImplementationOnce(() => new Promise((_, no) => (refuse = no)));
      await write('Hola');
      await fireEvent.press(screen.getByTestId('comment-moment'));
      await fireEvent.press(screen.getByTestId('comment-send'));
      expect(screen.getByText('Enviando…')).toBeTruthy();
      await write('Otra');
      await act(async () => refuse(new Error('no')));
      const first = mockAdd.mock.calls[0]![1] as { id: string };
      expect(first).toMatchObject({ atMs: null, lang: null });
      expect(screen.getByText('Hola')).toBeTruthy();
      expect(screen.getByText(/No se ha enviado/)).toBeTruthy();
      expect(screen.getByTestId('comment-input').props.value).toBe('Otra');
      mockAdd.mockImplementationOnce(async () => [comment(first.id, { authorId: 'u-ana', authorName: 'Ana', body: 'Hola' })]);
      await fireEvent.press(screen.getByLabelText('Volver a enviar el comentario'));
      await settle();
      expect(mockAdd.mock.calls[1]![1]).toEqual(first);
      expect(screen.queryByText(/No se ha enviado/)).toBeNull();
      expect(screen.getAllByText('Hola')).toHaveLength(1);
    });

    it('one not sent can be let go', async () => {
      await openWith([]);
      mockAdd.mockRejectedValueOnce(new Error('no'));
      await write('Hola');
      await fireEvent.press(screen.getByTestId('comment-send'));
      await settle();
      await fireEvent.press(screen.getByLabelText('Borrar el comentario sin enviar'));
      expect(screen.queryByText('Hola')).toBeNull();
      expect(mockRemove).not.toHaveBeenCalled();
    });

    it('keeps what came while the list was being read', async () => {
      let read: (c: EpisodeComment[]) => void = () => {};
      await openWith([comment('c1')]);
      mockList.mockImplementationOnce(() => new Promise((r) => (read = r)));
      await act(async () => mockBack!());
      await act(async () => mockLive!(comment('c2')));
      await act(async () => read([comment('c1')]));
      expect(screen.getByText('Dice c2')).toBeTruthy();
    });

    it('scrolls to the comment of a push tapped with it drawn already', async () => {
      await openWith([comment('c1'), comment('c2')]);
      await fireEvent(screen.getByTestId('thread-c2'), 'layout', { nativeEvent: { layout: { x: 0, y: 700, width: 300, height: 80 } } });
      const to = ScrollView.prototype.scrollTo as jest.Mock;
      expect(to).not.toHaveBeenCalled();
      await act(async () => openFullPlayer('c2'));
      await act(async () => new Promise((r) => setTimeout(r, 80)));
      expect(to).toHaveBeenLastCalledWith(expect.objectContaining({ y: 688 }));
    });

    it('goes to the comment just written', async () => {
      await openWith([]);
      mockAdd.mockImplementationOnce(() => new Promise(() => {}));
      await write('Hola');
      await fireEvent.press(screen.getByTestId('comment-send'));
      const { id } = mockAdd.mock.calls[0]![1] as { id: string };
      await fireEvent(screen.getByTestId(`thread-${id}`), 'layout', { nativeEvent: { layout: { x: 0, y: 400, width: 300, height: 80 } } });
      await act(async () => new Promise((r) => setTimeout(r, 80)));
      expect(ScrollView.prototype.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ y: 388 }));
    });

    it('shrinks the controls to a strip past them, and starts at the top when opened again', async () => {
      await openWith([]);
      expect(screen.queryByLabelText('Volver arriba')).toBeNull();
      const scroll = screen.getByTestId('full-player-scroll');
      await fireEvent(screen.getByTestId('player-controls'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 350, height: 600 } } });
      await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: 700 } } });
      expect(screen.getByLabelText('Volver arriba')).toBeTruthy();
      expect(screen.queryByLabelText('Bajar el reproductor')).toBeNull();
      await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: 0 } } });
      expect(screen.queryByLabelText('Volver arriba')).toBeNull();
      await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: 700 } } });
      await act(async () => player.close());
      await act(async () => player.play(episode()));
      await act(async () => openFullPlayer());
      await settle();
      expect(screen.getByLabelText('Bajar el reproductor')).toBeTruthy();
    });

    it('takes the strip away when the keyboard, going down, leaves the controls in sight', async () => {
      await openWith([]);
      const scroll = screen.getByTestId('full-player-scroll');
      await fireEvent(screen.getByTestId('player-controls'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 350, height: 600 } } });
      // Android moves the page a little each frame, and drops what comes within `scrollEventThrottle` of the last one it
      // told, the final place too, unless that is under 17 ms (React Native's ReactScrollViewHelper.emitScrollEvent).
      const throttle: number = scroll.props.scrollEventThrottle;
      let told = -Infinity;
      for (const [ms, y] of [[0, 700], [16, 660], [32, 620], [48, 580], [64, 216]] as const) {
        if (throttle >= Math.max(17, ms - told)) continue;
        told = ms;
        await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y } } });
      }
      expect(screen.getByLabelText('Bajar el reproductor')).toBeTruthy();
      expect(screen.queryByLabelText('Volver arriba')).toBeNull();
    });

    it('answers under the comment, without a minute', async () => {
      await openWith([comment('c1'), comment('c2', { parentId: 'c1' })]);
      await fireEvent.press(screen.getAllByLabelText('Responder a Jaime')[1]!);
      await fireEvent.changeText(screen.getByTestId('comment-input'), 'Vale');
      await fireEvent.press(screen.getByTestId('comment-send'));
      expect(mockAdd.mock.calls[0]![1]).toMatchObject({ body: 'Vale', parentId: 'c1', atMs: null });
    });

    it('deletes only one’s own, after asking, and brings it back when refused', async () => {
      await openWith([comment('c1'), comment('c2', { authorId: 'u-ana', authorName: 'Ana' })]);
      expect(screen.getAllByLabelText('Borrar tu comentario')).toHaveLength(1);
      mockRemove.mockRejectedValueOnce(new Error('no'));
      await fireEvent.press(screen.getByLabelText('Borrar tu comentario'));
      expect(mockRemove).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByLabelText('Sí, borrar el comentario'));
      await settle();
      expect(mockRemove).toHaveBeenCalledWith(expect.anything(), 'c2');
      expect(screen.getByText('Dice c2')).toBeTruthy();
      expect(screen.getByText(/No se ha borrado/)).toBeTruthy();
    });

    it('cued by a push it opens without a sound, and plays from where it was left', async () => {
      mockComments = [];
      await mount();
      await act(async () => player.cue(episode({ startAt: 501 })));
      await act(async () => openFullPlayer('c1'));
      await settle();
      expect(screen.getByTestId('full-player')).toBeTruthy();
      expect(mockPlayer.play).not.toHaveBeenCalled();
      await fireEvent.press(screen.getAllByLabelText('Reproducir')[0]!);
      await settle();
      expect(mockPlayer.seekTo).toHaveBeenCalledWith(501);
      expect(mockPlayer.play).toHaveBeenCalled();
    });

    it('cued over another audio it goes by its own place and length, not that one’s', async () => {
      mockComments = [];
      await mount();
      await act(async () => player.play({ path: 'o1/t/nota.m4a', title: 'Nota de voz', subtitle: 'Ana', coverColour: '#4B3FC7', durationMs: null }));
      await act(async () => mockPlayer.set({ currentTime: 42, duration: 180 }));
      await act(async () => player.cue({ ...episode(), durationMs: 1_320_000 }));
      await act(async () => openFullPlayer('c1'));
      await settle();
      expect(mockPlayer.setActiveForLockScreen).toHaveBeenLastCalledWith(false);
      expect(screen.getByLabelText('Posición').props.accessibilityValue).toEqual({ text: '0:00 de 22:00' });
      await act(async () => player.jump(720));
      await settle();
      expect(mockPlayer.uri).toBe('https://storage.test/o1/t/es.mp3');
      expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(720);
    });
  });

  it('opens the episode’s script from the full player', async () => {
    await mount();
    await playAndLeave(episode({ decisionRecordId: null }));
    await fireEvent.press(screen.getByLabelText('Abrir el reproductor: La semana floja de torneos'));
    await settle();
    expect(screen.queryByText('Ver la decisión')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Más opciones'));
    await fireEvent.press(screen.getByText('Guion'));
    expect(mockPush).toHaveBeenCalledWith('/cerebro/archivo/podcast/episodes/2026-12-14.md');
  });

  it('on a computer is a band with the controls in line', async () => {
    await mount(
      <PlayerProvider>
        <NowPlayingBand />
      </PlayerProvider>,
    );
    expect(screen.queryByTestId('now-playing')).toBeNull();
    await playAndLeave(episode());
    expect(screen.getByLabelText('Atrás 15 segundos')).toBeTruthy();
    expect(screen.getByLabelText('Idioma ES, cambiar a EN')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Cerrar el reproductor'));
    expect(screen.queryByTestId('now-playing')).toBeNull();
  });
});
