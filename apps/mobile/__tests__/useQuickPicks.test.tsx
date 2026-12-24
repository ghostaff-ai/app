import type { ChatMessage } from '@ghostaff/shared';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { useMessageActions } from '@/lib/hooks/useMessageActions';
import { useQuickPicks } from '@/lib/hooks/useQuickPicks';
import type { RecordedNote } from '@/lib/hooks/useVoiceNote';

// What is marked under Dirección's question goes with what the person writes or records.

jest.mock('@/lib/hooks/useConnections', () => ({ useEngine: () => null }));
jest.mock('@/lib/hooks/useChat', () => ({ voiceNoteLink: async () => 'x' }));

const question = (id: string, multiple = true): ChatMessage => ({
  id,
  threadId: 't1',
  authorKind: 'agent',
  authorUserId: null,
  authorAgentId: 'a1',
  authorName: 'Dirección',
  parts: [
    { type: 'text', text: '¿Qué usas para el correo?' },
    { type: 'quick_replies', options: ['Gmail', 'Outlook', 'WhatsApp'], multiple },
  ],
  state: 'done',
  steps: [],
  createdAt: new Date().toISOString(),
});
const note = { uri: 'file://n.m4a' } as unknown as RecordedNote;

async function setup(last: ChatMessage | null = question('m1'), editing = false) {
  const answered: string[] = [];
  const boxed: string[] = [];
  const order: string[] = [];
  const answer = jest.fn(async (t: string) => {
    answered.push(t);
    order.push(`text:${t}`);
  });
  const send = jest.fn(async (t: string) => {
    boxed.push(t);
  });
  const sendVoice = jest.fn(async () => {
    order.push('voice');
  });
  const onError = jest.fn();
  const hook = await renderHook(
    ({ last: l, editing: e }: { last: ChatMessage | null; editing: boolean }) => useQuickPicks({ last: l, answer, send, sendVoice, editing: e, onError }),
    { initialProps: { last, editing } },
  );
  return { hook, answered, boxed, order, answer, send, sendVoice, onError };
}

describe('useQuickPicks', () => {
  it('keeps marks in the order the answers are shown, and a second tap unmarks', async () => {
    const { hook } = await setup();
    await act(async () => hook.result.current.controls.toggle('WhatsApp'));
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    expect(hook.result.current.controls.picked).toEqual(['Gmail', 'WhatsApp']);
    await act(async () => hook.result.current.controls.toggle('WhatsApp'));
    expect(hook.result.current.controls.picked).toEqual(['Gmail']);
  });

  it('two taps before the screen draws again both count', async () => {
    const { hook } = await setup();
    await act(async () => {
      hook.result.current.controls.toggle('Gmail');
      hook.result.current.controls.toggle('Outlook');
    });
    expect(hook.result.current.controls.picked).toEqual(['Gmail', 'Outlook']);
  });

  it('«Enviar» sends what is marked as one new message and clears it', async () => {
    const { hook, answered, boxed } = await setup();
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.result.current.controls.toggle('Outlook'));
    await act(async () => hook.result.current.controls.sendPicked());
    expect(answered).toEqual(['Gmail y Outlook']);
    expect(boxed).toEqual([]);
    expect(hook.result.current.controls.picked).toEqual([]);
    expect(hook.result.current.pending).toBe(false);
  });

  it('a second tap on «Enviar» while the first goes sends nothing more', async () => {
    const { hook, answer, answered } = await setup();
    let release: () => void = () => {};
    answer.mockImplementationOnce((t: string) => new Promise<void>((r) => (release = () => { answered.push(t); r(); })));
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => {
      hook.result.current.controls.sendPicked();
      hook.result.current.controls.sendPicked();
    });
    expect(hook.result.current.controls.busy).toBe(true);
    await act(async () => release());
    expect(answer).toHaveBeenCalledTimes(1);
    expect(answered).toEqual(['Gmail']);
    expect(hook.result.current.controls.busy).toBe(false);
  });

  it('what is written in the box goes in the same message as what is marked', async () => {
    const { hook, answered, boxed } = await setup();
    await act(async () => hook.result.current.controls.toggle('Outlook'));
    expect(hook.result.current.pending).toBe(true);
    await act(async () => hook.result.current.send('Y el del trabajo'));
    expect(answered).toEqual(['Outlook\nY el del trabajo']);
    expect(boxed).toEqual([]);
    expect(hook.result.current.pending).toBe(false);
  });

  it('a voice note goes right after what is marked', async () => {
    const { hook, order, sendVoice } = await setup();
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.result.current.sendVoice!(note, []));
    expect(order).toEqual(['text:Gmail', 'voice']);
    expect(sendVoice).toHaveBeenCalledWith(note, []);
    expect(hook.result.current.controls.picked).toEqual([]);
  });

  it('with nothing marked, the box sends as it always did', async () => {
    const { hook, boxed, order } = await setup();
    await act(async () => hook.result.current.send('Uso el correo del ayuntamiento'));
    await act(async () => hook.result.current.sendVoice!(note, []));
    expect(boxed).toEqual(['Uso el correo del ayuntamiento']);
    expect(order).toEqual(['voice']);
  });

  it('while editing an old message, the box sends that edit without the marks', async () => {
    const { hook, boxed, answered } = await setup();
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.rerender({ last: question('m1'), editing: true }));
    expect(hook.result.current.pending).toBe(false);
    await act(async () => hook.result.current.send('texto corregido'));
    expect(boxed).toEqual(['texto corregido']);
    expect(answered).toEqual([]);
  });

  it('a newer message drops the marks of the one before', async () => {
    const { hook } = await setup();
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.rerender({ last: question('m2'), editing: false }));
    expect(hook.result.current.controls.picked).toEqual([]);
    expect(hook.result.current.pending).toBe(false);
  });

  it('a question of one sends the tapped answer at once', async () => {
    const { hook, answered } = await setup(question('m1', false));
    await act(async () => hook.result.current.controls.pick('Outlook'));
    expect(answered).toEqual(['Outlook']);
  });

  it('says when sending failed, and keeps the marks to try again', async () => {
    const { hook, answer, onError } = await setup();
    answer.mockRejectedValueOnce(new Error('offline'));
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.result.current.controls.sendPicked());
    expect(onError).toHaveBeenCalledWith('No se ha enviado. Prueba de nuevo.');
    expect(hook.result.current.controls.picked).toEqual(['Gmail']);
    expect(hook.result.current.controls.busy).toBe(false);
  });
});

// The two hooks as the chat screen joins them: an answer is a new message even while an old one is being edited.
describe('quick answers with the message actions', () => {
  const mine: ChatMessage = { ...question('m0'), authorKind: 'person', authorUserId: 'ana', authorAgentId: null, authorName: 'Ana', parts: [{ type: 'text', text: 'Hola' }] };

  function Chat({ last, send, edit }: { last: ChatMessage; send: jest.Mock; edit: jest.Mock }) {
    const ma = useMessageActions({
      messages: [mine, last],
      reactions: [],
      actions: { edit, remove: jest.fn(), react: jest.fn(), pin: jest.fn(), forward: jest.fn(), report: jest.fn() },
      me: 'ana',
      canWrite: true,
      pinned: null,
      agents: [],
      send,
      jumpTo: jest.fn(),
      onError: jest.fn(),
    });
    const quick = useQuickPicks({ last, answer: ma.answer, send: ma.send, sendVoice: ma.sendVoice, editing: !!ma.prefill, onError: jest.fn() });
    return (
      <>
        <Pressable accessibilityLabel="menu" onPress={ma.itemProps(mine).onMenu} />
        <Pressable accessibilityLabel="marcar" onPress={() => quick.controls.toggle('Gmail')} />
        <Pressable accessibilityLabel="enviar" onPress={() => quick.controls.sendPicked()} />
        <Pressable accessibilityLabel="caja" onPress={() => void quick.send('corregido')} />
        <Text>{ma.prefill ? 'editando' : 'nuevo'}</Text>
        {ma.overlays}
      </>
    );
  }

  it('«Enviar» answers with a new message, and the box still edits', async () => {
    const send = jest.fn(async () => {});
    const edit = jest.fn(async () => {});
    await render(<Chat last={question('m1')} send={send} edit={edit} />);
    await act(async () => fireEvent.press(screen.getByLabelText('menu')));
    await act(async () => fireEvent.press(await screen.findByLabelText('Editar')));
    expect(screen.getByText('editando')).toBeTruthy();

    await act(async () => fireEvent.press(screen.getByLabelText('marcar')));
    await act(async () => fireEvent.press(screen.getByLabelText('enviar')));
    expect(send).toHaveBeenCalledWith('Gmail', null);
    expect(edit).not.toHaveBeenCalled();

    await act(async () => fireEvent.press(screen.getByLabelText('caja')));
    expect(edit).toHaveBeenCalledWith('m0', 'corregido');
  });
});
