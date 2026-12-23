import type { ChatMessage, VoicePart } from '@ghostaff/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { AppState } from 'react-native';
import { AudioClip } from '@/components/chat/AudioClip';
import { ChatList } from '@/components/chat/ChatList';
import { MessageView } from '@/components/chat/Message';
import { loadPosition, MAX_KEPT, savePosition } from '@/lib/audioPositions';
import { KEEP_EVERY_MS, player, PlayerProvider } from '@/lib/player';

// Audios that go on, as in WhatsApp (chat-like-whatsapp.md, Álvaro, 2026-12-12, second round): one
// voice note after another, and an audio left halfway picks up where it was, even after the app closed.
// They play in the app's one player (lib/player.tsx), which goes on when the chat is left (escuchar.md).

/** The app's player, as expo-audio gives it, with a status the test moves and what it played. */
type MockPlayer = {
  status: { playing: boolean; currentTime: number; duration: number; didJustFinish: boolean };
  uri: string | null;
  /** The audio loaded at each play. */
  plays: Array<string | null>;
  listeners: Set<() => void>;
  set: (s: Partial<MockPlayer['status']>) => void;
  replace: jest.Mock;
  play: jest.Mock;
  pause: jest.Mock;
  seekTo: jest.Mock;
  setPlaybackRate: jest.Mock;
  setActiveForLockScreen: jest.Mock;
};
const mockPlayers: MockPlayer[] = [];
jest.mock('expo-audio', () => {
  const React = require('react');
  const make = (): MockPlayer => {
    const p: MockPlayer = {
      status: { playing: false, currentTime: 0, duration: 0, didJustFinish: false },
      uri: null,
      plays: [],
      listeners: new Set(),
      set: (s) => {
        p.status = { ...p.status, ...s };
        p.listeners.forEach((l) => l());
      },
      replace: jest.fn((src: { uri: string }) => {
        p.uri = src.uri;
        p.set({ duration: 84 });
      }),
      play: jest.fn(() => {
        p.plays.push(p.uri);
        p.set({ playing: true, didJustFinish: false });
      }),
      pause: jest.fn(() => p.set({ playing: false })),
      seekTo: jest.fn(async (t: number) => p.set({ currentTime: t })),
      setPlaybackRate: jest.fn(),
      setActiveForLockScreen: jest.fn(),
    };
    mockPlayers.push(p);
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
jest.mock('@/lib/hooks/useChat', () => ({ voiceNoteLink: async (path: string) => `https://storage.test/${path}` }));
jest.mock('@/components/chat/DecisionInChat', () => ({ DecisionInChat: () => null, DecisionQuote: () => null }));
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('@legendapp/list/react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    LegendList: React.forwardRef((p: Record<string, any>, ref: unknown) => {
      React.useImperativeHandle(ref, () => ({ scrollToIndex: jest.fn(), scrollToEnd: jest.fn(), scrollToOffset: jest.fn(), scrollToKey: jest.fn() }));
      return <View>{p.data.map((item: unknown) => <View key={p.keyExtractor(item)}>{p.renderItem({ item })}</View>)}</View>;
    }),
  };
});

/** The app's one player. */
const the = () => mockPlayers.at(-1)!;
/** How many times `path` started playing. */
const playsOf = (path: string) => the().plays.filter((u) => u === `https://storage.test/${path}`).length;
/** Drawn inside the app's player, with nothing playing from an earlier test. */
const render = async (ui: ReactElement) => {
  const r = await rtlRender(ui, { wrapper: PlayerProvider });
  await act(async () => player.close());
  return r;
};
const stored = async () => JSON.parse((await AsyncStorage.getItem('ghostaff.audio-positions')) ?? '[]') as Array<[string, number]>;
const settle = () => act(async () => {});

const voice = (path: string): VoicePart => ({ type: 'voice', path, mediaType: 'audio/mp4', durationMs: 84_000, transcription: 'done' });
const msg = (id: string, parts: ChatMessage['parts']): ChatMessage => ({
  id,
  threadId: 't',
  authorKind: 'person',
  authorUserId: 'ana',
  authorAgentId: null,
  authorName: 'Ana',
  parts,
  state: 'done',
  steps: [],
  createdAt: '2026-12-12T10:00:00Z',
});

beforeEach(async () => {
  mockPlayers.length = 0;
  await AsyncStorage.clear();
});

describe('voice notes one after another', () => {
  const chat = (messages: ChatMessage[]) => (
    <ChatList messages={messages} me="bea" openedAt={null} readByAll={null} renderMessage={(row) => <MessageView message={row.message} mine={false} showAuthor names={[]} />} />
  );

  it('starts the very next note when one ends, and stops at a message that isn\'t one', async () => {
    await render(chat([msg('1', [voice('a')]), msg('2', [voice('b')]), msg('3', [{ type: 'text', text: 'vale' }]), msg('4', [voice('c')])]));
    await fireEvent.press(screen.getAllByLabelText('Escuchar nota de voz')[0]!);
    await waitFor(() => expect(playsOf('a')).toBe(1));
    await act(async () => the().set({ playing: false, didJustFinish: true }));
    await waitFor(() => expect(playsOf('b')).toBe(1));
    await act(async () => the().set({ playing: false, didJustFinish: true }));
    await settle();
    expect(playsOf('c')).toBe(0);
  });

  it('starts the next one once per end, not again as new messages arrive', async () => {
    const messages = [msg('1', [voice('a')]), msg('2', [voice('b')])];
    await render(chat(messages));
    await fireEvent.press(screen.getAllByLabelText('Escuchar nota de voz')[0]!);
    await waitFor(() => expect(playsOf('a')).toBe(1));
    await act(async () => the().set({ playing: false, didJustFinish: true }));
    await waitFor(() => expect(playsOf('b')).toBe(1));
    // The person pauses it; then someone writes.
    await fireEvent.press(screen.getAllByLabelText('Pausar nota de voz')[0]!);
    await screen.rerender(chat([...messages, msg('3', [{ type: 'text', text: 'ya lo oigo' }])]));
    await settle();
    expect(playsOf('b')).toBe(1);
    expect(playsOf('a')).toBe(1);
  });

  it('plays the next note on with the chat left, and stops at the end of the run', async () => {
    await render(chat([msg('1', [voice('d')]), msg('2', [voice('e')]), msg('3', [{ type: 'text', text: 'vale' }]), msg('4', [voice('f')])]));
    await fireEvent.press(screen.getAllByLabelText('Escuchar nota de voz')[0]!);
    await waitFor(() => expect(playsOf('d')).toBe(1));
    // The person goes to another screen: the chat and its bubbles are gone.
    await screen.rerender(<></>);
    await act(async () => the().set({ playing: false, didJustFinish: true }));
    await waitFor(() => expect(playsOf('e')).toBe(1));
    await act(async () => the().set({ playing: false, didJustFinish: true }));
    await settle();
    expect(playsOf('f')).toBe(0);
  });

  it('plays nothing next outside a chat\'s list', async () => {
    await render(
      <>
        <AudioClip path="x" durationMs={84_000} labels={{ play: 'uno', pause: 'p1', position: 'pos1' }} />
        <AudioClip path="y" durationMs={84_000} labels={{ play: 'dos', pause: 'p2', position: 'pos2' }} />
      </>,
    );
    await fireEvent.press(screen.getByLabelText('uno'));
    await waitFor(() => expect(playsOf('x')).toBe(1));
    await act(async () => the().set({ playing: false, didJustFinish: true }));
    await settle();
    expect(playsOf('y')).toBe(0);
  });
});

describe('an audio picks up where it was left', () => {
  const clip = (path = 'org/a.m4a') => <AudioClip path={path} durationMs={84_000} labels={{ play: 'Escuchar', pause: 'Pausar', position: 'Posición' }} />;
  const play = async (path = 'org/a.m4a') => {
    await fireEvent.press(screen.getByLabelText('Escuchar'));
    await waitFor(() => expect(playsOf(path)).toBe(1));
  };

  it('keeps its place while it plays, every couple of seconds, and when paused', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    await render(clip());
    await play();
    const p = the();
    now.mockReturnValue(10_000 + KEEP_EVERY_MS);
    await act(async () => p.set({ currentTime: 3 }));
    await settle();
    expect(await stored()).toEqual([['org/a.m4a', 3]]);
    // Sooner than KEEP_EVERY_MS after that: not yet.
    now.mockReturnValue(10_000 + 2 * KEEP_EVERY_MS - 100);
    await act(async () => p.set({ currentTime: 4.9 }));
    await settle();
    expect(await stored()).toEqual([['org/a.m4a', 3]]);
    now.mockReturnValue(10_000 + 2 * KEEP_EVERY_MS);
    await act(async () => p.set({ currentTime: 5.1 }));
    await settle();
    expect(await stored()).toEqual([['org/a.m4a', 5.1]]);
    await act(async () => p.set({ currentTime: 6.4 }));
    await fireEvent.press(screen.getByLabelText('Pausar'));
    await settle();
    expect(await stored()).toEqual([['org/a.m4a', 6.4]]);
    now.mockRestore();
  });

  it('goes on when the chat is left, and keeps its place when the app goes to the background', async () => {
    let onChange: (s: string) => void = () => {};
    jest.spyOn(AppState, 'addEventListener').mockImplementationOnce(((_: string, h: (s: string) => void) => {
      onChange = h;
      return { remove: jest.fn() };
    }) as never);
    await render(clip());
    await play();
    const p = the();
    // Between two of its regular saves.
    jest.spyOn(Date, 'now').mockReturnValue(0);
    await act(async () => p.set({ currentTime: 20.5 }));
    await act(async () => onChange('background'));
    await settle();
    expect(await stored()).toEqual([['org/a.m4a', 20.5]]);
    // The bubble goes (the chat is left): the audio plays on; closing the player keeps where it got to.
    await act(async () => p.set({ currentTime: 31 }));
    p.pause.mockClear();
    await screen.rerender(<></>);
    await settle();
    expect(p.pause).not.toHaveBeenCalled();
    expect(p.status.playing).toBe(true);
    await act(async () => player.close());
    expect(await stored()).toEqual([['org/a.m4a', 31]]);
    jest.mocked(Date.now).mockRestore();
  });

  it('opened again, shows where it was and plays on from there', async () => {
    await savePosition('org/a.m4a', 30);
    await render(clip());
    await settle();
    expect(screen.getByText('0:30')).toBeTruthy();
    expect(screen.getByLabelText('Posición').props.accessibilityValue).toEqual({ text: '0:30 de 1:24' });
    await play();
    const p = the();
    expect(p.seekTo).toHaveBeenCalledWith(30);
    expect(p.seekTo.mock.invocationCallOrder[0]!).toBeLessThan(p.play.mock.invocationCallOrder[0]!);
  });

  it('until the seek back has landed, neither shows nor keeps the player\'s own 0:00', async () => {
    await savePosition('org/a.m4a', 30);
    await render(clip());
    await settle();
    // The player gets there a moment after it starts playing.
    let land: () => void = () => {};
    const seeking = (p: MockPlayer) => p.seekTo.mockImplementationOnce((t: number) => new Promise<void>((done) => (land = () => (p.set({ currentTime: t }), done()))));
    seeking(the());
    await fireEvent.press(screen.getByLabelText('Escuchar'));
    const p = the();
    await waitFor(() => expect(p.seekTo).toHaveBeenCalledWith(30));
    // Playing (as a fast player may report before its seek) at 0:00, more than KEEP_EVERY_MS since nothing.
    await act(async () => p.set({ playing: true, currentTime: 0 }));
    await act(async () => p.set({ playing: false }));
    await settle();
    expect(screen.getByText('0:30')).toBeTruthy();
    expect(await stored()).toEqual([['org/a.m4a', 30]]);
    await act(async () => land());
    await waitFor(() => expect(p.play).toHaveBeenCalled());
    expect(screen.getByText('0:30')).toBeTruthy();
    await act(async () => p.set({ currentTime: 31 }));
    expect(screen.getByText('0:31')).toBeTruthy();
  });

  it('closing the player before the seek back lands keeps the place it had', async () => {
    await savePosition('org/a.m4a', 30);
    await render(clip());
    await settle();
    the().seekTo.mockImplementationOnce(() => new Promise<void>(() => {}));
    await fireEvent.press(screen.getByLabelText('Escuchar'));
    await waitFor(() => expect(the().seekTo).toHaveBeenCalledWith(30));
    await act(async () => player.close());
    await settle();
    expect(await stored()).toEqual([['org/a.m4a', 30]]);
  });

  it('forgets its place once heard to the end, and starts over next time', async () => {
    await savePosition('org/a.m4a', 30);
    await savePosition('org/b.m4a', 12);
    await render(clip());
    await play();
    await act(async () => the().set({ playing: false, currentTime: 84, didJustFinish: true }));
    await settle();
    expect(await stored()).toEqual([['org/b.m4a', 12]]);
    expect(await loadPosition('org/a.m4a')).toBeNull();
  });

  it('without a place kept, shows its length and plays from the start', async () => {
    await render(clip());
    await settle();
    expect(screen.getByText('1:24')).toBeTruthy();
    await play();
    expect(the().seekTo).not.toHaveBeenCalled();
  });

  it('keeps the places of the last 50 audios only', async () => {
    for (let i = 0; i < MAX_KEPT + 5; i++) await savePosition(`n${i}`, i + 1);
    const kept = await stored();
    expect(kept).toHaveLength(MAX_KEPT);
    expect(await loadPosition('n0')).toBeNull();
    expect(await loadPosition('n4')).toBeNull();
    expect(await loadPosition('n5')).toBe(6);
    // Saving an old one again makes it the newest.
    await savePosition('n5', 9);
    expect((await stored()).at(-1)).toEqual(['n5', 9]);
  });

  it('starts at the beginning when what is kept can\'t be read', async () => {
    await AsyncStorage.setItem('ghostaff.audio-positions', '{not json');
    expect(await loadPosition('org/a.m4a')).toBeNull();
    await savePosition('org/a.m4a', 4);
    expect(await loadPosition('org/a.m4a')).toBe(4);
  });
});
