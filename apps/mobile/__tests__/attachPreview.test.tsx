import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { type ReadyFile, pickToAttach } from '@/lib/attach';
import { useMessageActions } from '@/lib/hooks/useMessageActions';

// What was picked shows before it goes, as in WhatsApp (Álvaro, 2026-12-21): a line to write
// something with it, and nothing is sent until «Enviar».

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('@/lib/haptics', () => ({ tap: jest.fn(), success: jest.fn(), selection: jest.fn() }));
jest.mock('@/lib/hooks/useDecisions', () => ({ onInboxChange: () => () => {}, openDecisionsOf: async () => [], answerInWords: async () => {} }));
jest.mock('@/lib/attach', () => ({ ...jest.requireActual('@/lib/attach'), pickToAttach: jest.fn() }));

const none = async () => {};
const actions = { edit: none, remove: none, react: none, pin: none, forward: async () => 'x' };
const photo = (name: string): ReadyFile => ({ data: new Blob(['x']), mediaType: 'image/jpeg', name, uri: `file:///${name}`, width: 4, height: 3 });

let attach: ((kind: 'photos') => Promise<void>) | undefined;
function Chat({ sendFile }: { sendFile: jest.Mock }) {
  const ma = useMessageActions({ messages: [], reactions: [], actions, me: 'ana', canWrite: true, pinned: null, agents: [], send: none, sendFile, jumpTo: () => {}, onError: () => {} });
  attach = ma.attach;
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>{ma.overlays}</SafeAreaProvider>;
}

it('shows the photos picked, and sends them only with «Enviar», the words with the first', async () => {
  jest.mocked(pickToAttach).mockResolvedValue({ files: [photo('a.jpg'), photo('b.jpg')] });
  const sendFile = jest.fn(async (_f: unknown) => {});
  await render(<Chat sendFile={sendFile} />);
  await act(async () => attach!('photos'));
  expect(screen.getByTestId('attach-preview-photo').props.source).toEqual({ uri: 'file:///a.jpg' });
  expect(screen.getByText('1 de 2')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Ver la foto 2'));
  expect(screen.getByTestId('attach-preview-photo').props.source).toEqual({ uri: 'file:///b.jpg' });
  expect(sendFile).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByLabelText('Comentario'), '  la factura de diciembre ');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(sendFile).toHaveBeenCalledTimes(2);
  // Each with where it is on the phone, to show in the chat while it uploads.
  expect(sendFile.mock.calls[0]).toEqual([expect.objectContaining({ name: 'a.jpg', caption: 'la factura de diciembre', quote: null }), 'file:///a.jpg']);
  expect(sendFile.mock.calls[1]).toEqual([expect.objectContaining({ name: 'b.jpg', caption: undefined }), 'file:///b.jpg']);
  expect(sendFile.mock.calls[0]![0]).not.toHaveProperty('uri');
  expect(screen.queryByTestId('attach-preview-photo')).toBeNull();
});

it('sends nothing when closed', async () => {
  jest.mocked(pickToAttach).mockResolvedValue({ files: [photo('a.jpg')] });
  const sendFile = jest.fn(async (_f: unknown) => {});
  await render(<Chat sendFile={sendFile} />);
  await act(async () => attach!('photos'));
  await fireEvent.press(screen.getByLabelText('Cancelar, no enviar'));
  expect(screen.queryByTestId('attach-preview-photo')).toBeNull();
  expect(sendFile).not.toHaveBeenCalled();
});

it('keeps what was picked when it could not be sent, to try again', async () => {
  jest.mocked(pickToAttach).mockResolvedValue({ files: [photo('a.jpg')] });
  const sendFile = jest.fn(async (_f: unknown) => {
    throw new Error('offline');
  });
  await render(<Chat sendFile={sendFile} />);
  await act(async () => attach!('photos'));
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(sendFile).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('attach-preview-photo')).toBeTruthy();
});

it('closes at once, before the files are up, and brings back the one that failed with those after it and the words', async () => {
  jest.mocked(pickToAttach).mockResolvedValue({ files: [photo('a.jpg'), photo('b.jpg'), photo('c.jpg')] });
  let fail: (e: Error) => void = () => {};
  const sendFile = jest
    .fn(async (_f: unknown, _uri?: string) => {})
    .mockResolvedValueOnce(undefined)
    .mockImplementationOnce(() => new Promise<void>((_, rej) => (fail = rej)));
  await render(<Chat sendFile={sendFile} />);
  await act(async () => attach!('photos'));
  await fireEvent.changeText(screen.getByLabelText('Comentario'), 'las tres');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(screen.queryByTestId('attach-preview-photo')).toBeNull();
  await act(async () => fail(new Error('offline')));
  expect(sendFile).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('attach-preview-photo').props.source).toEqual({ uri: 'file:///b.jpg' });
  expect(screen.getByText('1 de 2')).toBeTruthy();
  // The words went with the first, which did go.
  expect(screen.getByLabelText('Comentario').props.value ?? '').toBe('');
});

describe('what another app shared (share-sheet.md, Android)', () => {
  let offer: ((files: ReadyFile[], text: string) => boolean) | undefined;
  let prefill: { key: string; text: string } | null = null;
  function Shared({ sendFile }: { sendFile?: jest.Mock }) {
    const ma = useMessageActions({ messages: [], reactions: [], actions, me: 'ana', canWrite: true, pinned: null, agents: [], send: none, sendFile, jumpTo: () => {}, onError: () => {} });
    offer = ma.offer;
    prefill = ma.prefill;
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>{ma.overlays}</SafeAreaProvider>;
  }

  it('shows the files before they go, with what came with them as the words', async () => {
    const sendFile = jest.fn(async (_f: unknown) => {});
    await render(<Shared sendFile={sendFile} />);
    await act(async () => {
      expect(offer!([photo('captura.jpg')], 'mira esto')).toBe(true);
    });
    expect(screen.getByLabelText('Comentario').props.value).toBe('mira esto');
    expect(sendFile).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Enviar'));
    expect(sendFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'captura.jpg', caption: 'mira esto' }), 'file:///captura.jpg');
  });

  it('puts a link or a text alone in the box, to send or change', async () => {
    await render(<Shared sendFile={jest.fn()} />);
    await act(async () => {
      expect(offer!([], 'https://ghostaff.ai')).toBe(true);
    });
    expect(prefill).toEqual({ key: expect.stringMatching(/^shared-/), text: 'https://ghostaff.ai' });
    expect(screen.queryByTestId('attach-preview')).toBeNull();
  });

  it('says so when the chat takes no files, and keeps the words in the box', async () => {
    await render(<Shared />);
    await act(async () => {
      expect(offer!([photo('a.jpg')], 'para ti')).toBe(false);
    });
    expect(screen.queryByTestId('attach-preview')).toBeNull();
    expect(prefill?.text).toBe('para ti');
  });

  it('refuses a file over 25 MB, as the clip does', async () => {
    const onError = jest.fn();
    function Big() {
      const ma = useMessageActions({ messages: [], reactions: [], actions, me: 'ana', canWrite: true, pinned: null, agents: [], send: none, sendFile: jest.fn(), jumpTo: () => {}, onError });
      offer = ma.offer;
      return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>{ma.overlays}</SafeAreaProvider>;
    }
    await render(<Big />);
    const big = { ...photo('enorme.pdf'), mediaType: 'application/pdf', data: { size: 26 * 1024 * 1024 } as Blob };
    await act(async () => {
      offer!([big], '');
    });
    expect(onError).toHaveBeenCalledWith('«enorme.pdf» pasa de 25 MB.');
    expect(screen.queryByTestId('attach-preview')).toBeNull();
  });
});
