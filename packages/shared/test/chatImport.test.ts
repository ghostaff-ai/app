import { describe, expect, it } from 'vitest';
import {
  type ChatExport,
  ChatImportError,
  folderFiles,
  type ImportedMessage,
  importPlan,
  nameLikeness,
  openChatExport,
  readTelegramExport,
  spokenLength,
  startingChoices,
  transcriptionCost,
  zipFiles,
} from '../src';

// A made-up chat in the shape of Telegram Desktop's «Machine-readable JSON».
const t = (id: number, over: Record<string, unknown>) => ({ id, type: 'message', date: '2026-03-01T11:00:00', date_unixtime: '1772359200', from: 'Ana Pérez', from_id: 'user1', text: '', ...over });
const EXPORT = {
  name: 'Panadería',
  type: 'private_supergroup',
  id: 77,
  messages: [
    { id: 1, type: 'service', date: '2026-03-01T10:00:00', date_unixtime: '1772355600', actor: 'Ana Pérez', action: 'create_group', text: '' },
    t(2, { text: 'Hola' }),
    t(3, { from: 'Bea', from_id: 'user2', text: ['Mira ', { type: 'text_link', text: 'la oferta', href: 'https://example.com/o' }, ' y ', { type: 'bold', text: 'dime' }] }),
    t(4, { media_type: 'voice_message', file: 'voice_messages/audio_1.ogg', mime_type: 'audio/ogg', duration_seconds: 90 }),
    t(5, { media_type: 'voice_message', file: '(File not included. Change data exporting settings to download.)', duration_seconds: 5 }),
    t(6, { photo: 'photos/photo_1.jpg', text: 'El horno nuevo' }),
    t(7, { file: 'files/factura.pdf', mime_type: 'application/pdf' }),
    t(8, { file: '(File not included. Change data exporting settings to download.)', file_name: 'precios.xlsx' }),
    t(9, { media_type: 'sticker', file: 'stickers/s.webp', sticker_emoji: '👍' }),
    t(10, { media_type: 'video_file', file: 'video_files/v.mp4' }),
    t(11, { text: 'Harina a 0,52', forwarded_from: 'Molinos' }),
    t(12, { from: 'Avisos', from_id: 'user3', text: 'Pedido listo', inline_bot_buttons: [[{ type: 'callback', text: 'Ver' }]] }),
    t(13, { from: 'RecordatorioBot', from_id: 'user4', text: 'Recuerda' }),
    t(14, { from: 'Panadería', from_id: 'channel77', text: 'Anuncio' }),
    t(15, { from: null, from_id: 'user5', text: 'Adiós' }),
    t(16, { text: '' }),
  ],
};
const has = (p: string) => p === 'voice_messages/audio_1.ogg';
const read = () => readTelegramExport(structuredClone(EXPORT), has);
const textOf = (chat: ChatExport, id: number) => {
  const i = chat.items.find((x) => x.key === `telegram:channel77:${id}`);
  return i?.kind === 'text' ? i.text : undefined;
};
const problemOf = async (work: () => unknown) => {
  try {
    await work();
  } catch (e) {
    return e instanceof ChatImportError ? e.problem : e;
  }
};

describe('Telegram’s export', () => {
  it('keeps what was said, and one line for what isn’t text', () => {
    const chat = read();
    expect(chat.name).toBe('Panadería');
    expect(textOf(chat, 1)).toBeUndefined();
    expect(textOf(chat, 2)).toBe('Hola');
    expect(textOf(chat, 3)).toBe('Mira la oferta (https://example.com/o) y dime');
    expect(textOf(chat, 6)).toBe('Foto\nEl horno nuevo');
    expect(textOf(chat, 7)).toBe('factura.pdf');
    expect(textOf(chat, 8)).toBe('precios.xlsx');
    expect(textOf(chat, 9)).toBe('Sticker 👍');
    expect(textOf(chat, 10)).toBe('Vídeo');
    expect(textOf(chat, 11)).toBe('Reenviado de Molinos:\nHarina a 0,52');
    expect(textOf(chat, 16)).toBeUndefined();
  });

  it('has the voice notes whose audio is there, and counts the rest', () => {
    const chat = read();
    expect(chat.items.filter((i) => i.kind === 'voice')).toEqual([
      { key: 'telegram:channel77:4', at: '2026-03-01T10:00:00.002Z', senderId: 'user1', kind: 'voice', file: 'voice_messages/audio_1.ogg', durationMs: 90_000 },
    ]);
    expect(chat.voiceLeftOut).toBe(1);
    // Named in the export, missing from the folder.
    expect(readTelegramExport(structuredClone(EXPORT), () => false).voiceLeftOut).toBe(2);
  });

  it('keeps the words written under a voice note, as a message of their own', () => {
    const chat = readTelegramExport({ ...EXPORT, messages: [t(4, { media_type: 'voice_message', file: 'voice_messages/audio_1.ogg', duration_seconds: 2, text: 'lo del horno' })] }, has);
    expect(chat.items.map((i) => [i.key, i.kind])).toEqual([
      ['telegram:channel77:4', 'voice'],
      ['telegram:channel77:4_text', 'text'],
    ]);
    // Its own instant: a page of the chat can end between the two.
    expect(new Set(chat.items.map((i) => i.at)).size).toBe(2);
  });

  it('says whose words were forwarded, in a voice note too, or that the account is gone', () => {
    const voice = { media_type: 'voice_message', file: 'voice_messages/audio_1.ogg', duration_seconds: 2 };
    const chat = readTelegramExport({ ...EXPORT, messages: [t(1, { ...voice, forwarded_from: 'Molinos' }), t(2, { ...voice, forwarded_from: null }), t(3, { text: 'x', forwarded_from: null })] }, has);
    expect(chat.items.map((i) => (i.kind === 'voice' ? i.forwarded : i.text))).toEqual(['Reenviado de Molinos:', 'Reenviado de una cuenta eliminada:', 'Reenviado de una cuenta eliminada:\nx']);
    const plan = importPlan(chat, { user1: { as: 'name' } }, []);
    expect(plan.voices.map((v) => v.forwarded)).toEqual(['Reenviado de Molinos:', 'Reenviado de una cuenta eliminada:']);
  });

  it('writes nothing the database refuses: half an emoji, a NUL, a blank name, a sender given as a number', () => {
    const chat = readTelegramExport({ ...EXPORT, messages: [t(1, { text: `${'a'.repeat(7999)}😀` }), t(2, { text: 'h\u0000ola' }), t(3, { text: ' \u0000 ' }), t(4, { from: '   ', from_id: 99, text: 'x' })] }, has);
    expect(chat.items.map((i) => (i.kind === 'text' ? i.text : ''))).toEqual(['a'.repeat(7999), 'hola', 'x']);
    expect(chat.senders.find((s) => s.id === '99')?.name).toBe('Cuenta eliminada');
  });

  it('keeps the order of messages of the same second, and never two at the same instant', () => {
    const ats = read().items.map((i) => i.at);
    expect([...ats].sort()).toEqual(ats);
    expect(new Set(ats).size).toBe(ats.length);
  });

  it('counts each sender, and marks bots and channels', () => {
    const senders = Object.fromEntries(read().senders.map((s) => [s.id, s]));
    expect(senders.user1).toEqual({ id: 'user1', name: 'Ana Pérez', messages: 8, notAPerson: false });
    expect(senders.user2!.notAPerson).toBe(false);
    expect([senders.user3, senders.user4, senders.channel77].map((s) => s!.notAPerson)).toEqual([true, true, true]);
    expect(senders.user5).toMatchObject({ name: 'Cuenta eliminada', notAPerson: false });
  });

  it('takes nobody called Abbot for a bot, nor a person who wrote through one', () => {
    const chat = readTelegramExport({ ...EXPORT, messages: [t(1, { from: 'Sam Abbot', text: 'x' }), t(2, { from: 'Bea', from_id: 'user2', text: 'x', via_bot: '@gif', inline_bot_buttons: [[]] })] }, has);
    expect(chat.senders.map((s) => s.notAPerson)).toEqual([false, false]);
  });

  it('gives a chat the same keys whether its group is public or private, and others to another kind with its number', () => {
    const prefix = (type: string) => readTelegramExport({ ...EXPORT, type }, has).keyPrefix;
    expect(prefix('public_supergroup')).toBe(prefix('private_supergroup'));
    expect(new Set([prefix('private_supergroup'), prefix('private_group'), prefix('personal_chat')]).size).toBe(3);
  });

  it('says what is wrong with a file that is no chat’s export', async () => {
    expect(await problemOf(() => readTelegramExport({ chats: { list: [EXPORT] } }, has))).toBe('several_chats');
    expect(await problemOf(() => readTelegramExport({ ok: true }, has))).toBe('no_export');
    expect(await problemOf(() => readTelegramExport(null, has))).toBe('no_export');
    expect(await problemOf(() => readTelegramExport({ ...EXPORT, messages: [EXPORT.messages[0]] }, has))).toBe('empty');
  });
});

/** A .zip as any tool writes it: each entry stored or deflated, then the index, then a comment. */
async function zip(entries: Array<[string, string, 0 | 8]>): Promise<Blob> {
  const record = (size: number, fields: Array<[offset: number, value: number, bytes: 2 | 4]>) => {
    const v = new DataView(new ArrayBuffer(size));
    for (const [offset, value, bytes] of fields) if (bytes === 4) v.setUint32(offset, value, true); else v.setUint16(offset, value, true);
    return v;
  };
  const parts: BlobPart[] = [];
  const index: BlobPart[] = [];
  let at = 0;
  for (const [path, body, method] of entries) {
    const name = new TextEncoder().encode(path);
    const raw = new Blob([body]);
    const data = method ? await new Response(raw.stream().pipeThrough(new CompressionStream('deflate-raw'))).blob() : raw;
    const extra = new Uint8Array(4); // a field the index doesn't have
    parts.push(record(30, [[0, 0x04034b50, 4], [8, method, 2], [26, name.length, 2], [28, extra.length, 2]]), name, extra, data);
    index.push(record(46, [[0, 0x02014b50, 4], [10, method, 2], [20, data.size, 4], [24, raw.size, 4], [28, name.length, 2], [42, at, 4]]), name);
    at += 30 + name.length + extra.length + data.size;
  }
  const end = record(22, [[0, 0x06054b50, 4], [12, new Blob(index).size, 4], [16, at, 4], [20, 5, 2]]);
  return new Blob([...parts, ...index, end, 'notas']);
}

describe('the files chosen', () => {
  const json = JSON.stringify(EXPORT);

  it('opens a folder, with the export inside another', async () => {
    const file = (path: string, body: string) => Object.assign(new File([body], path.split('/').pop()!), { webkitRelativePath: path });
    const opened = await openChatExport(folderFiles([file('Descargas/ChatExport/result.json', json), file('Descargas/ChatExport/voice_messages/audio_1.ogg', 'OggS')]));
    expect(opened.chat.voiceLeftOut).toBe(1);
    expect(await (await opened.file('voice_messages/audio_1.ogg')).text()).toBe('OggS');
  });

  it('opens a .zip of it, stored or deflated', async () => {
    const opened = await openChatExport(await zipFiles(await zip([['ChatExport_ñ/result.json', json, 8], ['ChatExport_ñ/voice_messages/audio_1.ogg', 'OggS', 0], ['__MACOSX/result.json', 'x', 0]])));
    expect(opened.chat.items.some((i) => i.kind === 'voice')).toBe(true);
    expect(await (await opened.file('voice_messages/audio_1.ogg')).text()).toBe('OggS');
  });

  it('says what is wrong with them', async () => {
    const open = (entries: Array<[string, string, 0 | 8]>) => problemOf(async () => openChatExport(await zipFiles(await zip(entries))));
    expect(await open([['ChatExport/messages.html', '<html>', 8]])).toBe('html_export');
    expect(await open([['fotos/a.jpg', 'x', 0]])).toBe('no_export');
    expect(await open([['result.json', '{', 0]])).toBe('no_export');
    expect(await problemOf(() => zipFiles(new Blob(['no soy un zip, aunque sea largo'])))).toBe('bad_zip');
    expect(await problemOf(() => zipFiles(new Blob([])))).toBe('bad_zip');
  });
});

describe('who is who', () => {
  const members = [
    { userId: 'ana', displayName: 'Ana' },
    { userId: 'bea', displayName: 'Beatriz López' },
  ];

  it('tells names alike', () => {
    expect(nameLikeness('Álvaro Gil', 'alvaro gil')).toBe(1);
    expect(nameLikeness('Álvaro', 'Álvaro Francisco Gil')).toBeGreaterThanOrEqual(0.8);
    expect(nameLikeness('Ana Pérez', 'Ana Ruiz')).toBeLessThan(0.8);
    expect(nameLikeness('Ana', 'Anabel')).toBe(0);
    expect(nameLikeness('👻', '👻')).toBe(0);
  });

  it('starts each sender as the member named like them, their own name, or nobody', () => {
    expect(startingChoices(read(), members)).toMatchObject({
      user1: { as: 'member', userId: 'ana' },
      user2: { as: 'name' },
      user3: { as: 'nobody' },
      channel77: { as: 'nobody' },
    });
  });

  it('chooses no one between two members as alike', () => {
    expect(startingChoices(read(), [...members, { userId: 'ana2', displayName: 'Ana' }]).user1).toEqual({ as: 'name' });
  });

  it('goes by what an earlier import did before any name', () => {
    const before: ImportedMessage[] = [
      { key: 'telegram:channel77:2', authorUserId: null, transcription: null },
      { key: 'telegram:channel77:3', authorUserId: 'bea', transcription: null },
    ];
    expect(startingChoices(read(), members, before)).toMatchObject({ user1: { as: 'name' }, user2: { as: 'member', userId: 'bea' } });
  });
});

describe('what is left to bring', () => {
  const choices = { user1: { as: 'member', userId: 'ana' }, user2: { as: 'name' } } as const;

  it('brings whoever was matched, and nobody else', () => {
    const plan = importPlan(read(), choices, []);
    expect(new Set(plan.texts.map((x) => x.name))).toEqual(new Set(['Ana Pérez', 'Bea']));
    expect(plan.texts.find((x) => x.name === 'Bea')!.author).toBeNull();
    expect(plan.voices).toEqual([{ key: 'telegram:channel77:4', at: '2026-03-01T10:00:00.002Z', author: 'ana', name: 'Ana Pérez', file: 'voice_messages/audio_1.ogg', durationMs: 90_000 }]);
  });

  it('leaves out what is in, retries what wasn’t transcribed and signs again what changed hands', () => {
    const all = importPlan(read(), choices, []);
    const done: ImportedMessage[] = all.texts.map((x) => ({ key: x.key, authorUserId: x.author, transcription: null }));
    const voice = (transcription: ImportedMessage['transcription'], authorUserId = 'ana') => [...done, { key: 'telegram:channel77:4', authorUserId, transcription }];
    expect(importPlan(read(), choices, voice('done'))).toEqual({ texts: [], voices: [] });
    expect(importPlan(read(), choices, voice(null))).toEqual({ texts: [], voices: [] }); // deleted in General
    expect(importPlan(read(), choices, voice('failed')).voices).toHaveLength(1);
    expect(importPlan(read(), choices, voice('pending')).voices).toHaveLength(1);
    expect(importPlan(read(), choices, voice('done', 'bea')).texts.map((x) => [x.key, x.author])).toEqual([['telegram:channel77:4', 'ana']]);
  });

  it('says how long it lasts and what it costs', () => {
    expect(spokenLength(5 * 3_600_000 + 12 * 60_000)).toBe('5 h 12 min');
    expect(spokenLength(2 * 3_600_000)).toBe('2 h');
    expect(spokenLength(10_000)).toBe('menos de 1 min');
    expect(transcriptionCost(312 * 60_000)).toBe('unos 1,56 $');
    expect(transcriptionCost(30_000)).toBe('menos de 0,01 $');
  });
});
