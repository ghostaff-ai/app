// Dirección's weekly review proposing work for an agent left without it, or the standing rule that frees it
// (docs/plans/ongoing/company-runs-between-answers.md, slice 2). The model says which agent, what and where it is
// written; everything a person reads as the rule, and every limit, is composed and checked here:
//
// - only for an agent the review named as left without work (teamReview.ts `withoutWork`);
// - only from what the organisation wrote down: each thing names a file of the record and quotes it, and the quote
//   is looked for in that file. Only the files of agents every member may see, since the decision is everyone's;
// - a rule is one of a closed list, in our words, always with what it never covers. An owner signs it
//   (`agent_mandates`, whose trigger refuses anyone else) and it counts only while signed.
//
// The two-a-week limit and the no-repeat are the reviews' own (teamReview.ts checkProposal), asked by chat.ts.

import { decisionProblems, kebab, readDecision, type RecordDecision, writeDecision } from '@ghostaff/shared/record';
import { RULE_KIND } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { log, nameOnly } from './log';
import type { RecordReader } from './recordTools';
import { type AgentTools, step, type ToolSpec } from './tools';

export const WORK_TOOL = 'proponer_trabajo';
export const WORK_KIND = 'encargar-trabajo';

/** Written things a rule must free, so it is asked for what waits today and not in case it helps. */
export const RULE_FREES_MIN = 2;
const RULE_FREES_MAX = 5;
/** Shorter than this, a quote is found in any file. */
const QUOTE_MIN = 20;
const QUOTE_MAX = 300;

/** What no rule covers, said in every one (decision 2 of the plan). */
export const RULE_NEVER =
  'Esta regla nunca cubre gastar dinero, tratar con gente de fuera, datos personales o privados, publicar, ni cambiar cómo se ve algo: eso se pregunta siempre.';

/** The rules that may be proposed: the same words as `agent_mandates.rule`. `asks` completes «¿Agente …?». */
export const RULES = {
  faults_with_test: {
    asks: 'arregla fallos con prueba sin preguntar',
    text: 'Arregla sin preguntar los fallos en los que está claro qué es lo correcto, siempre con una prueba que falle antes del arreglo y pase después.',
  },
  invisible_refactor: { asks: 'ordena el código por dentro sin preguntar', text: 'Ordena el código por dentro sin preguntar, si no cambia nada de lo que una persona ve o hace.' },
  tests: { asks: 'añade y arregla pruebas sin preguntar', text: 'Añade y arregla pruebas automáticas sin preguntar.' },
  internal_tools: {
    asks: 'mejora las herramientas internas sin preguntar',
    text: 'Mejora sin preguntar las herramientas que solo usa el equipo por dentro, sin contratar ni conectar nada nuevo.',
  },
  internal_docs: { asks: 'corrige la documentación interna sin preguntar', text: 'Corrige sin preguntar la documentación interna que ya no dice la verdad.' },
} as const;

export type RuleKey = keyof typeof RULES;
export const isRuleKey = (v: unknown): v is RuleKey => typeof v === 'string' && Object.hasOwn(RULES, v);

const source = {
  fichero: { type: 'string', description: 'The path of the record file where it is written, under `agentes/` or `memoria/agentes/`.' },
  cita: { type: 'string', description: `One literal piece of that file that says it, ${QUOTE_MIN} characters or more, copied exactly.` },
};

const SPEC: ToolSpec = {
  name: WORK_TOOL,
  description:
    'In your weekly review only: for an agent with left_without_work, propose to the team either one piece of work already written in the record (`clase: trabajo`), ' +
    'or the standing rule that frees several (`clase: regla`), when two or more written things wait for the same kind of yes. It becomes a decision; a rule, only an owner signs it. ' +
    'Read the files first: each thing needs its file and a literal quote, and what is not written down cannot be proposed. Counts in your two proposals a week. All text in Spanish, with no code.',
  input_schema: {
    type: 'object',
    properties: {
      agente: { type: 'string', description: 'The agent left without work: its id in the report.' },
      clase: { type: 'string', enum: ['trabajo', 'regla'] },
      titulo: { type: 'string', description: 'trabajo: what it would do, 8 words at most, starting with an infinitive verb.' },
      por_que: { type: 'string', description: 'trabajo: why it is worth doing now, 25 words at most.' },
      ...source,
      regla: { type: 'string', enum: Object.keys(RULES), description: `regla: ${Object.entries(RULES).map(([k, r]) => `${k}, ${r.text}`).join(' ')}` },
      libera: {
        type: 'array',
        description: `regla: what it frees today, ${RULE_FREES_MIN} to ${RULE_FREES_MAX} written things.`,
        items: { type: 'object', properties: { que: { type: 'string', description: 'What it is, in one short plain sentence.' }, ...source }, required: ['que', 'fichero', 'cita'] },
      },
    },
    required: ['agente', 'clase'],
  },
};

/** The tool for the review's set of tools. It only works inside that reply, which intercepts it (chat.ts). */
export const WORK_TOOLS: AgentTools = {
  specs: [SPEC],
  accounts: [],
  accountProviders: [],
  stepFor: () => step('Buscando trabajo para el equipo', 'decision'),
  writes: () => false,
  actionFor: (name) => name,
  run: async () => ({ content: 'Solo se puede proponer en tu repaso semanal.', isError: true }),
};

/** A file of the record and the words in it that say something. */
export interface Written {
  path: string;
  quote: string;
}

export interface WorkContext {
  orgId: string;
  propone: string;
  area: string;
  today: string;
  /** The agents every member may see, as the review read them; `starved` when it was left without work. */
  agents: { id: string; name: string; slug: string | null; starved: boolean }[];
  /** The rules already signed, whoever they are for. */
  inForce: Pick<SignedRule, 'agentId' | 'rule'>[];
  /** The work already asked about (MandateStore.asked). */
  asked: AskedWork[];
}

/** A rule an owner signed in the app, neither taken back nor ended. */
export interface SignedRule {
  agentId: string;
  rule: string;
  /** The words the owner signed. */
  text: string;
  by: string;
  on: string;
}

/** A piece of work a person said yes to in the app, not started yet. */
export interface ApprovedWork {
  decisionId: string;
  agentId: string;
  brief: string;
  approvedBy: string;
}

/** Where a piece of work already asked about is written. */
export interface AskedWork extends Written {
  agentId: string;
}

export interface MandateStore {
  /** Keeps what a decision just opened gives its agent; false when somebody already answered it. */
  keep(m: { decisionId: string; agentId: string } & ({ rule: RuleKey } | { brief: string; from: Written })): Promise<boolean>;
  /** The rules in force in the organisation, oldest first. */
  rules(orgId: string): Promise<SignedRule[]>;
  /** What each of these decisions gives an agent: a piece of work, or a rule (`brief` null). */
  of(decisionIds: string[]): Promise<{ decisionId: string; agentId: string; brief: string | null }[]>;
  /** Work waiting for its answer, or answered since then: not to be asked again. */
  asked(orgId: string, since: Date): Promise<AskedWork[]>;
  /** Approved work to start, oldest yes first. */
  approved(): Promise<ApprovedWork[]>;
  /** Claims one to start it; false when another tick got there first. */
  claim(decisionId: string): Promise<boolean>;
  /** Gives back a claim that started nothing, for a later tick. */
  release(decisionId: string): Promise<void>;
}

export type WorkProposal = {
  agentId: string;
  decision: Omit<RecordDecision, 'id'>;
} & ({ kind: 'work'; brief: string; from: Written } | { kind: 'rule'; rule: RuleKey });

const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
/** One written thing quoted twice: in the same file, a quote inside the other. */
const sameThing = (a: Written, b: Written) => a.path === b.path && (a.quote.includes(b.quote) || b.quote.includes(a.quote));


/** The file and the quote, checked against the record; throws with what the model can fix. */
async function written(record: RecordReader, ctx: WorkContext, raw: Record<string, unknown>, what: string): Promise<Written> {
  const path = line(raw.fichero, 300);
  const quote = line(raw.cita, QUOTE_MAX);
  if (!path || !quote) throw new Error(`Falta \`fichero\` o \`cita\` en ${what}.`);
  const folders = ctx.agents.flatMap((a) => (a.slug ? [`agentes/${a.slug}/`, `memoria/agentes/${a.slug}/`] : []));
  if (path.split('/').some((p) => p === '..' || p === '.') || !folders.some((f) => path.startsWith(f))) {
    throw new Error(`«${path}» no vale en ${what}: solo ficheros de \`agentes/\` o \`memoria/agentes/\` de un agente que ve todo el equipo.`);
  }
  if (quote.length < QUOTE_MIN) throw new Error(`La cita de ${what} es muy corta: copia ${QUOTE_MIN} caracteres o más.`);
  const file = await record.readFile(ctx.orgId, path);
  if (!file?.content) throw new Error(`No encuentro «${path}» en el registro.`);
  if (!flat(file.content).includes(quote)) throw new Error(`Esa cita no está en «${path}»: cópiala tal cual.`);
  return { path, quote };
}

/** The decision a call proposes, composed here; throws with a message the model can fix from. */
export async function workProposal(record: RecordReader, ctx: WorkContext, input: unknown): Promise<WorkProposal> {
  const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const agent = ctx.agents.find((a) => a.id === i.agente);
  if (!agent) throw new Error('`agente` es el id de un agente de tu informe.');
  if (!agent.starved) throw new Error(`${agent.name} no está en left_without_work: solo se propone trabajo para quien no lo encuentra.`);
  const common = { area: kebab(ctx.area, 40) || 'general', propone: ctx.propone, creada: ctx.today };
  let out: WorkProposal;

  if (i.clase === 'trabajo') {
    const titulo = line(i.titulo, 120).replace(/[.?¿]+/g, '');
    const porQue = line(i.por_que, 300);
    if (!titulo || !porQue) throw new Error('Falta `titulo` o `por_que`.');
    const from = await written(record, ctx, i, 'el trabajo');
    if (ctx.asked.some((a) => a.agentId === agent.id && sameThing(a, from))) {
      throw new Error('Eso ya se lo has propuesto al equipo, aunque fuera con otras palabras, y espera respuesta o la tuvo hace poco: no lo repitas.');
    }
    out = {
      agentId: agent.id,
      kind: 'work',
      from,
      brief: `${titulo}. ${porQue}\nEstá escrito en el registro, en ${from.path}: «${from.quote}». Léelo entero antes de empezar. Tienes el OK para esto y para nada más.`,
      decision: {
        ...common,
        tipo: WORK_KIND,
        pregunta: `¿Encargamos a ${agent.name} ${titulo.charAt(0).toLowerCase()}${titulo.slice(1)}?`,
        contexto: porQue,
        recomienda: 'Encargárselo',
        con_si: `${agent.name} se pone con ello en cuanto esté libre.`,
        con_no: 'No se hace, y no lo vuelvo a proponer en dos meses.',
        cita: from.quote.replace(/`/g, ''),
        fuentes: [{ texto: from.path }],
      },
    };
  } else if (i.clase === 'regla') {
    if (!isRuleKey(i.regla)) throw new Error(`\`regla\` es una de estas: ${Object.keys(RULES).join(', ')}. Ninguna otra se puede proponer.`);
    const key = i.regla;
    if (ctx.inForce.some((r) => r.agentId === agent.id && r.rule === key)) throw new Error(`${agent.name} ya tiene esa regla firmada.`);
    const items = Array.isArray(i.libera) ? i.libera.slice(0, RULE_FREES_MAX) : [];
    const freed: (Written & { que: string })[] = [];
    for (const [n, x] of items.entries()) {
      const raw = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
      const que = line(raw.que, 160);
      if (!que) throw new Error(`Falta \`que\` en libera ${n + 1}.`);
      freed.push({ que, ...(await written(record, ctx, raw, `libera ${n + 1}`)) });
    }
    if (freed.some((f, n) => freed.slice(0, n).some((g) => sameThing(f, g)))) throw new Error('En `libera` hay dos citas de lo mismo: cada cosa, una vez.');
    if (freed.length < RULE_FREES_MIN) {
      throw new Error(`Una regla se propone cuando libera ${RULE_FREES_MIN} cosas escritas o más. Si es una, propónla como trabajo.`);
    }
    out = {
      agentId: agent.id,
      kind: 'rule',
      rule: key,
      decision: {
        ...common,
        tipo: RULE_KIND,
        pregunta: `¿${agent.name} ${RULES[key].asks}?`,
        contexto: `Hoy hay ${freed.length} cosas escritas que esperan este mismo sí. Con la regla, las hace sin preguntarte cada una. La firma un propietario.`,
        detalle: ['Lo que libera hoy:', ...freed.map((f) => `- ${f.que}`), '', RULE_NEVER, 'Se puede quitar cuando quieras: pídeselo a Dirección.'].join('\n'),
        recomienda: 'Firmar la regla',
        con_si: `${agent.name} trabaja con esta regla desde su próximo turno.`,
        con_no: 'Sigue preguntando cada una.',
        cita: freed[0]!.quote.replace(/`/g, ''),
        fuentes: [...new Set(freed.map((f) => f.path))].map((texto) => ({ texto })),
        regla: { propuesta: `${RULES[key].text} ${RULE_NEVER}`, origen: `Repaso semanal del equipo, ${ctx.today}: ${agent.name} se quedó sin trabajo.` },
      },
    };
  } else throw new Error('`clase` es trabajo o regla.');

  const problems = decisionProblems(out.decision);
  if (problems.length) throw new Error(`${problems.join('; ')}.`);
  // The reader is the judge: a decision it refuses is never committed.
  readDecision('comprobando', writeDecision({ id: 'comprobando', ...out.decision }));
  return out;
}

/**
 * What an agent's run is told of the rules an owner signed for it: their words, and always what no rule covers, since
 * the owner may have edited the text they signed.
 */
export function ruleLines(signed: Pick<SignedRule, 'text' | 'by' | 'on'>[]): string[] {
  if (!signed.length) return [];
  return [
    'Reglas que un propietario ha firmado para ti. Lo que cubren está aprobado: cógelo sin preguntar cuando no tengas nada antes, y cuenta lo que hiciste.',
    ...signed.map((r) => `- «${flat(r.text)}» (${r.by}, ${r.on.slice(0, 10)})`),
    `${RULE_NEVER} Ante la duda, pregunta.`,
  ];
}

/** What a run that carries on its conversation is told: the rules now, since one it was told may have been ended. */
export function resumedRuleLines(signed: Pick<SignedRule, 'text' | 'by' | 'on'>[]): string[] {
  return signed.length ? ruleLines(signed) : ['Ahora no tienes ninguna regla firmada: si antes te dijeron una, ya no vale.'];
}

/** An agent's signed rules; not read, logged and none, so it asks as if it had none. */
export async function readRules(store: MandateStore | undefined, orgId: string, agentId: string): Promise<SignedRule[]> {
  if (!store) return [];
  try {
    return (await store.rules(orgId)).filter((r) => r.agentId === agentId);
  } catch (e) {
    log.error('engine.mandates.rules.read.failed', { agentId, error: nameOnly(e) });
    return [];
  }
}

/** The database side, with the service role. */
export function supabaseMandateStore(admin: SupabaseClient): MandateStore {
  return {
    async keep(m) {
      const { data, error } = await admin.rpc('keep_agent_mandate', {
        target_decision: m.decisionId,
        target_agent: m.agentId,
        new_rule: 'rule' in m ? m.rule : null,
        new_brief: 'brief' in m ? m.brief : null,
        new_source_path: 'from' in m ? m.from.path : null,
        new_source_quote: 'from' in m ? m.from.quote : null,
      });
      if (error) throw error;
      return data === true;
    },
    async rules(orgId) {
      const { data, error } = await admin.rpc('agent_rules_in_force', { target_org: orgId });
      if (error) throw error;
      return ((data ?? []) as { agent_id: string; rule: string; signed_text: string; signed_by_name: string | null; signed_at: string }[]).map((r) => ({
        agentId: r.agent_id,
        rule: r.rule,
        text: r.signed_text,
        by: r.signed_by_name ?? 'un propietario',
        on: r.signed_at,
      }));
    },
    async of(decisionIds) {
      if (!decisionIds.length) return [];
      const { data, error } = await admin
        .from('agent_mandates')
        .select('decision_id, agent_id, brief')
        .in('decision_id', decisionIds)
        .returns<{ decision_id: string; agent_id: string; brief: string | null }[]>();
      if (error) throw error;
      return (data ?? []).map((r) => ({ decisionId: r.decision_id, agentId: r.agent_id, brief: r.brief }));
    },
    async asked(orgId, since) {
      const { data, error } = await admin.rpc('asked_agent_work', { target_org: orgId, since: since.toISOString() });
      if (error) throw error;
      return ((data ?? []) as { agent_id: string; source_path: string; source_quote: string }[]).map((r) => ({ agentId: r.agent_id, path: r.source_path, quote: r.source_quote }));
    },
    async approved() {
      const { data, error } = await admin.rpc('approved_agent_work');
      if (error) throw error;
      return ((data ?? []) as { decision_id: string; agent_id: string; brief: string; approved_by: string }[]).map((r) => ({
        decisionId: r.decision_id,
        agentId: r.agent_id,
        brief: r.brief,
        approvedBy: r.approved_by,
      }));
    },
    async claim(decisionId) {
      const { data, error } = await admin
        .from('agent_mandates')
        .update({ started_at: new Date().toISOString() })
        .eq('decision_id', decisionId)
        .is('started_at', null)
        .select('decision_id');
      if (error) throw error;
      return (data ?? []).length > 0;
    },
    async release(decisionId) {
      const { error } = await admin.from('agent_mandates').update({ started_at: null }).eq('decision_id', decisionId);
      if (error) throw error;
    },
  };
}
