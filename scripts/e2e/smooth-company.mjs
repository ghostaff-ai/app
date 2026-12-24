#!/usr/bin/env node
// Makes the company `pnpm smooth:measure` signs in to a busy one (seed.sh
// smooth): a team of agents, Dirección's chat with hundreds of messages and
// photos, and a deck of decisions. The tests' fixture record stays small.
//
//   node scripts/e2e/smooth-company.mjs decisions <record>   adds its decisions to a copy of the record
//   node scripts/e2e/smooth-company.mjs chat                 its agents, messages and photos, straight into the
//                                                            local Supabase (SERVICE_ROLE_KEY); safe to run again
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const SLUG = 'e2e-smooth';
/** More than two pages of the chat (CHAT_PAGE, 300). */
export const MESSAGES = 700;
const PHOTO_EVERY = 10;
export const PHOTO = { width: 1600, height: 1200 };
const DECISIONS = 40;
const MINUTE = 60_000;

/** None has Dirección's ghost: a flow finds each card by its ghost (`agent-secretaria`). */
const TEAM = [
  ['Facturas', 'finanzas', 'finanzas'],
  ['Impuestos', 'finanzas', 'finanzas'],
  ['Cobros', 'finanzas', 'finanzas'],
  ['Contratos', 'base', 'legal'],
  ['Permisos', 'base', 'legal'],
  ['Protección de datos', 'base', 'legal'],
  ['Instagram', 'redes', 'marketing'],
  ['Boletín', 'redes', 'marketing'],
  ['Reseñas', 'redes', 'marketing'],
  ['Carteles', 'productor', 'marketing'],
  ['Página web', 'productor', 'producto'],
  ['Pedidos', 'base', 'producto'],
  ['Catálogo', 'productor', 'producto'],
  ['Turnos', 'base', 'direccion'],
];

/** The same id for the same thing on every run, so a second run adds nothing. */
export function idFor(orgId, name) {
  const h = createHash('sha256').update(`${orgId}/${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const REPLIES = [
  (i) => `He mirado los pedidos de la semana ${i}. **Todo cuadra**, menos uno:\n\n- Harina: 40 sacos, pagados\n- Azúcar: 12 sacos, *sin factura*\n- Levadura: llega el jueves\n\n¿Reclamo la factura del azúcar?`,
  (i) => `Resumen del día ${i}:\n\n| Concepto | Hoy | Ayer |\n|---|---|---|\n| Ventas | ${900 + i} € | ${870 + i} € |\n| Pedidos | ${30 + (i % 9)} | 28 |\n| Devoluciones | 1 | 0 |\n\nLo dejo apuntado en el registro.`,
  () => 'Hecho. Mañana a las nueve te lo recuerdo.',
  (i) => `## Turnos de la semana ${i}\n\n1. Lunes y martes, los de siempre.\n2. El miércoles falta una persona por la tarde.\n3. El sábado abrimos una hora antes.\n\nSi te parece bien, aviso a todos esta tarde y lo cuelgo en el tablón.`,
];
const ASKS = ['¿Cómo vamos hoy?', 'Vale, adelante.', '¿Puedes mirar lo del proveedor? No me cuadra el importe con lo que hablamos.', 'Gracias', 'Pásame el resumen cuando puedas, que tengo la reunión a las doce y quiero llevarlo leído.'];

/** The company's rows, and the photos its messages show. `mainThread` is Dirección's chat when somebody already opened it. */
export function buildCompany({ orgId, mainId, mainThread, person, now }) {
  const agents = TEAM.map(([name, ghost, department]) => ({ id: idFor(orgId, `agent/${name}`), org_id: orgId, name, ghost, department, member_default: 'talk' }));
  const at = (minutesAgo) => new Date(now - minutesAgo * MINUTE).toISOString();
  const photos = [];

  const chat = (agent, count, minutesOff, threadId = idFor(orgId, `thread/${agent.id}`)) => {
    const messages = Array.from({ length: count }, (_, i) => {
      const id = idFor(orgId, `message/${agent.id}/${i}`);
      const fromAgent = i % 2 === 1;
      const parts = [{ type: 'text', text: fromAgent ? REPLIES[(i >> 1) % REPLIES.length](i) : ASKS[(i >> 1) % ASKS.length] }];
      if (i % PHOTO_EVERY === PHOTO_EVERY - 1) {
        const path = `${orgId}/${threadId}/${id}/foto.png`;
        photos.push({ path, seed: i });
        parts.push({ type: 'document', path, mediaType: 'image/png', name: 'foto.png', size: 0, ...PHOTO });
      }
      const created = at(minutesOff + (count - i) * 7);
      return {
        id,
        thread_id: threadId,
        org_id: orgId,
        author_kind: fromAgent ? 'agent' : 'person',
        author_user: fromAgent ? null : person.id,
        author_agent: fromAgent ? agent.id : null,
        author_name: fromAgent ? agent.name : person.name,
        parts,
        state: 'done',
        created_at: created,
        finished_at: fromAgent ? created : null,
      };
    });
    const last = messages.at(-1).created_at;
    return {
      thread: { id: threadId, org_id: orgId, agent_id: agent.id, title: agent.name, last_message_at: last },
      messages,
    };
  };

  const chats = [chat({ id: mainId, name: 'Dirección' }, MESSAGES, 0, mainThread), ...agents.map((a, i) => chat(a, 6, 30 * (i + 1)))];
  return { agents, threads: chats.map((c) => c.thread), messages: chats.flatMap((c) => c.messages), photos };
}

/** The decisions as the record keeps them: file name → YAML. */
export function buildDecisions() {
  const areas = ['direccion', 'finanzas', 'legal', 'marketing', 'producto'];
  return Array.from({ length: DECISIONS }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return [
      `secretaria-prueba-${n}.yaml`,
      `area: ${areas[i % areas.length]}
tipo: prueba
pregunta: ¿Seguimos adelante con la propuesta ${n}?
contexto: |
  La propuesta lleva dos semanas sobre la mesa y el proveedor espera respuesta.
  El importe es el de siempre, y cabe en lo previsto para este trimestre.
propone: secretaria
creada: 2026-10-${String((i % 28) + 1).padStart(2, '0')}
recomienda: Seguir adelante
con_si: Aviso al proveedor esta misma tarde.
con_no: Lo dejamos para el trimestre que viene.
fuentes:
  - texto: Presupuesto del trimestre
    enlace: https://example.com/presupuesto
`,
    ];
  });
}

/** A PNG no other photo shares a cache entry with: a gradient with grain, so it weighs and decodes like a photo. */
export function photoPng(seed, { width, height } = PHOTO) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let noise = seed + 1;
  let at = 0;
  for (let y = 0; y < height; y++) {
    raw[at++] = 0;
    for (let x = 0; x < width; x++) {
      noise = (Math.imul(noise, 1103515245) + 12345) >>> 0;
      const grain = (noise >>> 16) & 7;
      raw[at++] = ((seed * 47 + (x >> 3)) & 0xf8) | grain;
      raw[at++] = ((seed * 89 + (y >> 3)) & 0xf8) | grain;
      raw[at++] = ((seed * 131 + ((x + y) >> 4)) & 0xf8) | grain;
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The local Supabase's address, or an error: this never writes anywhere else. */
export function localUrl(url = 'http://127.0.0.1:54321') {
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error(`Only the local Supabase gets this company, not ${url}`);
  return url;
}

async function seedChat() {
  const base = localUrl(process.env.SUPABASE_URL || undefined);
  const key = process.env.SERVICE_ROLE_KEY;
  if (!key) throw new Error('No SERVICE_ROLE_KEY: is the local Supabase running (pnpm db:start)?');
  const call = async (path, { headers, ...init } = {}) => {
    const res = await fetch(`${base}${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, ...headers } });
    if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`);
    return res;
  };
  const rows = async (path) => (await call(`/rest/v1/${path}`)).json();
  const insert = (table, body, conflict = 'id') =>
    call(`/rest/v1/${table}?on_conflict=${conflict}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(body),
    });

  const [org] = await rows(`organizations?select=id&slug=eq.${SLUG}`);
  if (!org) throw new Error(`No company ${SLUG}: run seed.sh smooth`);
  const [main] = await rows(`agents?select=id&is_main=is.true&org_id=eq.${org.id}`);
  const [member] = await rows(`memberships?select=user_id,display_name&org_id=eq.${org.id}`);
  const [opened] = await rows(`threads?select=id&agent_id=eq.${main.id}`);
  const company = buildCompany({ orgId: org.id, mainId: main.id, mainThread: opened?.id, person: { id: member.user_id, name: member.display_name }, now: Date.now() });

  // Photos first: a message is only there once its photo is.
  const [seeded] = await rows(`messages?select=id&id=eq.${company.messages.at(-1).id}`);
  const sizes = new Map();
  if (!seeded) {
    for (const { path, seed } of company.photos) {
      const png = photoPng(seed);
      sizes.set(path, png.length);
      await call(`/storage/v1/object/documents/${path}`, { method: 'POST', headers: { 'Content-Type': 'image/png', 'x-upsert': 'true' }, body: png });
    }
    for (const m of company.messages) for (const p of m.parts) if (p.type === 'document') p.size = sizes.get(p.path);
    await insert('agents', company.agents);
    await insert('threads', company.threads);
    await insert('messages', company.messages);
  }
  // Read to the end: an unread chat opens at its first new message, not at its last.
  await insert(
    'thread_reads',
    company.threads.map((t) => ({ thread_id: t.id, org_id: org.id, user_id: member.user_id, read_at: new Date().toISOString() })),
    'thread_id,user_id',
  );
  console.error(`${SLUG}: ${company.agents.length + 1} agents, ${company.messages.length} messages, ${company.photos.length} photos${seeded ? ' (already there)' : ''}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, record] = process.argv.slice(2);
  if (command === 'chat') await seedChat();
  else if (command === 'decisions' && record) for (const [name, yaml] of buildDecisions()) writeFileSync(join(record, 'por-decidir', name), yaml);
  else {
    console.error('usage: smooth-company.mjs decisions <record> | chat');
    process.exit(2);
  }
}
