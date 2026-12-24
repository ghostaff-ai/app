import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Composer } from '@/components/chat/Composer';
import { type ReadyFile, pickToAttach } from '@/lib/attach';
import { useMessageActions } from '@/lib/hooks/useMessageActions';

// What was picked waits inside the text box, above the words (Álvaro, 2026-12-22): the chat stays
// in sight, and nothing is sent until «Enviar».

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('@/lib/haptics', () => ({ tap: jest.fn(), success: jest.fn(), selection: jest.fn() }));
jest.mock('@/lib/hooks/useDecisions', () => ({ onInboxChange: () => () => {}, openDecisionsOf: async () => [], answerInWords: async () => {} }));
jest.mock('@/lib/attach', () => ({ ...jest.requireActual('@/lib/attach'), pickToAttach: jest.fn() }));

const none = async () => {};
const actions = { edit: none, remove: none, react: none, pin: none, forward: async () => 'x' };
const photo = (name: string): ReadyFile => ({ data: new Blob(['x']), mediaType: 'image/jpeg', name, uri: `file:///${name}`, width: 4, height: 3 });
const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

let ma: ReturnType<typeof useMessageActions>;
function Chat({ sendFile, send = none, onError = () => {}, chat = 'a' }: { sendFile?: jest.Mock; send?: () => Promise<void>; onError?: (e: string) => void; chat?: string }) {
  ma = useMessageActions({ messages: [], reactions: [], actions, me: 'ana', canWrite: true, pinned: null, agents: [], send, sendFile, chat, jumpTo: () => {}, onError });
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <Composer placeholder="Mensaje" names={[]} onSend={ma.send} onVoiceNote={ma.sendVoice ?? none} prefill={ma.prefill} onAttach={ma.attach} attaching={ma.sendingFiles} attached={ma.attached} />
    </SafeAreaProvider>
  );
}
const pick = async (...names: string[]) => {
  jest.mocked(pickToAttach).mockResolvedValue({ files: names.map(photo) });
  await act(async () => ma.attach!('photos'));
};
const shown = () => screen.queryAllByTestId('attached-photo').map((p) => p.props.source.uri);
const box = () => screen.getByLabelText('Mensaje');

it('shows the photos picked in the box, and sends them only with «Enviar», the words with the first', async () => {
  const sendFile = jest.fn(async (_f: unknown) => {});
  const send = jest.fn(none);
  await render(<Chat sendFile={sendFile} send={send} />);
  await pick('a.jpg', 'b.jpg');
  expect(shown()).toEqual(['file:///a.jpg', 'file:///b.jpg']);
  expect(sendFile).not.toHaveBeenCalled();
  await fireEvent.changeText(box(), '  la factura de diciembre ');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(sendFile).toHaveBeenCalledTimes(2);
  // Each with where it is on the phone, to show in the chat while it uploads.
  expect(sendFile.mock.calls[0]).toEqual([expect.objectContaining({ name: 'a.jpg', caption: 'la factura de diciembre', quote: null }), 'file:///a.jpg']);
  expect(sendFile.mock.calls[1]).toEqual([expect.objectContaining({ name: 'b.jpg', caption: undefined }), 'file:///b.jpg']);
  expect(sendFile.mock.calls[0]![0]).not.toHaveProperty('uri');
  expect(send).not.toHaveBeenCalled();
  expect(shown()).toEqual([]);
  expect(box().props.value).toBe('');
});

it('sends a photo with no words: the mic gives way to «Enviar»', async () => {
  const sendFile = jest.fn(async (_f: unknown) => {});
  await render(<Chat sendFile={sendFile} />);
  expect(screen.queryByLabelText('Enviar')).toBeNull();
  await pick('a.jpg');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(sendFile).toHaveBeenCalledTimes(1);
});

it('takes one out with its ×, keeping the rest and the words, and adds what is picked next', async () => {
  const sendFile = jest.fn(async (_f: unknown) => {});
  await render(<Chat sendFile={sendFile} />);
  await pick('a.jpg', 'b.jpg');
  await fireEvent.changeText(box(), 'mira');
  await fireEvent.press(screen.getByLabelText('Quitar a.jpg'));
  await pick('c.jpg');
  expect(shown()).toEqual(['file:///b.jpg', 'file:///c.jpg']);
  expect(box().props.value).toBe('mira');
  expect(sendFile).not.toHaveBeenCalled();
});

it('gives back the photo and the words when it could not be sent, to try again', async () => {
  const sendFile = jest.fn(async (_f: unknown) => {
    throw new Error('offline');
  });
  await render(<Chat sendFile={sendFile} />);
  await pick('a.jpg');
  await fireEvent.changeText(box(), 'la factura');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(sendFile).toHaveBeenCalledTimes(1);
  expect(shown()).toEqual(['file:///a.jpg']);
  expect(box().props.value).toBe('la factura');
  expect(screen.getByText(/No se ha enviado/)).toBeTruthy();
});

it('leaves the box at once, and brings back the one that failed with those after it, without the words that went', async () => {
  let fail: (e: Error) => void = () => {};
  const sendFile = jest
    .fn(async (_f: unknown, _uri?: string) => {})
    .mockResolvedValueOnce(undefined)
    .mockImplementationOnce(() => new Promise<void>((_, rej) => (fail = rej)));
  const onError = jest.fn();
  await render(<Chat sendFile={sendFile} onError={onError} />);
  await pick('a.jpg', 'b.jpg', 'c.jpg');
  await fireEvent.changeText(box(), 'las tres');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(shown()).toEqual([]);
  await act(async () => fail(new Error('offline')));
  expect(sendFile).toHaveBeenCalledTimes(2);
  expect(shown()).toEqual(['file:///b.jpg', 'file:///c.jpg']);
  expect(box().props.value).toBe('');
  expect(onError).toHaveBeenCalledTimes(1);
});

it('never carries a photo picked for one chat into another', async () => {
  const view = await render(<Chat sendFile={jest.fn()} chat="a" />);
  await pick('a.jpg');
  await view.rerender(<Chat sendFile={jest.fn()} chat="b" />);
  expect(shown()).toEqual([]);
});

describe('what another app shared (share-sheet.md, Android)', () => {
  it('puts the files and the words that came with them in the box', async () => {
    const sendFile = jest.fn(async (_f: unknown) => {});
    await render(<Chat sendFile={sendFile} />);
    await act(async () => {
      expect(ma.offer([photo('captura.jpg')], 'mira esto')).toBe(true);
    });
    expect(shown()).toEqual(['file:///captura.jpg']);
    expect(box().props.value).toBe('mira esto');
    expect(sendFile).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Enviar'));
    expect(sendFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'captura.jpg', caption: 'mira esto' }), 'file:///captura.jpg');
    expect(box().props.value).toBe('');
  });

  it('puts a link or a text alone in the box, to send or change', async () => {
    await render(<Chat sendFile={jest.fn()} />);
    await act(async () => {
      expect(ma.offer([], 'https://ghostaff.ai')).toBe(true);
    });
    expect(box().props.value).toBe('https://ghostaff.ai');
    expect(shown()).toEqual([]);
  });

  it('says so when the chat takes no files, and keeps the words in the box', async () => {
    await render(<Chat />);
    await act(async () => {
      expect(ma.offer([photo('a.jpg')], 'para ti')).toBe(false);
    });
    expect(shown()).toEqual([]);
    expect(box().props.value).toBe('para ti');
  });

  it('refuses a file over 25 MB, as the clip does', async () => {
    const onError = jest.fn();
    await render(<Chat sendFile={jest.fn()} onError={onError} />);
    const big = { ...photo('enorme.pdf'), mediaType: 'application/pdf', data: { size: 26 * 1024 * 1024 } as Blob };
    await act(async () => {
      ma.offer([big], '');
    });
    expect(onError).toHaveBeenCalledWith('«enorme.pdf» pasa de 25 MB.');
    expect(ma.attached).toBeNull();
  });
});
