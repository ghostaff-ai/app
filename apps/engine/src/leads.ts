// «Cuéntanos tu empresa» on ghostaff.ai (Jaime, 2026-12-19): the public site's form posts here, with no sign-in, and
// the founders hear of it from Dirección, in the space LEADS_ORG names (Ghostaff, on beta). The browser sends it as
// FormData and reads `{ok}`; without scripts it is a plain form post, answered with a redirect to the site's thank-you
// page. Keeping the lead and posting it are one database call (receive_lead, 20261219200000_leads.sql).
//
// Nobody signs this, so it is guarded by what it costs a sender: a field a person never sees (`website`), and limits
// per sender and for everyone, counted in memory per instance like the other limits (NoteLimiter).

import type { SupabaseClient } from '@supabase/supabase-js';
import { log } from './log';
import type { NoteLimiter } from './transcribe';

export interface Lead {
  /** The form's language; its answers are its labels, in that language. */
  lang: 'es' | 'en';
  sector: string | null;
  sectorOther: string | null;
  size: string | null;
  pains: string[];
  painsText: string | null;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  channel: string | null;
}

export interface LeadsStore {
  /** Keeps the lead and tells the organisation's main agent's chat; the lead's id. */
  receive(lead: Lead): Promise<string>;
}

export interface LeadsDeps {
  store: LeadsStore;
  /** Leads one sender (by address) may send in an hour. */
  perSender?: NoteLimiter;
  /** Leads everyone together may send in an hour. */
  overall?: NoteLimiter;
}

export const MAX_LEAD_BODY = 16 * 1024;
export const LEADS_PER_SENDER = 5;
export const LEADS_OVERALL = 200;
const MAX_PAINS = 10;

/** Where the no-script form may be sent back to: the site, or a local build of it. */
const THANKS_ORIGINS = ['https://ghostaff.ai'];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/** The answers that mean «something else», whose words are then in `sector_other` (the site's strings.ts). */
const OTHER_SECTOR = /^(otra|otro|other|something else)$/i;

type Field = string | File;
type Form = Map<string, Field[]>;
type Refused = { field: string };

/** One text field, trimmed; null when empty. Single-line ones have their whitespace folded, so a line can't be faked. */
function text(form: Form, name: string, max: number, opts: { lines?: boolean } = {}): string | null | Refused {
  const all = form.get(name) ?? [];
  if (all.length > 1 || (all.length === 1 && typeof all[0] !== 'string')) return { field: name };
  const raw = (all[0] as string | undefined) ?? '';
  const v = (opts.lines ? raw.replace(/\r\n?/g, '\n') : raw.replace(/\s+/g, ' ')).trim();
  if (v.length > max) return { field: name };
  return v || null;
}

const refused = (v: unknown): v is Refused => typeof v === 'object' && v !== null && 'field' in v;

/** The address the thank-you page is at, when it is the site's; otherwise none. */
export function thanksUrl(v: string | null): string | null {
  if (!v || v.length > 400 || !URL.canParse(v)) return null;
  const url = new URL(v);
  return THANKS_ORIGINS.includes(url.origin) || LOCAL_ORIGIN.test(url.origin) ? url.href : null;
}

/** Who sent it, as Cloud Run passes it on: the first address of X-Forwarded-For. */
export function senderOf(forwardedFor: string | undefined): string {
  const first = forwardedFor?.split(',')[0]?.trim() ?? '';
  return /^[0-9a-f.:]{2,45}$/i.test(first) ? first.toLowerCase() : 'unknown';
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type LeadForm =
  | { ok: true; lead: Lead | null; next: string | null }
  | { ok: false; field: string; lang: 'es' | 'en' };

/**
 * The form's fields as a lead, or the first field that is wrong. With `website` filled (a field people never see),
 * no lead, whatever the rest says: a bot is answered as a person would be.
 */
export function readLead(form: Form): LeadForm {
  const nextValue = text(form, 'next', 400);
  const next = refused(nextValue) ? null : thanksUrl(nextValue);
  if ((form.get('website') ?? []).some((v) => typeof v !== 'string' || v.trim())) return { ok: true, lead: null, next };

  const langValue = text(form, 'lang', 2);
  const lang = langValue === null ? 'es' : langValue === 'es' || langValue === 'en' ? langValue : null;
  if (!lang) return { ok: false, field: 'lang', lang: 'es' };
  const no = (field: string): LeadForm => ({ ok: false, field, lang });

  const fields = {
    sector: text(form, 'sector', 80),
    sectorOther: text(form, 'sector_other', 80),
    size: text(form, 'size', 40),
    painsText: text(form, 'pains_text', 1500, { lines: true }),
    name: text(form, 'name', 120),
    company: text(form, 'company', 120),
    email: text(form, 'email', 200),
    phone: text(form, 'phone', 40),
    channel: text(form, 'channel', 20),
  };
  for (const v of Object.values(fields)) if (refused(v)) return no(v.field);
  const f = fields as { [K in keyof typeof fields]: string | null };

  const painValues = form.get('pains') ?? [];
  if (painValues.length > MAX_PAINS) return no('pains');
  const pains: string[] = [];
  for (const p of painValues) {
    if (typeof p !== 'string') return no('pains');
    const v = p.replace(/\s+/g, ' ').trim();
    if (v.length > 80) return no('pains');
    if (v && !pains.includes(v)) pains.push(v);
  }

  if (!f.name) return no('name');
  if (f.email && !EMAIL.test(f.email)) return no('email');
  if (!f.email && !f.phone) return no('contact');

  return {
    ok: true,
    lead: {
      lang,
      sector: f.sector,
      sectorOther: f.sectorOther,
      size: f.size,
      pains,
      painsText: f.painsText,
      name: f.name,
      company: f.company,
      email: f.email,
      phone: f.phone,
      channel: f.channel,
    },
    next,
  };
}

const period = (s: string) => (/[.!?…»]$/.test(s) ? s : `${s}.`);

/** What Dirección says of it, in Spanish, the founders' language; empty parts left out. */
export function leadMessage(lead: Lead): string {
  const sector =
    lead.sectorOther && (!lead.sector || OTHER_SECTOR.test(lead.sector)) ? lead.sectorOther
    : lead.sectorOther ? `${lead.sector} (${lead.sectorOther})`
    : lead.sector && !OTHER_SECTOR.test(lead.sector) ? lead.sector
    : null;
  const size = lead.size && lead.lang === 'es' && /\d$/.test(lead.size) ? `${lead.size} personas` : lead.size;
  const about = [sector, size].filter(Boolean).join(', ');
  const head = `Nueva empresa desde ghostaff.ai${lead.lang === 'en' ? ' (formulario en inglés)' : ''}`;

  const who = lead.company ? `${lead.name} (${lead.company})` : lead.name;
  const contact = [who, lead.email, lead.phone, lead.channel && `prefiere ${lead.channel}`].filter(Boolean).join(' · ');

  return [
    about ? period(`${head}: ${about}`) : `${head}.`,
    lead.pains.length ? period(`Les quita tiempo: ${lead.pains.join(', ')}`) : null,
    lead.painsText ? `«${lead.painsText}»` : null,
    period(`Contacto: ${contact}`),
  ]
    .filter(Boolean)
    .join('\n');
}

const SAYS = {
  es: {
    invalid: (field: string) => `Falta algo o no está bien (${field}). Vuelve atrás, revísalo y envíalo otra vez.`,
    tooMany: 'Hemos recibido demasiados envíos. Prueba otra vez dentro de un rato.',
    failed: 'No hemos podido guardarlo. Prueba otra vez dentro de un rato.',
  },
  en: {
    invalid: (field: string) => `Something is missing or not right (${field}). Go back, check it and send it again.`,
    tooMany: 'We have had too many submissions. Please try again in a while.',
    failed: 'We could not save it. Please try again in a while.',
  },
};

/**
 * POST /leads, unauthenticated: the form as FormData or urlencoded. A caller that accepts JSON gets `{ok: true}`,
 * `{error: 'invalid', field}` (400), `{error: 'too_many'}` (429); a plain form post gets a 303 to `next` (or 204) and
 * a line of text for a refusal. A filled `website` is answered as a success, and nothing is kept.
 */
export async function handleLead(deps: Required<LeadsDeps>, req: Request): Promise<Response> {
  const json = (req.headers.get('Accept') ?? '').includes('application/json');
  const parsed = await req.formData().then(
    (data) => {
      const form: Form = new Map();
      for (const [k, v] of data.entries()) form.set(k, [...(form.get(k) ?? []), v]);
      return readLead(form);
    },
    (): LeadForm => ({ ok: false, field: 'body', lang: 'es' }),
  );
  const lang = parsed.ok ? (parsed.lead?.lang ?? 'es') : parsed.lang;
  const plain = (status: number, words: string) => new Response(words, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

  if (!parsed.ok) {
    log.info('engine.leads.receive.refused', { reason: 'invalid', field: parsed.field });
    return json ? Response.json({ error: 'invalid', field: parsed.field }, { status: 400 }) : plain(400, SAYS[lang].invalid(parsed.field));
  }
  const done = () =>
    json ? Response.json({ ok: true })
    : parsed.next ? new Response(null, { status: 303, headers: { Location: parsed.next } })
    : new Response(null, { status: 204 });

  if (!parsed.lead) {
    log.info('engine.leads.receive.skipped', { reason: 'trap' });
    return done();
  }
  if (!deps.perSender.take(senderOf(req.headers.get('X-Forwarded-For') ?? undefined)) || !deps.overall.take('all')) {
    log.warn('engine.leads.receive.refused', { reason: 'too_many' });
    return json ? Response.json({ error: 'too_many' }, { status: 429 }) : plain(429, SAYS[lang].tooMany);
  }

  try {
    const id = await deps.store.receive(parsed.lead);
    log.info('engine.leads.receive.succeeded', { leadId: id, lang });
  } catch (e) {
    log.error('engine.leads.receive.failed', { error: e });
    return json ? Response.json({ error: 'failed' }, { status: 500 }) : plain(500, SAYS[lang].failed);
  }
  return done();
}

/**
 * The store over Supabase, with the service role, for the organisation `orgSlug` names. `afterPost` sends the pushes
 * now rather than at the next tick.
 */
export function supabaseLeadsStore(admin: SupabaseClient, orgSlug: string, afterPost?: () => void): LeadsStore {
  return {
    async receive(lead) {
      const { data: org, error: orgError } = await admin.from('organizations').select('id').eq('slug', orgSlug).maybeSingle<{ id: string }>();
      if (orgError) throw orgError;
      if (!org) throw new Error(`LEADS_ORG names no organisation: ${orgSlug}`);
      const { data, error } = await admin.rpc('receive_lead', {
        target_org: org.id,
        lead_lang: lead.lang,
        sector: lead.sector,
        sector_other: lead.sectorOther,
        size: lead.size,
        pains: lead.pains,
        pains_text: lead.painsText,
        contact_name: lead.name,
        company: lead.company,
        email: lead.email,
        phone: lead.phone,
        channel: lead.channel,
        words: leadMessage(lead),
      });
      if (error) throw error;
      afterPost?.();
      return data as string;
    },
  };
}

/** Deletes the leads past their 180 days (forget_old_leads); how many. */
export async function forgetOldLeads(admin: SupabaseClient): Promise<number> {
  const { data, error } = await admin.rpc('forget_old_leads');
  if (error) throw error;
  return data as number;
}
