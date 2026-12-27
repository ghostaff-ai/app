// Dirección's interview of a space (docs/plans/ongoing/direccion-goes-after-you.md, PR 1).
//
// In a space's first days Dirección asks, one question at a time and in its own words, what it
// needs to know of the person or the company (packages/shared/src/interview.ts lists the topics).
// The model asks and files the answers; the engine keeps where it is, so it can't forget:
//
// - `space_interviews` holds the state: offered, open, done or declined, and the topics answered.
// - While it is open (or offered), Dirección's turns in its own chat end with one line saying what
//   is left (`interviewNote`), as `filingNote` does for what reaches it.
// - `entrevista` is Dirección's tool to start it, mark topics answered and end it.
// - `ofrecer_respuestas` puts up to five one-tap answers under its question (a card the reply
//   intercepts, chat.ts), or, with `varias`, answers to mark and send together. It is not only the
//   interview's: any question of Dirección's may carry them. They are never the only way to answer:
//   the box to write or record stays below them.
//
// The turns nobody asked for (offering it to an existing space, the morning nudge) are in
// interviewTurns.ts, which needs chat.ts.

import {
  INTERVIEW_TOPICS,
  type InterviewStatus,
  interviewProgress,
  type OrganizationKind,
  QUICK_REPLIES_MAX,
  QUICK_REPLIES_MIN,
  QUICK_REPLY_CHARS,
  type QuickRepliesPart,
} from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type AgentTools, step, type ToolOutcome, type ToolSpec, WORKING } from './tools';
import { AGENTS_MAY_WORK, workingOrg } from './openOrgs';

export const INTERVIEW_TOOL = 'entrevista';
/** At most this many morning nudges in a row (interviewTurns.ts); the table's check says the same. */
export const MAX_NUDGES = 3;
export const QUICK_TOOL = 'ofrecer_respuestas';
/** Dirección's tool to propose one of its questions (packages/shared/src/services/settings.ts). */
export const CHECK_IN_TOOL = 'settings_create_check_in';

export interface Interview {
  orgId: string;
  status: InterviewStatus;
  covered: string[];
  nudges: number;
  lastNudgedAt: string | null;
  startedBy: string | null;
  updatedAt: string;
}

/** The database as the interview needs it (service role). */
export interface InterviewStore {
  get(orgId: string): Promise<Interview | null>;
  /** Creates the space's interview as `status`; null when it already had one (nothing changes then). */
  begin(orgId: string, status: 'open' | 'offered', startedBy: string): Promise<Interview | null>;
  /**
   * Takes back the offer `startedBy` made, when it could not be made; in one statement, and only while it is still that
   * offer, so an interview someone accepted meanwhile stays.
   */
  withdrawOffer(orgId: string, startedBy: string): Promise<void>;
  /** Marks topics answered, in one statement; the row after. */
  cover(orgId: string, topics: string[]): Promise<Interview>;
  update(orgId: string, patch: { status?: InterviewStatus; covered?: string[]; nudges?: number; lastNudgedAt?: string }): Promise<void>;
  /** Every interview offered, or going on with nudges left. */
  live(): Promise<Interview[]>;
  /** Someone wrote in Dirección's chat: the nudges count from none again (one statement, nothing when already none). */
  resetNudges(orgId: string): Promise<void>;
  /** Counts a morning nudge, if no other tick did since `iv` was read: false when one did. */
  claimNudge(iv: Interview, at: Date): Promise<boolean>;
}

/** What Dirección reads, at the end of its turn, while the interview is offered or going on; null otherwise. */
export function interviewNote(iv: Interview | null, kind: OrganizationKind): string | null {
  if (!iv) return null;
  const whom = kind === 'personal' ? 'conocer a la persona' : 'conocer la empresa';
  if (iv.status === 'offered') {
    return (
      `[Ghostaff: le ofreciste unas preguntas cortas para ${whom}. Si acepta, empieza con ${INTERVIEW_TOOL} (empezar) y haz la primera; ` +
      `si dice que no o que ahora no, termínala con ${INTERVIEW_TOOL} (terminar). Si habla de otra cosa, contesta y no insistas.]`
    );
  }
  if (iv.status !== 'open') return null;
  const { left } = interviewProgress(kind, iv.covered);
  if (!left.length) return null;
  return (
    `[Ghostaff: sigues con la entrevista para ${whom}. Falta: ${left.map((t) => `${t.key} (${t.ask})`).join('; ')}. ` +
    'Contesta primero a lo que te digan y archiva lo que te cuenten. Después haz una sola pregunta, del primer tema que falte, corta y en tus palabras, ' +
    `con respuestas rápidas (${QUICK_TOOL}) cuando las haya. Marca con ${INTERVIEW_TOOL} los temas ya contestados, aunque no los hayas preguntado tú. ` +
    `Si te dicen que lo dejan, termínala con ${INTERVIEW_TOOL} (terminar).]`
  );
}

/** A new space's first words from Dirección: who it is, and the interview's first question. */
export function openingTurn(orgName: string, kind: OrganizationKind): string {
  const topics = INTERVIEW_TOPICS[kind];
  const whom = kind === 'personal' ? 'la persona' : 'la empresa';
  return (
    `Acabas de empezar en ${orgName}. Preséntate en dos frases: quién eres y que cuanto más sepas de ${whom}, más harás sin que te lo pidan. ` +
    `Di que vas a hacer ${topics.length} preguntas cortas, que se contestan con un audio, escribiendo o tocando una respuesta, y haz ya la primera: ${topics[0]!.ask}. ` +
    `Ofrece respuestas rápidas con ${QUICK_TOOL} solo si encajan. Contesta sin títulos ni listas.`
  );
}

const SPECS: ToolSpec[] = [
  {
    name: INTERVIEW_TOOL,
    description:
      'Your interview of this space: the short questions you ask, one at a time, to know the person or the company. ' +
      '`empezar` starts it (when they accept it, or ask for it again). `cubiertos` marks topics answered, by their key, also those they told you unasked. ' +
      '`terminar` ends it when they want to stop. It answers what is left.',
    input_schema: {
      type: 'object',
      properties: {
        empezar: { type: 'boolean', description: 'Start it now.' },
        cubiertos: { type: 'array', items: { type: 'string' }, description: 'Keys of the topics now answered.' },
        terminar: { type: 'boolean', description: 'End it: they do not want to go on.' },
      },
    },
  },
  {
    name: QUICK_TOOL,
    description:
      `Puts ${QUICK_REPLIES_MIN} to ${QUICK_REPLIES_MAX} answers under the question you end your message with, so the person answers with one tap: ` +
      `the likely ones, each at most ${QUICK_REPLY_CHARS} characters, in Spanish («Gmail», «Outlook», «WhatsApp»). Once per message, only when your message asks something. ` +
      'The person can always write or record a voice note instead, so never add «Otro» or «Otra cosa».',
    input_schema: {
      type: 'object',
      properties: {
        opciones: { type: 'array', items: { type: 'string' }, description: 'The answers, in the order to show them.' },
        varias: {
          type: 'boolean',
          description: 'True when more than one can be true at once («¿Qué usas para el correo?»): they mark several and send them together. Leave it out for a choice of one («Sí» / «No»).',
        },
      },
      required: ['opciones'],
    },
  },
];

const STEPS: Record<string, string> = { [INTERVIEW_TOOL]: 'Apuntando lo que ya sé', [QUICK_TOOL]: 'Preparando respuestas' };

const fail = (content: string): ToolOutcome => ({ content, isError: true });
const ok = (content: string): ToolOutcome => ({ content, isError: false });

/** What is left, as Dirección reads it after the tool. */
function leftLine(kind: OrganizationKind, covered: string[]): string {
  const { left } = interviewProgress(kind, covered);
  return `Falta: ${left.map((t) => `${t.key} (${t.ask})`).join('; ')}. Haz la siguiente pregunta, una sola, cuando hayas contestado a lo que te dijeron.`;
}

/**
 * Dirección's `entrevista` and `ofrecer_respuestas` in a turn in its own chat. `ofrecer_respuestas`
 * only works inside a reply, which intercepts it (chat.ts); here it says so.
 */
/**
 * The end of the interview in a personal space (decision 2: check-ins are only there): Dirección
 * offers the questions that fit what it learnt, as the usual approval card.
 */
export const CHECK_INS_OFFER =
  `Después, ofrece una o dos preguntas de Dirección que encajen con lo que te ha contado, con ${CHECK_IN_TOOL} (sale una tarjeta que la persona aprueba): ` +
  'por ejemplo, «¿Qué has hecho hoy?» a quien quiere llevar su día, o «¿Algún gasto?» a quien quiere controlar el dinero. Si nada encaja, no ofrezcas ninguna.';

export function interviewTools(store: InterviewStore, ctx: { orgId: string; kind: OrganizationKind; userId: string }): AgentTools {
  const topics = INTERVIEW_TOPICS[ctx.kind];
  return {
    specs: SPECS,
    accounts: [],
    accountProviders: [],
    stepFor: (name) => step(STEPS[name] ?? WORKING.text, 'memory'),
    writes: () => false,
    actionFor: (name) => name,
    async run(name, input) {
      if (name === QUICK_TOOL) return fail('Las respuestas rápidas solo se pueden ofrecer en un mensaje.');
      if (name !== INTERVIEW_TOOL) return fail(`No tengo la herramienta ${name}.`);
      const args = (typeof input === 'object' && input !== null ? input : {}) as { empezar?: unknown; cubiertos?: unknown; terminar?: unknown };
      const keys = Array.isArray(args.cubiertos) ? args.cubiertos.filter((k): k is string => typeof k === 'string') : [];
      const unknown = keys.filter((k) => !topics.some((t) => t.key === k));
      if (unknown.length) return fail(`No conozco los temas ${unknown.join(', ')}. Son: ${topics.map((t) => t.key).join(', ')}.`);

      let iv = await store.get(ctx.orgId);
      if (args.empezar === true) {
        if (!iv) iv = await store.begin(ctx.orgId, 'open', ctx.userId);
        if (!iv) iv = await store.get(ctx.orgId);
        if (!iv) return fail('No he podido empezar la entrevista ahora.');
        // Again after it ended: from the start, unless topics are still left.
        const fresh = iv.status === 'done' || interviewProgress(ctx.kind, iv.covered).left.length === 0;
        await store.update(ctx.orgId, { status: 'open', nudges: 0, ...(fresh ? { covered: [] } : {}) });
        iv = { ...iv, status: 'open', nudges: 0, covered: fresh ? [] : iv.covered };
      }
      if (!iv || (iv.status !== 'open' && args.terminar !== true)) {
        return fail(`No hay ninguna entrevista en marcha. Si la persona quiere hacerla, usa ${INTERVIEW_TOOL} con empezar.`);
      }
      if (keys.length) iv = await store.cover(ctx.orgId, keys);
      const { left } = interviewProgress(ctx.kind, iv.covered);
      if (args.terminar === true) {
        await store.update(ctx.orgId, { status: left.length ? 'declined' : 'done' });
        return ok('Entrevista terminada. Dilo en una frase, sin insistir: si un día quiere seguir, que te lo pida.');
      }
      if (!left.length) {
        await store.update(ctx.orgId, { status: 'done' });
        return ok(
          'Entrevista terminada: ya tienes todos los temas. Tu mensaje ahora, sin más preguntas de la entrevista: ' +
            'dos o tres frases con lo que ya sabes y una cosa concreta que harás con ello desde hoy, y una propuesta para seguir. ' +
            `No pongas respuestas rápidas salvo que acabes con una pregunta.` +
            (ctx.kind === 'personal' ? ` ${CHECK_INS_OFFER}` : ''),
        );
      }
      return ok(leftLine(ctx.kind, iv.covered));
    },
  };
}

/** One `ofrecer_respuestas` call as a card; `already` is the message's card of this kind, if any. */
export function quickReplies(input: unknown, already: QuickRepliesPart | undefined): { part?: QuickRepliesPart; outcome: ToolOutcome } {
  if (already) return { outcome: fail('Ya hay respuestas rápidas en este mensaje: una vez por mensaje.') };
  const args = typeof input === 'object' && input !== null ? (input as { opciones?: unknown; varias?: unknown }) : {};
  const raw = args.opciones;
  if (!Array.isArray(raw)) return { outcome: fail('Pasa `opciones`: una lista de respuestas cortas.') };
  const options = [...new Set(raw.filter((o): o is string => typeof o === 'string').map((o) => o.replace(/\s+/g, ' ').trim()).filter(Boolean))];
  if (options.length < QUICK_REPLIES_MIN || options.length > QUICK_REPLIES_MAX) {
    return { outcome: fail(`Entre ${QUICK_REPLIES_MIN} y ${QUICK_REPLIES_MAX} respuestas distintas.`) };
  }
  const long = options.find((o) => o.length > QUICK_REPLY_CHARS);
  if (long) return { outcome: fail(`«${long}» es muy larga: ${QUICK_REPLY_CHARS} caracteres como mucho.`) };
  if (options.some((o) => /https?:\/\/|www\./i.test(o))) return { outcome: fail('Una respuesta rápida no lleva enlaces.') };
  const multiple = args.varias === true;
  return {
    part: multiple ? { type: 'quick_replies', options, multiple } : { type: 'quick_replies', options },
    outcome: ok(
      `Respuestas puestas debajo de tu mensaje${multiple ? '; puede marcar varias' : ''}. Escribe el mensaje entero y termínalo con la pregunta que contestan, sin repetirlas.`,
    ),
  };
}

type Row = {
  org_id: string;
  status: InterviewStatus;
  covered: string[] | null;
  nudges: number;
  last_nudged_at: string | null;
  started_by: string | null;
  updated_at: string;
};

const COLUMNS = 'org_id, status, covered, nudges, last_nudged_at, started_by, updated_at';

const fromRow = (r: Row): Interview => ({
  orgId: r.org_id,
  status: r.status,
  covered: r.covered ?? [],
  nudges: r.nudges,
  lastNudgedAt: r.last_nudged_at,
  startedBy: r.started_by,
  updatedAt: r.updated_at,
});

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

/** The InterviewStore over Supabase with the service role. */
export function supabaseInterviewStore(admin: SupabaseClient): InterviewStore {
  return {
    async get(orgId) {
      const row = check(await admin.from('space_interviews').select(COLUMNS).eq('org_id', orgId).maybeSingle()) as Row | null;
      return row ? fromRow(row) : null;
    },
    async begin(orgId, status, startedBy) {
      const rows = check(
        await admin
          .from('space_interviews')
          .upsert({ org_id: orgId, status, started_by: startedBy }, { onConflict: 'org_id', ignoreDuplicates: true })
          .select(COLUMNS),
      ) as Row[] | null;
      const row = rows?.[0];
      return row ? fromRow(row) : null;
    },
    async withdrawOffer(orgId, startedBy) {
      check(await admin.from('space_interviews').delete().eq('org_id', orgId).eq('status', 'offered').eq('started_by', startedBy));
    },
    async cover(orgId, topics) {
      const rows = check(await admin.rpc('interview_cover', { target_org: orgId, topics })) as Row[] | null;
      const row = rows?.[0];
      if (!row) throw new Error('interview_cover: the space has no interview');
      return fromRow(row);
    },
    async update(orgId, patch) {
      check(
        await admin
          .from('space_interviews')
          .update({
            ...(patch.status ? { status: patch.status } : {}),
            ...(patch.covered ? { covered: patch.covered } : {}),
            ...(patch.nudges !== undefined ? { nudges: patch.nudges } : {}),
            ...(patch.lastNudgedAt ? { last_nudged_at: patch.lastNudgedAt } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('org_id', orgId),
      );
    },
    async live() {
      const rows = check(
        await admin
          .from('space_interviews')
          .select(`${COLUMNS}, ${workingOrg('space_interviews')}`)
          .is(...AGENTS_MAY_WORK)
          .or(`status.eq.offered,and(status.eq.open,nudges.lt.${MAX_NUDGES})`)
          .order('updated_at', { ascending: true })
          .limit(5000),
      ) as Row[] | null;
      return (rows ?? []).map(fromRow);
    },
    async resetNudges(orgId) {
      check(await admin.from('space_interviews').update({ nudges: 0 }).eq('org_id', orgId).gt('nudges', 0));
    },
    async claimNudge(iv, at) {
      const base = admin
        .from('space_interviews')
        .update({ nudges: iv.nudges + 1, last_nudged_at: at.toISOString() })
        .eq('org_id', iv.orgId)
        .eq('nudges', iv.nudges);
      const rows = check(await (iv.lastNudgedAt ? base.eq('last_nudged_at', iv.lastNudgedAt) : base.is('last_nudged_at', null)).select('org_id')) as unknown[] | null;
      return (rows ?? []).length === 1;
    },
  };
}
