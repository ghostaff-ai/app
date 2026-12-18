// Connecting a mailbox and its tools, against a real IMAP server; skipped unless one is given. CI's unit lane
// runs GreenMail (ci.yml); locally:
//
//   docker run -d --name greenmail-mail -p 3993:3993 -e GREENMAIL_OPTS='-Dgreenmail.setup.test.all \
//     -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.users=ana:secreto@example.test,bea:clave@example.test \
//     -Dgreenmail.users.login=email' greenmail/standalone:2.1.3
//   MAIL_TEST_HOST=localhost pnpm --filter @ghostaff/engine exec vitest run test/mailboxes.live.test.ts
//
// The database is an in-memory store here; mailboxes.db.test.ts holds the real one to the same behaviour.

import { randomUUID } from 'node:crypto';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ChatAgent } from '../src/chat';
import type { Membership } from '../src/connections';
import { type MailNet, withMailbox } from '../src/mail';
import { connectMailbox, disconnectMailbox, type Mailbox, type MailboxDeps, type MailboxRecord, type MailboxStore, mailboxTools } from '../src/mailboxes';
import type { OutboxFileItem as OutboxItem } from '../src/runOutbox';
import { restrictTo } from '../src/tools';
import { mailboxSecretName, MemoryVault } from '../src/vault';

const host = process.env.MAIL_TEST_HOST;
const local: MailNet = { allowPrivate: true, trustAnyCert: true };
const server = { host: host ?? 'localhost', port: 3993 };

/** The connections table as the store sees it: one row per organisation and address. */
function memoryStore(members: Record<string, Membership>): MailboxStore & { rows: (Omit<Mailbox, 'version'> & { orgId: string; record: MailboxRecord })[] } {
  const rows: (Omit<Mailbox, 'version'> & { orgId: string; record: MailboxRecord })[] = [];
  return {
    rows,
    membership: async (_orgId, userId) => members[userId] ?? null,
    mailboxes: async (orgId) => rows.filter((r) => r.orgId === orgId).map(({ id, address, settings, status, record }) => ({ id, address, settings, status, version: record.at })),
    async saveMailbox(m) {
      const same = rows.find((r) => r.orgId === m.orgId && r.address === m.address);
      if (same) {
        Object.assign(same, { settings: m.settings, status: 'ok', record: m });
        return same.id;
      }
      const id = randomUUID();
      rows.push({ id, orgId: m.orgId, address: m.address, settings: m.settings, status: 'ok', record: m });
      return id;
    },
    async setMailboxStatus(orgId, id, version, status) {
      const r = rows.find((x) => x.orgId === orgId && x.id === id && x.record.at === version);
      if (r) r.status = status;
    },
    async removeMailbox(orgId, id) {
      const i = rows.findIndex((x) => x.orgId === orgId && x.id === id);
      if (i >= 0) rows.splice(i, 1);
    },
  };
}

function memoryFiles() {
  const stored = new Map<string, Uint8Array>();
  const posted: { agent: ChatAgent; item: OutboxItem }[] = [];
  return {
    stored,
    posted,
    put: async (bucket: string, path: string, bytes: Uint8Array) => void stored.set(`${bucket}/${path}`, bytes),
    post: async (agent: ChatAgent, item: OutboxItem) => void posted.push({ agent, item }),
    remove: async (bucket: string, paths: string[]) => paths.forEach((p) => stored.delete(`${bucket}/${p}`)),
  };
}

describe.skipIf(!host)('mailboxes, live', () => {
  const orgId = randomUUID();
  const owner = randomUUID();
  const member = randomUUID();
  const tag = randomUUID().slice(0, 8);
  const pdf = Buffer.from(`%PDF-1.4\n${tag}\n%%EOF\n`);
  const agent: ChatAgent = { id: randomUUID(), orgId, name: 'Dirección', ghost: 'direccion' as ChatAgent['ghost'], department: 'Dirección', accounts: null };
  const thread = randomUUID();
  let store: ReturnType<typeof memoryStore>;
  let vault: MemoryVault;
  let files: ReturnType<typeof memoryFiles>;
  let deps: MailboxDeps;

  beforeAll(async () => {
    store = memoryStore({ [owner]: { role: 'owner', displayName: 'Ana' }, [member]: { role: 'member', displayName: 'Bea' } });
    vault = new MemoryVault();
    files = memoryFiles();
    deps = { store, vault, net: local, lookup: { fetch, fetchPublic: fetch, resolveMx: async () => [] }, files, now: () => new Date() };
    const raw = (m: ConstructorParameters<typeof MailComposer>[0]) => new MailComposer(m).compile().build();
    await withMailbox({ address: 'ana@example.test', user: 'ana@example.test', password: 'secreto', provider: 'other', ...server }, local, async (c) => {
      await c.append('INBOX', await raw({ from: 'Luis <luis@example.test>', to: 'ana@example.test', subject: `Presupuesto ${tag}`, text: `Te paso el presupuesto ${tag}.`, attachments: [{ filename: 'presupuesto.pdf', content: pdf, contentType: 'application/pdf' }] }), []);
      await c.append('INBOX', await raw({ from: 'otro@example.test', to: 'ana@example.test', subject: `Programa ${tag}`, text: 'adjunto', attachments: [{ filename: 'setup.exe', content: Buffer.from('MZ'), contentType: 'application/x-msdownload' }] }), []);
      if (!(await c.list()).some((m) => /drafts/i.test(m.path))) await c.mailboxCreate('Drafts');
    });
  });

  it('checks the password with the server before storing anything, and only for an owner', async () => {
    const input = { orgId, address: ' Ana@Example.test ', password: 'secreto', server };
    await expect(connectMailbox(deps, member, input)).rejects.toMatchObject({ status: 403 });
    const wrong = await connectMailbox(deps, owner, { ...input, password: 'otra' }).catch((e: unknown) => e);
    expect(wrong).toMatchObject({ status: 422, code: 'mailbox_refused', message: 'El servidor no acepta la dirección o la contraseña. Revisa las dos.' });
    expect(vault.secrets.size).toBe(0);
    expect(store.rows).toHaveLength(0);

    const { id, address } = await connectMailbox(deps, owner, input);
    expect(address).toBe('ana@example.test');
    expect(JSON.parse((await vault.get(mailboxSecretName(orgId, address)))!)).toEqual({ password: 'secreto' });
    expect(store.rows).toEqual([
      expect.objectContaining({ id, address, status: 'ok', settings: { host: server.host, port: 3993, user: 'ana@example.test', provider: 'other' } }),
    ]);
    expect(JSON.stringify(store.rows)).not.toContain('secreto');
    // Connecting it again is the same mailbox.
    expect((await connectMailbox(deps, owner, input)).id).toBe(id);
    expect(store.rows).toHaveLength(1);
  });

  it('searches and reads without marking read, saves an allowed file in the chat, and proposes drafts for approval', async () => {
    const tools = await mailboxTools(deps, orgId, { threadId: thread, agent });
    expect(tools.specs.map((s) => s.name)).toEqual(['correo_buscar', 'correo_leer', 'correo_adjunto', 'correo_borrador']);
    expect(tools.accounts).toEqual(['Correo, con el buzón ana@example.test (herramientas correo_*)']);
    expect([tools.writes('correo_buscar'), tools.writes('correo_leer'), tools.writes('correo_adjunto'), tools.writes('correo_borrador')]).toEqual([false, false, false, true]);
    expect(tools.editableFor?.('correo_borrador').map((e) => e.field)).toEqual(['subject', 'text']);

    const found = await tools.run('correo_buscar', { subject: tag, unread: true });
    expect(found.isError).toBe(false);
    expect(found.content).toContain(`Presupuesto ${tag}`);
    expect(found.content).not.toContain('secreto');
    const uid = Number(/\[uid (\d+)\][^\n]*Presupuesto/.exec(found.content)?.[1]);

    const read = await tools.run('correo_leer', { uid });
    expect(read.content).toContain(`Te paso el presupuesto ${tag}.`);
    const part = /part (\S+): presupuesto\.pdf/.exec(read.content)?.[1];
    expect(part).toBeTruthy();
    expect((await tools.run('correo_buscar', { subject: tag, unread: true })).content).toContain('2 correos');

    const saved = await tools.run('correo_adjunto', { uid, part });
    expect(saved).toEqual({ content: 'Guardado en la conversación: presupuesto.pdf, de ana@example.test.', isError: false });
    expect(files.posted).toHaveLength(1);
    const posted = files.posted[0]!;
    expect(posted.agent.id).toBe(agent.id);
    expect(posted.item).toMatchObject({ threadId: thread, bucket: 'documents', part: { type: 'document', name: 'presupuesto.pdf', mediaType: 'application/pdf', size: pdf.length } });
    expect(posted.item.part.path.startsWith(`${orgId}/${thread}/${posted.item.id}/`)).toBe(true);
    expect(Buffer.from(files.stored.get(`documents/${posted.item.part.path}`)!).equals(pdf)).toBe(true);

    const exeUid = Number(/\[uid (\d+)\][^\n]*Programa/.exec(found.content)?.[1]);
    const exe = await tools.run('correo_adjunto', { uid: exeUid, part: '2' });
    expect(exe).toEqual({ content: 'No puedo guardar ese tipo de archivo (application/x-msdownload) en la conversación.', isError: true });

    const draft = await tools.run('correo_borrador', { to: ['luis@example.test'], subject: `Re: Presupuesto ${tag}`, text: 'Gracias, lo miro.', replyTo: uid });
    expect(draft).toEqual({ content: 'Borrador guardado en Drafts de ana@example.test, sin enviar.', isError: false });

    // Without a chat (an approved action) there is nowhere to save a file.
    expect((await mailboxTools(deps, orgId)).specs.map((s) => s.name)).toEqual(['correo_buscar', 'correo_leer', 'correo_borrador']);
    // A run is handed the file itself, of any type, and nothing is posted in a chat.
    const inRun = await mailboxTools(deps, orgId, 'run');
    expect(inRun.specs.map((s) => s.name)).toEqual(['correo_buscar', 'correo_leer', 'correo_adjunto', 'correo_borrador']);
    const handed = await inRun.run('correo_adjunto', { uid, part });
    expect(handed).toMatchObject({ isError: false, content: expect.stringContaining('presupuesto.pdf'), file: { name: 'presupuesto.pdf' } });
    expect(Buffer.from(handed.file!.bytes).equals(pdf)).toBe(true);
    expect((await inRun.run('correo_adjunto', { uid: exeUid, part: '2' })).file?.name).toBe('setup.exe');
    expect(files.posted).toHaveLength(1);
    // Only what came after a uid, with the numbering it belongs to.
    const last = Math.max(uid, exeUid);
    expect((await tools.run('correo_buscar', { subject: tag, after_uid: Math.min(uid, exeUid) })).content).toMatch(new RegExp(`^1 correos .*\\n.*uidvalidity\\): \\d+\\.\\n\\[uid ${last}\\]`));
    expect((await tools.run('correo_buscar', { subject: tag, after_uid: last })).content).toMatch(/^No hay correos/);
    // An agent not given the mailboxes has none of it.
    expect(restrictTo(tools, ['google']).specs).toEqual([]);
  });

  it('with two mailboxes, a call says which', async () => {
    await connectMailbox(deps, owner, { orgId, address: 'bea@example.test', password: 'clave', server });
    const tools = await mailboxTools(deps, orgId, { threadId: thread, agent });
    expect(tools.specs.every((s) => s.input_schema.required?.includes('mailbox'))).toBe(true);
    expect((await tools.run('correo_buscar', { subject: tag })).content).toBe('Di qué buzón (`mailbox`): ana@example.test, bea@example.test.');
    expect((await tools.run('correo_buscar', { mailbox: 'nadie@example.test' })).isError).toBe(true);
    expect((await tools.run('correo_buscar', { mailbox: 'BEA@example.test', subject: tag })).content).toMatch(/^No hay correos en bea@example\.test con esa búsqueda\. Numeración/);
    const bea = store.rows.find((r) => r.address === 'bea@example.test')!;
    await disconnectMailbox(deps, owner, orgId, bea.id);
    expect(await vault.get(mailboxSecretName(orgId, 'bea@example.test'))).toBeNull();
    expect(store.rows.map((r) => r.address)).toEqual(['ana@example.test']);
  });

  it('a password the server stops taking turns the mailbox failing, and its tools go', async () => {
    await vault.put(mailboxSecretName(orgId, 'ana@example.test'), JSON.stringify({ password: 'revocada' }), {});
    const tools = await mailboxTools(deps, orgId, { threadId: thread, agent });
    const out = await tools.run('correo_buscar', {});
    expect(out).toEqual({ content: 'ana@example.test ya no acepta su contraseña. Quien es propietario tiene que volver a ponerla en Conexiones, Correo.', isError: true });
    expect(store.rows[0]?.status).toBe('failing');
    expect((await mailboxTools(deps, orgId)).specs).toEqual([]);
  });
});
