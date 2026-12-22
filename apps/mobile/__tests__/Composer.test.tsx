import { AppState, Linking, Platform, TextInput } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Composer, ReadOnlyComposer } from '@/components/chat/Composer';
import { barsThatFit } from '@/components/chat/RecordingBar';
import { giveBackDraft, saveDraft } from '@/lib/drafts';
import { claimPlayback, releasePlayback } from '@/lib/playback';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import { finger } from '../test/touches';

jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), selectionAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));

// expo-audio is a native module: a recorder that records nothing and a permission we can flip.
let mockRecording = false;
let mockStartedAt = 0;
/** What the recorder reports at least, so a quick test isn't a too-short note. */
let mockMinMillis = 4200;
const mockRecorder = {
  uri: 'file:///cache/ExpoAudio/note.m4a' as string | null,
  prepareToRecordAsync: jest.fn(async () => {}),
  record: jest.fn(() => {
    mockRecording = true;
    mockStartedAt = Date.now();
  }),
  stop: jest.fn(async () => {
    mockRecording = false;
  }),
  pause: jest.fn(() => {
    mockRecording = false;
  }),
  getStatus: () => ({ isRecording: mockRecording, durationMillis: mockRecording ? Math.max(mockMinMillis, Date.now() - mockStartedAt) : 0, metering: -25 }),
};
const mockPermission = jest.fn(async () => ({ granted: true }));
const mockDelete = jest.fn();
/** The phone's files: what exists, by uri. */
const mockFiles = new Set<string>();
const mockPlayer = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(async () => {}) };
jest.mock('expo-audio', () => ({
  useAudioRecorder: () => mockRecorder,
  useAudioPlayer: () => mockPlayer,
  useAudioPlayerStatus: () => ({ playing: false, didJustFinish: false }),
  requestRecordingPermissionsAsync: () => mockPermission(),
  setAudioModeAsync: jest.fn(async () => {}),
  IOSOutputFormat: { MPEG4AAC: 'aac ' },
  AudioQuality: { MEDIUM: 64 },
}));
jest.mock('expo-file-system', () => {
  const join = (parts: unknown[]) => parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/');
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
      mockDelete(this.uri);
    }
    async move(to: File) {
      if (!mockFiles.delete(this.uri)) throw new Error(`no file at ${this.uri}`);
      mockFiles.add(to.uri);
      this.uri = to.uri;
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    create() {}
  }
  return { File, Directory, Paths: { document: new Directory('file:///documents') } };
});

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const names = ['Ana', 'Secretaría'];
const onSend = jest.fn(() => Promise.resolve());

type Note = { audio: Blob; mimeType: string; durationMs: number; waveform: number[] };
const setup = async (onVoiceNote?: (note: Note, tagged: string[]) => Promise<void>, draftKey?: string) => {
  await render(<Composer placeholder="Escribe aquí" names={names} onSend={onSend} onVoiceNote={onVoiceNote} draftKey={draftKey} />);
};

const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
};

/** Let the permission, recorder and file reads settle. */
const settle = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
};

/** A screen reader's «activate» on the mic: a locked note, recording hands-free (holding is lib/hold.ts's, tested apart). */
const record = async (label = 'Grabar nota de voz') => {
  await fireEvent(screen.getByLabelText(label), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
  await settle();
};

const recordAndSend = async () => {
  await record();
  await press('Enviar nota de voz');
  await settle();
};

const backgroundOnDemand = () => {
  let onChange: (s: string) => void = () => {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => {
    onChange = h;
    return { remove: jest.fn() };
  }) as never);
  return (s: string) => act(async () => onChange(s));
};

type Node = { props: Record<string, unknown>; children?: (Node | string)[] | null };
/** The width of the first drawing (an icon's svg) inside the element with this label. */
const iconWidthIn = (label: string): unknown => {
  const find = (n: Node | string | null | undefined, pred: (x: Node) => boolean): Node | null => {
    if (!n || typeof n === 'string') return null;
    if (pred(n)) return n;
    for (const ch of n.children ?? []) {
      const hit = find(ch, pred);
      if (hit) return hit;
    }
    return null;
  };
  const roots = ([] as (Node | null)[]).concat(screen.toJSON() as Node | Node[] | null);
  const button = roots.map((r) => find(r, (x) => x.props.accessibilityLabel === label)).find(Boolean);
  return find(button, (x) => x !== button && x.props.width !== undefined)?.props.width;
};

describe('Composer look', () => {
  it('starts the box at one row on the web, where a textarea defaults to two', async () => {
    const original = Platform.OS;
    Platform.OS = 'web';
    try {
      await setup();
      expect(screen.getByLabelText('Escribe aquí').props.rows).toBe(1);
    } finally {
      Platform.OS = original;
    }
  });

  it('leaves the native box alone', async () => {
    await setup();
    expect(screen.getByLabelText('Escribe aquí').props.rows).toBeUndefined();
  });

  it('draws the @mention chips readable over the wallpaper', async () => {
    await setup();
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), '@');
    const chip = screen.getByLabelText('Mencionar a Ana');
    expect(chip.props.className).toContain('bg-theirs');
    expect(chip.props.className).not.toContain('bg-sunk');
  });

  it('draws its buttons as big as WhatsApp\'s: a 52-point round button and 26-point icons', async () => {
    await render(<Composer placeholder="Escribe aquí" names={names} onSend={onSend} onVoiceNote={jest.fn()} onAttach={jest.fn()} />);
    expect(screen.getByLabelText('Grabar nota de voz').props.className).toMatch(/\bh-\[52px\] w-\[52px\]/);
    for (const label of ['Emojis', 'Adjuntar']) {
      expect(screen.getByLabelText(label).props.className).toMatch(/\bh-\[52px\]/);
      expect(iconWidthIn(label)).toBe(26);
    }
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), 'Hola');
    expect(screen.getByLabelText('Enviar').props.className).toMatch(/\bh-\[52px\] w-\[52px\]/);
  });

  it('puts the cursor in the box each time a reply starts, so the keyboard opens to write it', async () => {
    const focus = (TextInput as unknown as { prototype: { focus: jest.Mock } }).prototype.focus;
    focus.mockClear();
    jest.useFakeTimers();
    try {
      const view = (focusKey: string | null) => <Composer placeholder="Escribe aquí" names={names} onSend={onSend} focusKey={focusKey} />;
      const settle = () => act(async () => jest.advanceTimersByTime(100));
      const { rerender } = await render(view(null));
      await settle();
      expect(focus).not.toHaveBeenCalled();
      await rerender(view('m1:1'));
      // Not in the same frame: the message menu «Responder» came from is still closing.
      expect(focus).not.toHaveBeenCalled();
      await settle();
      expect(focus).toHaveBeenCalledTimes(1);
      await rerender(view('m1:1'));
      await settle();
      expect(focus).toHaveBeenCalledTimes(1);
      // The same message replied to again: a new key, the cursor back in the box.
      await rerender(view('m1:2'));
      await settle();
      expect(focus).toHaveBeenCalledTimes(2);
      await rerender(view(null));
      await settle();
      expect(focus).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('floats the read-only composer without a top line', async () => {
    await render(<ReadOnlyComposer note="Archivado" />);
    const text = screen.getByText(/Solo lectura/);
    const pill = text.parent;
    expect(pill?.props.className).toContain('bg-theirs');
    expect(pill?.parent?.props.className).not.toMatch(/border-t|bg-surface/);
  });
});

describe('Composer voice notes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRecording = false;
    mockMinMillis = 4200;
    mockPermission.mockResolvedValue({ granted: true });
    mockRecorder.uri = 'file:///cache/ExpoAudio/note.m4a';
    mockFiles.clear();
    mockFiles.add('file:///cache/ExpoAudio/note.m4a');
    globalThis.fetch = jest.fn(async () => ({ blob: async () => new Blob(['voz'], { type: '' }) })) as unknown as typeof fetch;
  });

  it('has no mic without onVoiceNote', async () => {
    await setup();
    expect(screen.queryByLabelText('Grabar nota de voz')).toBeNull();
    expect(screen.getByLabelText('Enviar')).toBeTruthy();
  });

  it('draws the mic in the chat violet', async () => {
    await setup(jest.fn());
    const className = screen.getByLabelText('Grabar nota de voz').props.className as string;
    expect(className).toContain('bg-chat-accent');
    expect(className).not.toMatch(/bg-accent/);
    expect(screen.getByTestId('composer').props.className).not.toContain('border-t');
  });

  it('shows the mic while the box is empty and send once there is text, as in WhatsApp', async () => {
    await setup(jest.fn());
    expect(screen.getByLabelText('Grabar nota de voz')).toBeTruthy();
    expect(screen.queryByLabelText('Enviar')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), 'Hola');
    expect(screen.queryByLabelText('Grabar nota de voz')).toBeNull();
    expect(screen.getByLabelText('Enviar')).toBeTruthy();
  });

  it('records and sends the note as audio, with its length', async () => {
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await record();
    expect(screen.getByTestId('recording-locked')).toBeTruthy();
    expect(screen.getByText('0:00')).toBeTruthy();
    await press('Enviar nota de voz');
    await settle();
    expect(onVoiceNote).toHaveBeenCalledTimes(1);
    const note = onVoiceNote.mock.calls[0]![0];
    expect(note.audio).toBeInstanceOf(Blob);
    expect(note.mimeType).toBe('audio/mp4');
    expect(note.durationMs).toBeGreaterThanOrEqual(4200);
    expect(onSend).not.toHaveBeenCalled();
    expect(mockDelete).toHaveBeenCalled();
    expect(screen.getByLabelText('Escribe aquí')).toBeTruthy();
  });

  it('keeps the phone from locking itself while it records, paused too, and lets it lock once sent', async () => {
    await setup(jest.fn(async () => {}));
    expect(activateKeepAwakeAsync).not.toHaveBeenCalled();
    await record();
    expect(activateKeepAwakeAsync).toHaveBeenCalledWith('voice-note');
    await press('Pausar la grabación');
    expect(deactivateKeepAwake).not.toHaveBeenCalled();
    await press('Seguir grabando');
    expect(deactivateKeepAwake).not.toHaveBeenCalled();
    await press('Enviar nota de voz');
    await settle();
    expect(deactivateKeepAwake).toHaveBeenCalledWith('voice-note');
  });

  it('lets the phone lock again when the screen is left mid-note', async () => {
    await setup(jest.fn(async () => {}));
    await record();
    await screen.unmount();
    expect(deactivateKeepAwake).toHaveBeenCalledWith('voice-note');
  });

  it('pauses a locked note and goes on where it left off', async () => {
    await setup(jest.fn(async () => {}));
    await record();
    await press('Pausar la grabación');
    expect(mockRecorder.pause).toHaveBeenCalled();
    expect(screen.getByLabelText(/En pausa/)).toBeTruthy();
    await press('Seguir grabando');
    expect(mockRecorder.record).toHaveBeenCalledTimes(2);
  });

  it('with only @mentions in the box, the note goes tagged to them and the box empties (general-chat.md)', async () => {
    const onVoiceNote = jest.fn(async (_: Note, _tagged: string[]) => {});
    await setup(onVoiceNote);
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), '@Secretaría ');
    expect(screen.getByLabelText('Grabar nota de voz para Secretaría')).toBeTruthy();
    await record('Grabar nota de voz para Secretaría');
    await press('Enviar nota de voz');
    await settle();
    expect(onVoiceNote.mock.calls[0]![1]).toEqual(['Secretaría']);
    expect(screen.getByLabelText('Escribe aquí').props.value).toBe('');
  });

  it('sends audio/mp4 for a phone recording whatever type the file read gives', async () => {
    globalThis.fetch = jest.fn(async () => ({ blob: async () => new Blob(['voz'], { type: 'audio/x-m4a' }) })) as unknown as typeof fetch;
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await recordAndSend();
    expect(onVoiceNote.mock.calls[0]![0].mimeType).toBe('audio/mp4');
  });

  it('sends the browser’s own type for a web recording and releases it', async () => {
    mockRecorder.uri = 'blob:http://localhost/1';
    const revoke = jest.fn();
    const URLWithRevoke = URL as unknown as { revokeObjectURL?: (u: string) => void };
    const saved = URLWithRevoke.revokeObjectURL;
    URLWithRevoke.revokeObjectURL = revoke;
    globalThis.fetch = jest.fn(async () => ({ blob: async () => new Blob(['voz'], { type: 'audio/webm' }) })) as unknown as typeof fetch;
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await recordAndSend();
    expect(onVoiceNote.mock.calls[0]![0].mimeType).toBe('audio/webm');
    expect(revoke).toHaveBeenCalledWith('blob:http://localhost/1');
    URLWithRevoke.revokeObjectURL = saved;
  });

  it('a double press of send sends once', async () => {
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await record();
    const send = screen.getByLabelText('Enviar nota de voz');
    await fireEvent.press(send);
    await fireEvent.press(send);
    await settle();
    expect(onVoiceNote).toHaveBeenCalledTimes(1);
  });

  it('says it is sending, with a spinner, while it goes', async () => {
    let done: () => void = () => {};
    await setup(() => new Promise<void>((r) => (done = r)));
    await recordAndSend();
    expect(screen.getByText('Enviando la nota…')).toBeTruthy();
    expect(screen.queryByLabelText('Enviar nota de voz')).toBeNull();
    expect(JSON.stringify(screen.toJSON()).match(/ActivityIndicator/g)).toHaveLength(1);
    await act(async () => done());
    expect(screen.queryByText('Enviando la nota…')).toBeNull();
    expect(screen.getByLabelText('Escribe aquí')).toBeTruthy();
  });

  it('keeps a note that did not go, and sends the same recording again', async () => {
    const onVoiceNote = jest.fn<Promise<void>, [Note]>().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);
    await setup(onVoiceNote);
    await recordAndSend();
    expect(screen.getByText('No se ha enviado la nota.')).toBeTruthy();
    expect(mockDelete).not.toHaveBeenCalled(); // its file stays until it goes
    await press('Enviar la nota');
    await settle();
    expect(onVoiceNote).toHaveBeenCalledTimes(2);
    expect(onVoiceNote.mock.calls[1]![0]).toBe(onVoiceNote.mock.calls[0]![0]);
    expect(screen.queryByText('No se ha enviado la nota.')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1); // not read again
    expect(mockDelete).toHaveBeenCalledWith('file:///cache/ExpoAudio/note.m4a');
  });

  describe('kept on the phone for its chat (lib/unsentNotes.ts)', () => {
    const KEY = 'user-1:org-1:general';
    const KEPT_AT = `file:///documents/unsent-notes/${encodeURIComponent(KEY)}.m4a`;
    beforeEach(async () => {
      await AsyncStorage.clear();
    });

    it('a note that did not go survives leaving the chat, and is sent when it opens again', async () => {
      const onVoiceNote = jest.fn<Promise<void>, [Note]>().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);
      await setup(onVoiceNote, KEY);
      await recordAndSend();
      expect(mockFiles.has(KEPT_AT)).toBe(true);
      expect(JSON.parse((await AsyncStorage.getItem(`ghostaff.unsentNote.${KEY}`))!)).toMatchObject({ uri: KEPT_AT, durationMs: expect.any(Number) });
      await screen.unmount();
      expect(mockFiles.has(KEPT_AT)).toBe(true);

      await setup(onVoiceNote, KEY);
      await settle();
      expect(screen.getByText('Tienes una nota de voz sin enviar.')).toBeTruthy();
      expect(screen.getByLabelText('Escuchar la nota')).toBeTruthy();
      await press('Enviar la nota');
      await settle();
      expect(onVoiceNote).toHaveBeenCalledTimes(2);
      expect(onVoiceNote.mock.calls[1]![0]).toMatchObject({ mimeType: 'audio/mp4', durationMs: onVoiceNote.mock.calls[0]![0].durationMs });
      expect(mockFiles.has(KEPT_AT)).toBe(false);
      expect(await AsyncStorage.getItem(`ghostaff.unsentNote.${KEY}`)).toBeNull();
    });

    it('another chat does not get it', async () => {
      await setup(jest.fn<Promise<void>, [Note]>().mockRejectedValue(new Error('boom')), KEY);
      await recordAndSend();
      await screen.unmount();
      await setup(jest.fn(async (_: Note) => {}), 'user-1:org-1:agent:a1');
      await settle();
      expect(screen.queryByText('Tienes una nota de voz sin enviar.')).toBeNull();
    });

    it('discarding takes it off the phone', async () => {
      await setup(jest.fn<Promise<void>, [Note]>().mockRejectedValue(new Error('boom')), KEY);
      await recordAndSend();
      await press('Descartar la nota');
      await settle();
      expect(mockFiles.has(KEPT_AT)).toBe(false);
      expect(await AsyncStorage.getItem(`ghostaff.unsentNote.${KEY}`)).toBeNull();
    });

    it('a sent note leaves nothing behind', async () => {
      await setup(jest.fn(async (_: Note) => {}), KEY);
      await recordAndSend();
      expect(mockFiles.size).toBe(0);
      expect(await AsyncStorage.getItem(`ghostaff.unsentNote.${KEY}`)).toBeNull();
    });

    it('a new note waits until the one that did not go is sent or discarded', async () => {
      await setup(jest.fn<Promise<void>, [Note]>().mockRejectedValue(new Error('boom')), KEY);
      await recordAndSend();
      mockRecorder.record.mockClear();
      await record();
      expect(mockRecorder.record).not.toHaveBeenCalled();
      expect(screen.getByText('Antes, envía o descarta la nota que no se ha enviado.')).toBeTruthy();
      expect(mockFiles.has(KEPT_AT)).toBe(true);
    });
  });

  it('says the sign-in ended when the engine refuses who sent it, and keeps the note', async () => {
    await setup(jest.fn(async () => Promise.reject(Object.assign(new Error('x'), { code: 'unauthorized', status: 401 }))));
    await recordAndSend();
    expect(screen.getByText('Tu sesión ha caducado. Sal y vuelve a entrar: la nota se queda guardada en este chat.')).toBeTruthy();
    expect(screen.getByLabelText('Enviar la nota')).toBeTruthy();
  });

  it('discards a note that did not go', async () => {
    const onVoiceNote = jest.fn<Promise<void>, [Note]>().mockRejectedValue(new Error('boom'));
    await setup(onVoiceNote);
    await recordAndSend();
    await press('Descartar la nota');
    expect(screen.queryByText('No se ha enviado la nota.')).toBeNull();
    expect(screen.queryByLabelText('Enviar la nota')).toBeNull();
  });

  it('typing keeps a waiting note’s line, and clears a passing message', async () => {
    await setup(jest.fn<Promise<void>, [Note]>().mockRejectedValue(new Error('boom')));
    await recordAndSend();
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), 'a');
    expect(screen.getByText('No se ha enviado la nota.')).toBeTruthy();
    await press('Descartar la nota');
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), '');
    mockPermission.mockResolvedValue({ granted: false });
    await record();
    expect(screen.getByText(/no tiene permiso/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), 'ab');
    expect(screen.queryByText(/no tiene permiso/)).toBeNull();
  });

  it('says so when too many notes were sent, and keeps the note for later', async () => {
    await setup(jest.fn(async () => Promise.reject(Object.assign(new Error('x'), { code: 'too_many' }))));
    await recordAndSend();
    expect(screen.getByText('Has enviado muchas notas de voz en la última hora. Espera un poco.')).toBeTruthy();
    expect(screen.getByLabelText('Enviar la nota')).toBeTruthy();
  });

  it('says so when the transcription is over its quota, and keeps the note to send again', async () => {
    await setup(jest.fn(async () => Promise.reject(Object.assign(new Error('x'), { code: 'provider_busy', status: 503 }))));
    await recordAndSend();
    expect(screen.getByText('Hay muchas notas a la vez. La tuya sigue aquí: prueba otra vez en un minuto.')).toBeTruthy();
    expect(screen.getByLabelText('Enviar la nota')).toBeTruthy();
  });

  it('says so when the note is too long, with nothing to send again', async () => {
    await setup(jest.fn(async () => Promise.reject(Object.assign(new Error('x'), { code: 'too_large' }))));
    await recordAndSend();
    expect(screen.getByText('La nota es demasiado larga.')).toBeTruthy();
    expect(screen.queryByLabelText('Enviar la nota')).toBeNull();
  });

  it('sends nothing for a tap by mistake', async () => {
    mockMinMillis = 300;
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await recordAndSend();
    expect(onVoiceNote).not.toHaveBeenCalled();
    expect(screen.getByText('La nota es demasiado corta.')).toBeTruthy();
    expect(mockDelete).toHaveBeenCalled();
  });

  it('taps the phone lightly when a held note starts recording, and again when it slides up and locks', async () => {
    await setup(jest.fn(async () => {}));
    jest.mocked(Haptics.impactAsync).mockClear();
    const f = await finger(screen.getByLabelText('Grabar nota de voz'));
    await settle();
    expect(screen.getByTestId('recording-holding')).toBeTruthy();
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenLastCalledWith('light');
    await f.to(0, -30);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    await f.to(0, -80);
    await settle();
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(2);
    // Locked under the finger, the mic stays until it lets go: the panel comes after.
    expect(screen.getByText('Suelta y sigue grabando')).toBeTruthy();
    expect(screen.getByLabelText('Grabar nota de voz')).toBeTruthy();
    await f.up();
    await settle();
    expect(screen.getByTestId('recording-locked')).toBeTruthy();
    await press('Descartar la grabación');
    await settle();
  });

  it('slid up to lock and let go, sends with the first tap on «Enviar»', async () => {
    const onVoiceNote = jest.fn(async () => {});
    await setup(onVoiceNote);
    const f = await finger(screen.getByLabelText('Grabar nota de voz'));
    await settle();
    await f.to(0, -80);
    await f.up();
    await settle();
    expect(onVoiceNote).not.toHaveBeenCalled();
    await press('Enviar nota de voz');
    await settle();
    expect(onVoiceNote).toHaveBeenCalledTimes(1);
  });

  it('grows while held without taking more room, so nothing around it moves', async () => {
    await setup(jest.fn(async () => {}));
    const mic = () => screen.getByLabelText('Grabar nota de voz');
    expect(mic().props.className).toMatch(/\bh-\[52px\] w-\[52px\]/);
    await finger(mic());
    await settle();
    expect(mic().props.className).toMatch(/\bh-\[52px\] w-\[52px\]/);
    expect(JSON.stringify(mic().props.style)).toContain('"scale"');
  });

  it('pauses the audio playing when the mic is pressed, as in WhatsApp', async () => {
    const player = { pause: jest.fn() };
    claimPlayback(player);
    await setup(jest.fn());
    await record();
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('recording-locked')).toBeTruthy();
    releasePlayback(player);
  });

  it('cancelling goes back to the box and never sends', async () => {
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await record();
    await press('Descartar la grabación');
    await settle();
    expect(screen.getByLabelText('Escribe aquí')).toBeTruthy();
    expect(screen.getByLabelText('Grabar nota de voz')).toBeTruthy();
    expect(onVoiceNote).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says so when the microphone is not allowed', async () => {
    mockPermission.mockResolvedValue({ granted: false });
    await setup(jest.fn());
    await record();
    expect(screen.getByText('Ghostaff no tiene permiso para usar el micrófono.')).toBeTruthy();
    expect(mockRecorder.record).not.toHaveBeenCalled();
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await press('Abrir ajustes');
    expect(openSettings).toHaveBeenCalled();
  });

  it('going to the background stops the note and keeps it unsent', async () => {
    const goTo = backgroundOnDemand();
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await record();
    await goTo('active');
    expect(screen.getByTestId('recording-locked')).toBeTruthy();
    await goTo('background');
    await settle();
    expect(onVoiceNote).not.toHaveBeenCalled();
    expect(screen.getByText('La nota se ha parado sin enviar.')).toBeTruthy();
    await press('Enviar la nota');
    await settle();
    expect(onVoiceNote).toHaveBeenCalledTimes(1);
    jest.restoreAllMocks();
  });

  it('survives the permission dialog sending the app to the background', async () => {
    const goTo = backgroundOnDemand();
    let allow: (r: { granted: boolean }) => void = () => {};
    mockPermission.mockImplementationOnce(() => new Promise((r) => (allow = r)));
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await fireEvent(screen.getByLabelText('Grabar nota de voz'), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    await goTo('background'); // Android's dialog
    await act(async () => allow({ granted: true }));
    await settle();
    expect(screen.getByTestId('recording-locked')).toBeTruthy();
    await press('Enviar nota de voz');
    await settle();
    expect(onVoiceNote).toHaveBeenCalledTimes(1);
    jest.restoreAllMocks();
  });

  describe('with a clock', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('keeps the note unsent when the recorder stops by itself (a call took the microphone)', async () => {
      const onVoiceNote = jest.fn(async (_: Note) => {});
      await setup(onVoiceNote);
      await record();
      await act(async () => {
        jest.advanceTimersByTime(3000);
      });
      mockRecording = false;
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      await settle();
      expect(onVoiceNote).not.toHaveBeenCalled();
      expect(screen.getByText('La nota se ha parado sin enviar.')).toBeTruthy();
    });

    it('draws the wave across the whole recording bar, as many bars as fit', async () => {
      await setup(jest.fn(async (_: Note) => {}));
      await record();
      // 300 pt fit 67 bars of 2.5 with 2 between; it used to stop at 32, half a phone's bar.
      await fireEvent(screen.getByTestId('live-wave', { includeHiddenElements: true }), 'layout', { nativeEvent: { layout: { width: 300, height: 24, x: 0, y: 0 } } });
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(screen.getByTestId('live-wave', { includeHiddenElements: true }).children).toHaveLength(barsThatFit(300));
      expect(barsThatFit(300)).toBe(67);
    });

    it('counts the seconds and sends by itself at 10:00', async () => {
      mockMinMillis = 0;
      const onVoiceNote = jest.fn(async (_: Note) => {});
      await setup(onVoiceNote);
      await record();
      await act(async () => {
        jest.advanceTimersByTime(65_000);
      });
      expect(screen.getByText('1:05')).toBeTruthy();
      expect(onVoiceNote).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(535_000);
      });
      await settle();
      expect(onVoiceNote).toHaveBeenCalledTimes(1);
      expect(onVoiceNote.mock.calls[0]![0].durationMs).toBeGreaterThanOrEqual(600_000);
      // How loud it was, from the recorder's metering, folded to the bubble's bars.
      expect(onVoiceNote.mock.calls[0]![0].waveform).toHaveLength(40);
      expect(onVoiceNote.mock.calls[0]![0].waveform[0]).toBeCloseTo(0.5);
    });
  });

  it('discards a recording when the screen is left', async () => {
    const onVoiceNote = jest.fn(async (_: Note) => {});
    await setup(onVoiceNote);
    await record();
    await screen.unmount();
    await settle();
    expect(mockRecorder.stop).toHaveBeenCalled();
    expect(onVoiceNote).not.toHaveBeenCalled();
  });
});

describe('holding the mic (lib/hold.ts)', () => {
  const { holdMove, holdRelease, CANCEL_DX, LOCK_DY, TAP_MS } = jest.requireActual('@/lib/hold') as typeof import('@/lib/hold');
  it('slid far enough left cancels, up locks, and cancel wins', () => {
    expect(holdMove(-CANCEL_DX, 0)).toBe('cancel');
    expect(holdMove(0, -LOCK_DY)).toBe('lock');
    expect(holdMove(-CANCEL_DX - 1, -LOCK_DY - 1)).toBe('cancel');
    expect(holdMove(-20, -20)).toBe('none');
  });
  it('a press shorter than a moment is a tap, not a note', () => {
    expect(holdRelease(TAP_MS - 1)).toBe('tap');
    expect(holdRelease(TAP_MS + 1)).toBe('send');
  });
});

describe('Composer drafts (lib/drafts.ts)', () => {
  const box = () => screen.getByLabelText('Escribe aquí');
  const withDraft = (draftKey: string, extra: Partial<Parameters<typeof Composer>[0]> = {}) => (
    <Composer placeholder="Escribe aquí" names={names} onSend={onSend} draftKey={draftKey} {...extra} />
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps what was typed and not sent when the chat is left and opened again', async () => {
    const first = await render(withDraft('u:o:agent:a'));
    await fireEvent.changeText(box(), 'Mañana te paso');
    await first.unmount();
    await render(withDraft('u:o:agent:a'));
    expect(box().props.value).toBe('Mañana te paso');
  });

  it('keeps each chat’s draft apart', async () => {
    const first = await render(withDraft('u:o:agent:b'));
    await fireEvent.changeText(box(), 'Para B');
    await first.unmount();
    await render(withDraft('u:o:agent:c'));
    expect(box().props.value).toBe('');
  });

  it('forgets the draft once it is sent', async () => {
    const first = await render(withDraft('u:o:agent:d'));
    await fireEvent.changeText(box(), 'Hola');
    await press('Enviar');
    await settle();
    expect(onSend).toHaveBeenCalledWith('Hola');
    await first.unmount();
    await render(withDraft('u:o:agent:d'));
    expect(box().props.value).toBe('');
  });

  it('keeps the draft when sending fails', async () => {
    const first = await render(withDraft('u:o:agent:e', { onSend: jest.fn(() => Promise.reject(new Error('sin red'))) }));
    await fireEvent.changeText(box(), 'No se fue');
    await press('Enviar');
    await settle();
    // Back in the box, and kept with the chat's draft.
    expect(box().props.value).toBe('No se fue');
    await first.unmount();
    await render(withDraft('u:o:agent:e'));
    expect(box().props.value).toBe('No se fue');
  });

  it('survives closing the app: read back from the phone', async () => {
    jest.useFakeTimers();
    try {
      saveDraft('u:o:agent:f', 'Guardado');
      jest.advanceTimersByTime(1000);
    } finally {
      jest.useRealTimers();
    }
    expect(await AsyncStorage.getItem('ghostaff.draft.u:o:agent:f')).toBe('Guardado');
    // A fresh start knows nothing in memory: only the phone has it.
    await AsyncStorage.setItem('ghostaff.draft.u:o:agent:g', 'De ayer');
    await render(withDraft('u:o:agent:g'));
    await settle();
    expect(box().props.value).toBe('De ayer');
  });

  it('editing a message doesn’t touch the draft, which comes back after', async () => {
    const view = await render(withDraft('u:o:agent:h'));
    await fireEvent.changeText(box(), 'Mi borrador');
    await view.rerender(withDraft('u:o:agent:h', { prefill: { key: 'm1', text: 'Mensaje viejo' } }));
    expect(box().props.value).toBe('Mensaje viejo');
    await fireEvent.changeText(box(), 'Mensaje corregido');
    await view.rerender(withDraft('u:o:agent:h', { prefill: null }));
    expect(box().props.value).toBe('Mi borrador');
  });
});

describe('an app password pasted in the box (mail-from-direccion.md)', () => {
  const PASSWORD = 'qwrt zxcv bnmk plkj';
  beforeEach(() => jest.clearAllMocks());

  it('is never sent: it leaves the box and goes to the mail card', async () => {
    const onPassword = jest.fn(() => true);
    await render(<Composer placeholder="Escribe aquí" names={names} onSend={onSend} onPassword={onPassword} />);
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), `toma ${PASSWORD}`);
    await press('Enviar');
    await settle();
    expect(onSend).not.toHaveBeenCalled();
    expect(onPassword).toHaveBeenCalledWith('qwrtzxcvbnmkplkj');
    expect(screen.getByLabelText('Escribe aquí').props.value).toBe('toma');
    expect(screen.getByTestId('password-note').props.children).toMatch(/Está en la tarjeta del correo/);
  });

  it('with no card to take it, says how to connect the mail, and still sends nothing', async () => {
    await render(<Composer placeholder="Escribe aquí" names={names} onSend={onSend} onPassword={() => false} />);
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), PASSWORD);
    await press('Enviar');
    await settle();
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByTestId('password-note').props.children).toMatch(/pídeselo a Dirección/);
  });

  it('sends ordinary words as always', async () => {
    await render(<Composer placeholder="Escribe aquí" names={names} onSend={onSend} onPassword={() => true} />);
    await fireEvent.changeText(screen.getByLabelText('Escribe aquí'), 'para esta casa hace falta luz');
    await press('Enviar');
    await settle();
    expect(onSend).toHaveBeenCalledWith('para esta casa hace falta luz');
  });
});

describe('while an agent writes', () => {
  it('the box stays as it is: no camera beside the clip, and stopping the reply is on the reply (Message)', async () => {
    await render(<Composer placeholder="Escribe aquí" names={names} onSend={onSend} onVoiceNote={async () => {}} onAttach={jest.fn()} />);
    expect(screen.queryByLabelText('Hacer una foto')).toBeNull();
    expect(screen.queryByLabelText('Detener la respuesta')).toBeNull();
    expect(screen.getByLabelText('Adjuntar')).toBeTruthy();
    expect(screen.getByLabelText('Grabar nota de voz')).toBeTruthy();
  });
});

describe('a message leaves the box at once', () => {
  const box = () => screen.getByLabelText('Escribe aquí');
  const waiting = () => {
    let reject!: (e: unknown) => void;
    const send = jest.fn((_: string) => new Promise<void>((_res, rej) => (reject = rej)));
    return { send, fail: (e: unknown) => act(async () => reject(e)) };
  };

  it('empties the box before the server answers, and another can be sent meanwhile', async () => {
    const { send } = waiting();
    await render(<Composer placeholder="Escribe aquí" names={names} onSend={send} />);
    await fireEvent.changeText(box(), 'Hola');
    await press('Enviar');
    expect(send).toHaveBeenCalledWith('Hola');
    expect(box().props.value).toBe('');
    await fireEvent.changeText(box(), 'Otra');
    await press('Enviar');
    expect(send).toHaveBeenLastCalledWith('Otra');
  });

  it('gives the words back with what happened when it fails, unless something new is written', async () => {
    const { send, fail } = waiting();
    await render(<Composer placeholder="Escribe aquí" names={names} onSend={send} />);
    await fireEvent.changeText(box(), 'Hola');
    await press('Enviar');
    await fail(new Error('Sin conexión'));
    expect(box().props.value).toBe('Hola');
    expect(screen.getByText(/Sin conexión/)).toBeTruthy();

    await press('Enviar');
    await fireEvent.changeText(box(), 'Lo nuevo');
    await fail(new Error('Sin conexión'));
    expect(box().props.value).toBe('Lo nuevo');
  });

  it('holds the words until sent where nothing else would show them (holdsUntilSent)', async () => {
    const { send } = waiting();
    await render(<Composer placeholder="Escribe aquí" names={names} onSend={send} holdsUntilSent />);
    await fireEvent.changeText(box(), 'Un agente que lleve las facturas');
    await press('Enviar');
    expect(send).toHaveBeenCalled();
    expect(box().props.value).toBe('Un agente que lleve las facturas');
  });
});

describe('words given back from another screen (outbox.ts)', () => {
  const box = () => screen.getByLabelText('Escribe aquí');
  const view = (key: string) => <Composer placeholder="Escribe aquí" names={names} onSend={onSend} draftKey={key} />;

  it('come back into an empty box on screen', async () => {
    await render(view('me:o:agent:g1'));
    await act(async () => giveBackDraft('me:o:agent:g1', '¿Seguro?'));
    expect(box().props.value).toBe('¿Seguro?');
  });

  it('never over what is being written', async () => {
    await render(view('me:o:agent:g2'));
    await fireEvent.changeText(box(), 'Otra cosa');
    await act(async () => giveBackDraft('me:o:agent:g2', '¿Seguro?'));
    expect(box().props.value).toBe('Otra cosa');
  });

  it("wait as the chat's draft when its box isn't open", async () => {
    await act(async () => giveBackDraft('me:o:agent:g3', '¿Seguro?'));
    await render(view('me:o:agent:g3'));
    expect(box().props.value).toBe('¿Seguro?');
  });
});
