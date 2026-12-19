// POST /leads (leads.ts): ghostaff.ai's «Cuéntanos tu empresa», from anyone, with no key. What is kept and who is told
// are the database's (leads.db.test.ts, leads.test.sql).

import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { type Lead, leadMessage, senderOf, thanksUrl } from '../src/leads';
import { NoteLimiter } from '../src/transcribe';

const THANKS = 'https://ghostaff.ai/empieza/gracias';

const FIELDS: [string, string][] = [
  ['lang', 'es'],
  ['next', THANKS],
  ['website', ''],
  ['sector', 'Ferretería'],
  ['sector_other', ''],
  ['size', '2 a 5'],
  ['pains', 'Facturas y contabilidad'],
  ['pains', 'Pedidos y albaranes'],
  ['pains_text', 'cada lunes pasamos los pedidos del correo a una hoja a mano'],
  ['name', '  Ana López '],
  ['company', 'Suministros Marín'],
  ['email', 'ana@example.com'],
  ['phone', '600 000 000'],
  ['channel', 'WhatsApp'],
];

const ANA: Lead = {
  lang: 'es',
  sector: 'Ferretería',
  sectorOther: null,
  size: '2 a 5',
  pains: ['Facturas y contabilidad', 'Pedidos y albaranes'],
  painsText: 'cada lunes pasamos los pedidos del correo a una hoja a mano',
  name: 'Ana López',
  company: 'Suministros Marín',
  email: 'ana@example.com',
  phone: '600 000 000',
  channel: 'WhatsApp',
};

/** The fields with `changes` applied: a value replaces that field's, null takes it out. */
function fields(changes: Record<string, string | string[] | null> = {}): [string, string][] {
  const out = FIELDS.filter(([k]) => !(k in changes));
  for (const [k, v] of Object.entries(changes)) if (v !== null) for (const x of [v].flat()) out.push([k, x]);
  return out;
}

const multipart = (f: [string, string][]) => {
  const body = new FormData();
  for (const [k, v] of f) body.append(k, v);
  return body;
};

function setup(opts: { configured?: boolean; perSender?: NoteLimiter; overall?: NoteLimiter; fails?: boolean } = {}) {
  const kept: Lead[] = [];
  const app = createApp({
    store: {} as never,
    vault: {} as never,
    checks: {} as never,
    userFromToken: async () => null,
    chat: {} as never,
    accounts: {} as never,
    actions: {} as never,
    ...(opts.configured === false
      ? {}
      : {
          leads: {
            store: {
              receive: async (lead) => {
                if (opts.fails) throw new Error('database down');
                kept.push(lead);
                return 'lead-1';
              },
            },
            ...(opts.perSender ? { perSender: opts.perSender } : {}),
            ...(opts.overall ? { overall: opts.overall } : {}),
          },
        }),
  });
  const post = (f: [string, string][] | FormData, o: { json?: boolean; urlencoded?: boolean; from?: string } = {}) =>
    app.request('/leads', {
      method: 'POST',
      headers: {
        ...(o.json === false ? {} : { Accept: 'application/json' }),
        ...(o.urlencoded ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...(o.from ? { 'X-Forwarded-For': o.from } : {}),
      },
      body: f instanceof FormData ? f : o.urlencoded ? new URLSearchParams(f).toString() : multipart(f),
    });
  return { post, kept };
}

describe('POST /leads', () => {
  it('keeps what the browser sent as FormData, trimmed, and answers {ok}', async () => {
    const { post, kept } = setup();
    const res = await post(fields());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(kept).toEqual([ANA]);
  });

  it('takes the form posted without scripts and sends the browser to the thank-you page', async () => {
    const { post, kept } = setup();
    const res = await post(fields({ lang: 'en', size: '2 to 5' }), { json: false, urlencoded: true });
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe(THANKS);
    expect(kept).toEqual([{ ...ANA, lang: 'en', size: '2 to 5' }]);
  });

  it('answers 204 to a form post whose next is not the site\'s, and to one with none', async () => {
    const { post, kept } = setup();
    for (const next of ['https://evil.example/thanks', 'javascript:alert(1)', 'https://ghostaff.ai.evil.example/x', null]) {
      const res = await post(fields({ next }), { json: false });
      expect(res.status, String(next)).toBe(204);
      expect(res.headers.get('Location')).toBeNull();
    }
    expect(kept).toHaveLength(4);
  });

  it('defaults to Spanish, leaves out what is empty, and keeps a phone without an email', async () => {
    const { post, kept } = setup();
    const res = await post([['name', 'Luis'], ['phone', '611 222 333'], ['pains', ''], ['sector', '  ']]);
    expect(res.status).toBe(200);
    expect(kept).toEqual([
      { lang: 'es', sector: null, sectorOther: null, size: null, pains: [], painsText: null, name: 'Luis', company: null, email: null, phone: '611 222 333', channel: null },
    ]);
  });

  it('folds a single-line field onto one line, and keeps the lines of pains_text', async () => {
    const { post, kept } = setup();
    await post(fields({ name: 'Ana\nContacto: falso', pains_text: 'uno\r\ndos' }));
    expect(kept[0]).toMatchObject({ name: 'Ana Contacto: falso', painsText: 'uno\ndos' });
  });

  it('refuses each wrong field by name, and keeps nothing', async () => {
    const { post, kept } = setup();
    const wrong: [Record<string, string | string[] | null>, string][] = [
      [{ name: null }, 'name'],
      [{ name: '   ' }, 'name'],
      [{ email: null, phone: null }, 'contact'],
      [{ email: 'ana-at-example', phone: null }, 'email'],
      [{ email: 'no-es-un-email' }, 'email'],
      [{ lang: 'fr' }, 'lang'],
      [{ name: 'x'.repeat(121) }, 'name'],
      [{ name: ['Ana', 'Otra'] }, 'name'],
      [{ sector: 'x'.repeat(81) }, 'sector'],
      [{ sector_other: 'x'.repeat(81) }, 'sector_other'],
      [{ size: 'x'.repeat(41) }, 'size'],
      [{ pains_text: 'x'.repeat(1501) }, 'pains_text'],
      [{ company: 'x'.repeat(121) }, 'company'],
      [{ email: `${'x'.repeat(190)}@example.com` }, 'email'],
      [{ phone: '6'.repeat(41) }, 'phone'],
      [{ channel: 'x'.repeat(21) }, 'channel'],
      [{ pains: Array.from({ length: 11 }, (_, i) => `p${i}`) }, 'pains'],
      [{ pains: ['ok', 'x'.repeat(81)] }, 'pains'],
    ];
    for (const [changes, field] of wrong) {
      const res = await post(fields(changes));
      expect(res.status, field).toBe(400);
      expect(await res.json(), JSON.stringify(changes).slice(0, 80)).toEqual({ error: 'invalid', field });
    }
    expect(kept).toEqual([]);
  });

  it('takes at the limits: 120 characters of name, ten pains', async () => {
    const { post, kept } = setup();
    const pains = Array.from({ length: 10 }, (_, i) => `p${i}`);
    expect((await post(fields({ name: 'x'.repeat(120), pains }))).status).toBe(200);
    expect(kept[0]).toMatchObject({ name: 'x'.repeat(120), pains });
  });

  it('refuses a file in place of a text', async () => {
    const { post, kept } = setup();
    const body = multipart(fields({ name: null }));
    body.append('name', new File(['Ana'], 'name.txt'));
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid', field: 'name' });
    expect(kept).toEqual([]);
  });

  it('refuses a form post with a line of text in its language', async () => {
    const { post } = setup();
    const res = await post(fields({ lang: 'en', name: null }), { json: false });
    expect(res.status).toBe(400);
    expect(res.headers.get('Content-Type')).toContain('text/plain');
    expect(await res.text()).toContain('(name)');
  });

  it('answers a filled website as a success and keeps nothing, whatever the rest says', async () => {
    const { post, kept } = setup();
    const json = await post(fields({ website: 'http://spam.example' }));
    expect(json.status).toBe(200);
    expect(await json.json()).toEqual({ ok: true });
    const form = await post(fields({ website: 'x', name: null }), { json: false });
    expect(form.status).toBe(303);
    expect(form.headers.get('Location')).toBe(THANKS);
    expect(kept).toEqual([]);
  });

  it('takes five an hour from one address, by the first one Cloud Run passes on', async () => {
    let now = 0;
    const { post, kept } = setup({ perSender: new NoteLimiter({ max: 5, now: () => now }) });
    for (let i = 0; i < 5; i++) expect((await post(fields(), { from: '203.0.113.7, 10.0.0.1' })).status).toBe(200);
    const refused = await post(fields(), { from: '203.0.113.7, 10.0.0.2' });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: 'too_many' });
    expect((await post(fields(), { from: '198.51.100.1' })).status).toBe(200);
    now = 3_600_001;
    expect((await post(fields(), { from: '203.0.113.7' })).status).toBe(200);
    expect(kept).toHaveLength(7);
  });

  it('takes so many an hour from everyone together, and refuses a form post in words', async () => {
    const { post, kept } = setup({ overall: new NoteLimiter({ max: 2 }) });
    expect((await post(fields(), { from: '198.51.100.1' })).status).toBe(200);
    expect((await post(fields(), { from: '198.51.100.2' })).status).toBe(200);
    const refused = await post(fields({ lang: 'en' }), { from: '198.51.100.3', json: false });
    expect(refused.status).toBe(429);
    expect(await refused.text()).toMatch(/too many/i);
    expect(kept).toHaveLength(2);
  });

  it('says it failed when the lead could not be kept', async () => {
    const { post } = setup({ fails: true });
    const res = await post(fields());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'failed' });
  });

  it('refuses a body over 16 KB', async () => {
    const { post, kept } = setup();
    const res = await post(fields({ pains_text: 'x'.repeat(17 * 1024) }));
    expect(res.status).toBe(413);
    expect(kept).toEqual([]);
  });

  it('is not there when no organisation is set to hear of leads', async () => {
    const { post } = setup({ configured: false });
    expect((await post(fields())).status).toBe(404);
  });

  it('may be called from the site\'s pages', async () => {
    const { post } = setup();
    const res = await post(fields());
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});

describe('what Dirección says of a lead', () => {
  it('says it all, plainly, in the order the founders read it', () => {
    expect(leadMessage(ANA)).toBe(
      'Nueva empresa desde ghostaff.ai: Ferretería, 2 a 5 personas.\n' +
        'Les quita tiempo: Facturas y contabilidad, Pedidos y albaranes.\n' +
        '«cada lunes pasamos los pedidos del correo a una hoja a mano»\n' +
        'Contacto: Ana López (Suministros Marín) · ana@example.com · 600 000 000 · prefiere WhatsApp.',
    );
  });

  it('leaves out what was not said', () => {
    const bare: Lead = { ...ANA, sector: null, size: null, pains: [], painsText: null, company: null, email: null, channel: null };
    expect(leadMessage(bare)).toBe('Nueva empresa desde ghostaff.ai.\nContacto: Ana López · 600 000 000.');
  });

  it('names the sector in their words when they picked «something else», and notes an English form', () => {
    expect(leadMessage({ ...ANA, lang: 'en', sector: 'Something else', sectorOther: 'Bakery', size: '2 to 5' }).split('\n')[0]).toBe(
      'Nueva empresa desde ghostaff.ai (formulario en inglés): Bakery, 2 to 5.',
    );
    expect(leadMessage({ ...ANA, sector: 'Otra', sectorOther: null, size: 'Solo yo' }).split('\n')[0]).toBe('Nueva empresa desde ghostaff.ai: Solo yo.');
    expect(leadMessage({ ...ANA, sectorOther: 'y bricolaje' }).split('\n')[0]).toBe('Nueva empresa desde ghostaff.ai: Ferretería (y bricolaje), 2 a 5 personas.');
  });
});

describe('the edges of a lead', () => {
  it('sends back only to the site or a local build of it', () => {
    expect(thanksUrl('https://ghostaff.ai/en/start/thanks')).toBe('https://ghostaff.ai/en/start/thanks');
    expect(thanksUrl('http://localhost:4321/empieza/gracias')).toBe('http://localhost:4321/empieza/gracias');
    for (const bad of ['http://ghostaff.ai/x', 'https://www.evil.example', '//ghostaff.ai/x', 'http://localhost.evil.example/', null, '']) {
      expect(thanksUrl(bad), String(bad)).toBeNull();
    }
  });

  it('counts a sender by an address, never by whatever else the header says', () => {
    expect(senderOf('203.0.113.7, 10.0.0.1')).toBe('203.0.113.7');
    expect(senderOf('2001:DB8::1')).toBe('2001:db8::1');
    expect(senderOf(undefined)).toBe('unknown');
    expect(senderOf(`${'x'.repeat(5000)}, 10.0.0.1`)).toBe('unknown');
  });
});

describe('NoteLimiter on a route anyone may call', () => {
  it('lets go of the keys with nothing left in the window once it holds too many', () => {
    let now = 0;
    const limiter = new NoteLimiter({ max: 1, maxKeys: 3, now: () => now });
    for (const k of ['a', 'b', 'c']) expect(limiter.take(k)).toBe(true);
    now = 3_600_001;
    expect(limiter.take('d')).toBe(true);
    expect(limiter.size).toBe(1);
    expect(limiter.take('d')).toBe(false);
  });

  it('keeps every key still counting', () => {
    const limiter = new NoteLimiter({ max: 1, maxKeys: 2 });
    for (const k of ['a', 'b', 'c']) limiter.take(k);
    expect(limiter.size).toBe(3);
    expect(limiter.take('a')).toBe(false);
  });
});
