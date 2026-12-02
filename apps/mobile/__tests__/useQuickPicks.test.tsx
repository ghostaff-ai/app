import type { ChatMessage } from '@ghostaff/shared';
import { act, renderHook } from '@testing-library/react-native';
import { useQuickPicks } from '@/lib/hooks/useQuickPicks';
import type { RecordedNote } from '@/lib/hooks/useVoiceNote';

// What is marked under Dirección's question goes with what the person writes or records.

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
  const sent: string[] = [];
  const order: string[] = [];
  const send = jest.fn(async (t: string) => {
    sent.push(t);
    order.push(`text:${t}`);
  });
  const sendVoice = jest.fn(async () => {
    order.push('voice');
  });
  const onError = jest.fn();
  const hook = await renderHook(({ last: l, editing: e }: { last: ChatMessage | null; editing: boolean }) => useQuickPicks({ last: l, send, sendVoice, editing: e, onError }), {
    initialProps: { last, editing },
  });
  return { hook, sent, order, send, sendVoice, onError };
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

  it('«Enviar» sends what is marked as one message and clears it', async () => {
    const { hook, sent } = await setup();
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.result.current.controls.toggle('Outlook'));
    await act(async () => hook.result.current.controls.sendPicked());
    expect(sent).toEqual(['Gmail y Outlook']);
    expect(hook.result.current.controls.picked).toEqual([]);
    expect(hook.result.current.pending).toBe(false);
  });

  it('what is written in the box goes in the same message as what is marked', async () => {
    const { hook, sent } = await setup();
    await act(async () => hook.result.current.controls.toggle('Outlook'));
    expect(hook.result.current.pending).toBe(true);
    await act(async () => hook.result.current.send('Y el del trabajo'));
    expect(sent).toEqual(['Outlook\nY el del trabajo']);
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
    const { hook, sent, order } = await setup();
    await act(async () => hook.result.current.send('Uso el correo del ayuntamiento'));
    await act(async () => hook.result.current.sendVoice!(note, []));
    expect(sent).toEqual(['Uso el correo del ayuntamiento']);
    expect(order).toEqual(['text:Uso el correo del ayuntamiento', 'voice']);
  });

  it('editing an old message never carries the marks', async () => {
    const { hook, sent } = await setup();
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.rerender({ last: question('m1'), editing: true }));
    expect(hook.result.current.pending).toBe(false);
    await act(async () => hook.result.current.send('texto corregido'));
    expect(sent).toEqual(['texto corregido']);
  });

  it('a newer message drops the marks of the one before', async () => {
    const { hook } = await setup();
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.rerender({ last: question('m2'), editing: false }));
    expect(hook.result.current.controls.picked).toEqual([]);
    expect(hook.result.current.pending).toBe(false);
  });

  it('a question of one sends the tapped answer at once', async () => {
    const { hook, sent } = await setup(question('m1', false));
    await act(async () => hook.result.current.controls.pick('Outlook'));
    expect(sent).toEqual(['Outlook']);
  });

  it('says when sending failed, and keeps the marks to try again', async () => {
    const { hook, send, onError } = await setup();
    send.mockRejectedValueOnce(new Error('offline'));
    await act(async () => hook.result.current.controls.toggle('Gmail'));
    await act(async () => hook.result.current.controls.sendPicked());
    expect(onError).toHaveBeenCalledWith('No se ha enviado. Prueba de nuevo.');
    expect(hook.result.current.controls.picked).toEqual(['Gmail']);
  });
});
