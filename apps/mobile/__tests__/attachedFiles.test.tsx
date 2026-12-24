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
jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/hooks/useDecisions', () => ({ onInboxChange: () => () => {}, openDecisionsOf: async () => [], answerInWords: async () => {} }));
jest.mock('@/lib/attach', () => ({ ...jest.requireActual('@/lib/attach'), pickToAttach: jest.fn() }));

const none = async () => {};
const actions = { edit: none, remove: none, react: none, pin: none, forward: async () => 'x', report: async () => {} };
const photo = (name: string): ReadyFile => ({ data: new Blob(['x']), mediaType: 'image/jpeg', name, uri: `file:///${name}`, width: 4, height: 3 });
const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

let ma: ReturnType<typeof useMessageActions>;
function Chat({ sendFiles, send = none, onError = () => {}, chat = 'a' }: { sendFiles?: jest.Mock; send?: () => Promise<void>; onError?: (e: string) => void; chat?: string }) {
  ma = useMessageActions({ messages: [], reactions: [], actions, me: 'ana', canWrite: true, pinned: null, agents: [], send, sendFiles, chat, jumpTo: () => {}, onError });
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <Composer placeholder="Mensaje" names={[]} onSend={ma.send} onVoiceNote={ma.sendVoice ?? none} prefill={ma.prefill} onAttach={ma.attach} attached={ma.attached} />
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
  const sendFiles = jest.fn(async (_f: ReadyFile[], _caption: string, _quoted?: string | null) => {});
  const send = jest.fn(none);
  await render(<Chat sendFiles={sendFiles} send={send} />);
  await pick('a.jpg', 'b.jpg');
  expect(shown()).toEqual(['file:///a.jpg', 'file:///b.jpg']);
  expect(sendFiles).not.toHaveBeenCalled();
  await fireEvent.changeText(box(), '  la factura de diciembre ');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  // Together, so the agent answers them once.
  expect(sendFiles.mock.calls).toEqual([[[expect.objectContaining({ name: 'a.jpg', uri: 'file:///a.jpg' }), expect.objectContaining({ name: 'b.jpg' })], 'la factura de diciembre', null]]);
  expect(send).not.toHaveBeenCalled();
  expect(shown()).toEqual([]);
  expect(box().props.value).toBe('');
});

it('sends a photo with no words: the mic gives way to «Enviar»', async () => {
  const sendFiles = jest.fn(async (_f: ReadyFile[], _caption: string, _quoted?: string | null) => {});
  await render(<Chat sendFiles={sendFiles} />);
  expect(screen.queryByLabelText('Enviar')).toBeNull();
  await pick('a.jpg');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(sendFiles).toHaveBeenCalledTimes(1);
});

it('takes one out with its ×, keeping the rest and the words, and adds what is picked next', async () => {
  const sendFiles = jest.fn(async (_f: ReadyFile[], _caption: string, _quoted?: string | null) => {});
  await render(<Chat sendFiles={sendFiles} />);
  await pick('a.jpg', 'b.jpg');
  await fireEvent.changeText(box(), 'mira');
  await fireEvent.press(screen.getByLabelText('Quitar a.jpg'));
  await pick('c.jpg');
  expect(shown()).toEqual(['file:///b.jpg', 'file:///c.jpg']);
  expect(box().props.value).toBe('mira');
  expect(sendFiles).not.toHaveBeenCalled();
});

it('gives back the photo and the words when they could not even be put in the chat', async () => {
  const sendFiles = jest.fn(async (_f: ReadyFile[], _caption: string) => {
    throw new Error('offline');
  });
  await render(<Chat sendFiles={sendFiles} />);
  await pick('a.jpg');
  await fireEvent.changeText(box(), 'la factura');
  await fireEvent.press(screen.getByLabelText('Enviar'));
  expect(sendFiles).toHaveBeenCalledTimes(1);
  expect(shown()).toEqual(['file:///a.jpg']);
  expect(box().props.value).toBe('la factura');
  expect(screen.getByText(/No se ha enviado/)).toBeTruthy();
});

it('never carries a photo picked for one chat into another', async () => {
  const view = await render(<Chat sendFiles={jest.fn()} chat="a" />);
  await pick('a.jpg');
  await view.rerender(<Chat sendFiles={jest.fn()} chat="b" />);
  expect(shown()).toEqual([]);
});

describe('what another app shared (share-sheet.md, Android)', () => {
  it('puts the files and the words that came with them in the box', async () => {
    const sendFiles = jest.fn(async (_f: ReadyFile[], _caption: string, _quoted?: string | null) => {});
    await render(<Chat sendFiles={sendFiles} />);
    await act(async () => {
      expect(ma.offer([photo('captura.jpg')], 'mira esto')).toBe(true);
    });
    expect(shown()).toEqual(['file:///captura.jpg']);
    expect(box().props.value).toBe('mira esto');
    expect(sendFiles).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Enviar'));
    expect(sendFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'captura.jpg' })], 'mira esto', null);
    expect(box().props.value).toBe('');
  });

  it('puts a link or a text alone in the box, to send or change', async () => {
    await render(<Chat sendFiles={jest.fn()} />);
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
    await render(<Chat sendFiles={jest.fn()} onError={onError} />);
    const big = { ...photo('enorme.pdf'), mediaType: 'application/pdf', data: { size: 26 * 1024 * 1024 } as Blob };
    await act(async () => {
      ma.offer([big], '');
    });
    expect(onError).toHaveBeenCalledWith('«enorme.pdf» pasa de 25 MB.');
    expect(ma.attached).toBeNull();
  });
});
