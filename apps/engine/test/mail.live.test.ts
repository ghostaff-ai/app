// Against a real IMAP server, skipped unless one is given; CI's unit lane runs GreenMail (ci.yml). Locally:
//
//   docker run -d --name greenmail-mail -p 3993:3993 -e GREENMAIL_OPTS='-Dgreenmail.setup.test.all \
//     -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.users=ana:secreto@example.test,bea:clave@example.test -Dgreenmail.users.login=email' \
//     greenmail/standalone:2.1.3
//   MAIL_TEST_HOST=localhost pnpm --filter @ghostaff/engine exec vitest run test/mail.live.test.ts
//
// GreenMail has no Gmail extensions: `X-GM-RAW` was checked against Jaime's Gmail on beta.

import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { attachmentOf, checkMailbox, MailboxRefused, type MailboxAccess, type MailNet, openMailbox, PUBLIC_ONLY, readMail, saveDraft, searchMail, subjectsFrom, withMailbox } from '../src/mail';

const host = process.env.MAIL_TEST_HOST;
const local: MailNet = { allowPrivate: true, trustAnyCert: true };
const ana: MailboxAccess = { address: 'ana@example.test', host: host ?? 'localhost', port: 3993, user: 'ana@example.test', password: 'secreto', provider: 'other' };

const raw = (m: ConstructorParameters<typeof MailComposer>[0]) => new MailComposer(m).compile().build();

describe.skipIf(!host)('a mailbox over IMAP, live', () => {
  it('lets in the right password only, and only to a public server unless the engine is local', async () => {
    await expect(checkMailbox(ana, local)).resolves.toBeUndefined();
    const wrong = await checkMailbox({ ...ana, password: 'otra' }, local).catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(MailboxRefused);
    expect((wrong as MailboxRefused).reason).toBe('auth');
    const hidden = await openMailbox(ana, PUBLIC_ONLY).catch((e: unknown) => e);
    expect((hidden as MailboxRefused).reason).toBe('not_public');
    const nowhere = await checkMailbox({ ...ana, port: 3994 }, local).catch((e: unknown) => e);
    expect((nowhere as MailboxRefused).reason).toBe('unreachable');
  });

  it('searches on the server, reads and fetches a file without marking anything read, and leaves a reply in drafts', async () => {
    const tag = randomUUID().slice(0, 8);
    const pdf = Buffer.from(`%PDF-1.4\n${tag}\n%%EOF\n`);
    await withMailbox(ana, local, async (c) => {
      await c.append('INBOX', await raw({ from: 'Luis <luis@example.test>', to: ana.address, subject: `Factura ${tag}`, text: `Hola, te adjunto la factura ${tag}.`, messageId: `<factura-${tag}@example.test>`, attachments: [{ filename: 'factura.pdf', content: pdf, contentType: 'application/pdf' }] }), []);
      await c.append('INBOX', await raw({ from: 'Marta <marta@example.test>', to: ana.address, subject: `Reunión ${tag}`, html: `<p>Nos vemos el <b>martes</b> ${tag}</p>` }), []);
      await c.append('INBOX', await raw({ from: 'viejo@example.test', to: ana.address, subject: `Antiguo ${tag}`, text: 'de hace tiempo' }), ['\\Seen'], new Date('2020-01-02T10:00:00Z'));
      const drafts = (await c.list()).find((m) => /drafts/i.test(m.path));
      if (!drafts) await c.mailboxCreate('Drafts');
    });

    await withMailbox(ana, local, async (c) => {
      const bySubject = await searchMail(c, { subject: tag });
      expect(bySubject.messages.map((m) => m.envelope?.subject)).toEqual(expect.arrayContaining([`Factura ${tag}`, `Reunión ${tag}`, `Antiguo ${tag}`]));
      const recent = await searchMail(c, { subject: tag, since: '2025-01-01' });
      expect(recent.messages.map((m) => m.envelope?.subject).sort()).toEqual([`Factura ${tag}`, `Reunión ${tag}`]);
      const fromLuis = await searchMail(c, { from: 'luis@example.test', subject: tag });
      expect(fromLuis.messages).toHaveLength(1);
      const unread = await searchMail(c, { subject: tag, unread: true });
      expect(unread.messages).toHaveLength(2);
      const one = await searchMail(c, { subject: tag, max: 1 });
      expect(one.total).toBe(3);
      expect(one.messages).toHaveLength(1);

      const factura = fromLuis.messages[0]!;
      const read = await readMail(c, 'INBOX', factura.uid);
      expect(read?.text).toContain(`te adjunto la factura ${tag}`);
      expect(read?.files).toEqual([expect.objectContaining({ name: 'factura.pdf', mediaType: 'application/pdf' })]);
      const html = await readMail(c, 'INBOX', bySubject.messages.find((m) => m.envelope?.subject === `Reunión ${tag}`)!.uid);
      expect(html?.text).toMatch(/Nos vemos el martes/i);
      expect(await readMail(c, 'INBOX', 999_999)).toBeNull();

      const file = await attachmentOf(c, 'INBOX', factura.uid, read!.files[0]!.part, 1024 * 1024);
      expect(file).not.toBe('too_large');
      expect(file && file !== 'too_large' ? file.bytes.equals(pdf) : false).toBe(true);
      expect(await attachmentOf(c, 'INBOX', factura.uid, read!.files[0]!.part, 4)).toBe('too_large');

      const still = await searchMail(c, { subject: tag, unread: true });
      expect(still.messages).toHaveLength(2);

      const { folder } = await saveDraft(c, ana.address, { to: ['luis@example.test'], cc: [], subject: `Re: Factura ${tag}`, text: 'Recibida, gracias.', replyTo: { folder: 'INBOX', uid: factura.uid } });
      const drafted = await searchMail(c, { folder, subject: `Re: Factura ${tag}` });
      expect(drafted.messages).toHaveLength(1);
      const d = drafted.messages[0]!;
      expect(d.flags?.has('\\Draft')).toBe(true);
      expect(d.envelope?.from?.[0]?.address).toBe(ana.address);
      // GreenMail's ENVELOPE leaves In-Reply-To out: read the draft's own headers.
      const lock = await c.getMailboxLock(folder, { readOnly: true });
      try {
        const headers = (await c.fetchOne(String(d.uid), { uid: true, headers: ['in-reply-to', 'references'] }, { uid: true })) || null;
        expect(headers?.headers?.toString()).toContain(`In-Reply-To: <factura-${tag}@example.test>`);
      } finally {
        lock.release();
      }
    });
  });

  it('reads every subject from a sender since a day, oldest first, past the fifty a search shows', async () => {
    const tag = randomUUID().slice(0, 8);
    const sender = `avisos-${tag}@example.test`;
    await withMailbox(ana, local, async (c) => {
      for (let i = 0; i < 55; i++) {
        await c.append('INBOX', await raw({ from: sender, to: ana.address, subject: `Operación ${i}`, text: '.' }), [], new Date(Date.UTC(2025, 0, 1 + i)));
      }
      await c.append('INBOX', await raw({ from: sender, to: ana.address, subject: 'De antes', text: '.' }), [], new Date('2014-06-01T10:00:00Z'));
      await c.append('INBOX', await raw({ from: `otro-${tag}@example.test`, to: ana.address, subject: 'De otro', text: '.' }), [], new Date('2025-03-01T10:00:00Z'));
    });
    const subjects = await withMailbox(ana, local, (c) => subjectsFrom(c, { from: sender, since: '2015-01-01' }));
    expect(subjects).toEqual(Array.from({ length: 55 }, (_, i) => `Operación ${i}`));
  });
});
