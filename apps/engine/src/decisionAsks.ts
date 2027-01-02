// An agent asking a person to decide, from its chat (docs/decisions/decision-model.md,
// decision 5). The agent calls `pedir_decision`; the reply's writer (chat.ts) turns
// the call into a decision file in the organisation's record (`por-decidir/`, the
// same file a run would write), synced into the database at once, and a card in
// the agent's message. The card and the deck are one decision: answering either
// answers both. The record wins, as for every decision.

import { type AutonomyLevel, type DecisionPart, type DecisionQuotePart, FACE_WORDS, isDecisionPart, isDecisionQuotePart, type MessagePart } from '@ghostaff/shared';
import {
  BLOCK_TYPES,
  PIDE,
  decisionBlocksFormat,
  decisionGuide,
  decisionProblems,
  kebab,
  MAX_OPTIONS,
  mediaFormat,
  readDecision,
  readDecisionBlocks,
  readDecisionMedia,
  type RecordDecision,
  type RecordOption,
  DONE_LABEL,
  writeDecision,
} from '@ghostaff/shared/record';
import { type Db, rowsAs } from '@ghostaff/shared/services';
import { dontWait } from './autonomy';
import { type AgentTools, step, type ToolOutcome, type ToolSpec } from './tools';

export const DECISION_TOOL = 'pedir_decision';
/** Withdraws a decision the agent asked that a person's words made wrong or unneeded (card-screen.md, PR 3). */
export const WITHDRAW_TOOL = 'retirar_decision';

/** Decisions one message may open. */
export const MAX_DECISIONS = 3;

/** Opens a decision file in the organisation's record and brings it into the database. */
export interface DecisionOpener {
  /**
   * Commits `por-decidir/<id>.yaml` (a free id, from `base`) and syncs it; returns the row's id, the
   * record id it took, and points the row at the agent and at the message that asked it (card-screen.md, PR 4). Null when the organisation has no record this engine reaches.
   */
  open(a: { orgId: string; agentId: string; messageId: string; base: string; decision: (id: string) => string }): Promise<{ decisionId: string; recordId: string } | null>;
  /** What the agent reads of its decisions in the conversation: the question, the options and the answer if any. */
  briefs(ids: string[]): Promise<Map<string, DecisionBrief>>;
  /**
   * Takes the agent's own open decision out of the record, which closes it: `withdrawn`, or why not. Never another
   * agent's, another organisation's, or one already answered or closed.
   */
  withdraw(a: { orgId: string; agentId: string; decisionId: string; why: string }): Promise<WithdrawOutcome>;
}

export type WithdrawOutcome = 'withdrawn' | 'not-found' | 'not-yours' | 'answered' | 'closed' | 'no-record';

export interface DecisionBrief {
  id: string;
  question: string;
  /** The words of each choice, the pick first. */
  choices: string[];
  /** The answer in words («El viernes», «no», «OK»), by whom; null while it waits. */
  /** `inWords`: answered with the person's own words (`nota`), which are `note`. */
  answer: { what: string; by: string; note: string | null; inWords?: true } | null;
  closed: boolean;
  /** «Pendiente de ti»: something asked of a person, not a choice. */
  toDo?: true;
}

export function decisionToolSpec(): ToolSpec {
  return {
    name: DECISION_TOOL,
    description:
      'Ask a person to decide something that is theirs to decide (money, something public, a client, a change of plan), instead of asking in your text. ' +
      'It becomes a card in your message and in their Decisiones tab; they answer with one tap. ' +
      'Give a yes-or-no question with `recomienda` (what you would do, as a short verb phrase: the OK button), `con_si` and `con_no`; ' +
      `or 2 to ${MAX_OPTIONS} \`opciones\` with \`recomienda\` set to the id of the one you would pick. ` +
      'Mark `importancia: alta` only when getting it wrong is costly to undo. All text in Spanish. ' +
      'When there is nothing to choose but something only a person can do (test on their phone, rebuild a release, sign something) or an open question only they can answer, set `pendiente: true` instead: one button, «Hecho» unless `recomienda` names another; they mark it done or answer in their own words. ' +
      'Say in `pide` what you ask of them. ' +
      'The first drawing in `bloques` shows as soon as it opens, so draw what decides it whenever you have the figures: prices or amounts compared as `barras`, a trend as `serie`, two or three numbers as `cifra`, a comparison of several columns as `tabla`; never a figure you do not have. ' +
      'After it, say in one line that it waits for their answer, and do not act on it until they answer, unless what you are told of how much you decide alone says otherwise for that `tipo`.\n' +
      decisionGuide(),
    input_schema: {
      type: 'object',
      properties: {
        pregunta: { type: 'string', description: `The question, ${FACE_WORDS.question} words at most, ending in «?».` },
        contexto: { type: 'string', description: `What shows when it opens, ${FACE_WORDS.context} words at most: what is going on and why it matters.` },
        detalle: { type: 'string', description: 'The whole explanation, read only by who scrolls down: the figures, where they come from, the risk and whether it can be undone.' },
        medios: { type: 'array', items: { type: 'string' }, description: mediaFormat() },
        tipo: { type: 'string', description: 'The class of decision in kebab-case (precio, publicar-post, cambiar-proveedor…). Reuse one you used before.' },
        pide: {
          type: 'string',
          enum: Object.keys(PIDE),
          description: 'What you ask of them, which gives the card its colour: choose between ways (rumbo), approve something thought out or done (visto-bueno), or money. Always, but in a `pendiente` or with `importancia`.',
        },
        recomienda: { type: 'string', description: 'Yes-or-no: your pick as a short verb phrase («Subir a 4,20 €»). With options: the id of your pick.' },
        con_si: { type: 'string', description: 'Yes-or-no only: what you do with the OK, one sentence.' },
        con_no: { type: 'string', description: 'Yes-or-no only: what happens with the no, one sentence.' },
        opciones: {
          type: 'array',
          description: `2 to ${MAX_OPTIONS} options instead of yes or no.`,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'kebab-case, unique.' },
              texto: { type: 'string', description: 'A short verb phrase: the button.' },
              con: { type: 'string', description: 'What happens with it, one sentence.' },
            },
            required: ['id', 'texto'],
          },
        },
        cita: { type: 'string', description: 'One literal line from the most telling source.' },
        fuentes: { type: 'array', items: { type: 'string' }, description: 'Where what you say comes from, one per item.' },
        vence: { type: 'string', description: 'YYYY-MM-DD: the last day the answer is useful.' },
        importancia: { type: 'string', enum: ['alta'], description: 'Only when a wrong answer is costly to undo.' },
        pendiente: { type: 'boolean', description: 'Not a choice: something only a person can do, or an open question. One button; no `opciones`, `con_no` or `importancia`.' },
        bloques: {
          type: 'array',
          description: decisionBlocksFormat(),
          items: { type: 'object', properties: { tipo: { type: 'string', enum: [...BLOCK_TYPES] } }, required: ['tipo'] },
        },
      },
      required: ['pregunta', 'contexto', 'tipo'],
    },
  };
}

export function withdrawToolSpec(): ToolSpec {
  return {
    name: WITHDRAW_TOOL,
    description:
      'Withdraw a decision you asked that is still unanswered, when what a person told you makes it wrong or no longer needed. ' +
      `It leaves their Decisiones tab. If they still have to decide something, ask the new question with ${DECISION_TOOL} after it. ` +
      'Give the decision id you see in brackets in the conversation.',
    input_schema: {
      type: 'object',
      properties: {
        decision: { type: 'string', description: 'The id of the decision, as it appears in the conversation («id …»).' },
        motivo: { type: 'string', description: 'Why, in one short sentence in Spanish.' },
      },
      required: ['decision', 'motivo'],
    },
  };
}

/** The tools for an agent's set of tools. They only work inside a reply, which intercepts them (chat.ts). */
export const DECISION_TOOLS: AgentTools = {
  specs: [decisionToolSpec(), withdrawToolSpec()],
  accounts: [],
  accountProviders: [],
  stepFor: (name) => step(name === WITHDRAW_TOOL ? 'Retirando una decisión' : 'Preparando una decisión', 'decision'),
  writes: () => false,
  actionFor: (name) => name,
  run: async () => ({ content: 'Solo se puede pedir una decisión en una conversación.', isError: true }),
};

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * The decision as the record keeps it, from the model's input; throws with a message the
 * model can fix from. `id` is filled in by the opener once it has a free one.
 */
export function decisionFromInput(input: unknown, who: { propone: string; area: string; today: string }): Omit<RecordDecision, 'id'> {
  const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const pregunta = str(i.pregunta, 300);
  const contexto = typeof i.contexto === 'string' ? i.contexto.trim().slice(0, 4000) : '';
  const tipo = kebab(str(i.tipo, 60), 40);
  const pendiente = i.pendiente === true;
  const recomienda = str(i.recomienda, 120) || (pendiente ? DONE_LABEL : '');
  if (!pregunta) throw new Error('Falta `pregunta`.');
  if (!contexto) throw new Error('Falta `contexto`: lo que hace falta para decidir en un minuto.');
  if (!tipo) throw new Error('Falta `tipo`, en kebab-case.');
  if (!recomienda) throw new Error('Falta `recomienda`.');
  const d: Omit<RecordDecision, 'id'> = { area: kebab(who.area, 40) || 'general', tipo, pregunta, contexto, propone: who.propone, creada: who.today, recomienda };
  if (pendiente) {
    const clash = (['opciones', 'con_no', 'importancia'] as const).find((f) => i[f] !== undefined && i[f] !== null && !(Array.isArray(i[f]) && !(i[f] as unknown[]).length));
    if (clash) throw new Error(`Un pendiente tiene un solo botón: quita \`${clash}\`.`);
    d.pendiente = true;
    const con_si = str(i.con_si, 300);
    if (con_si) d.con_si = con_si;
  } else if (Array.isArray(i.opciones) && i.opciones.length) {
    d.opciones = i.opciones.slice(0, MAX_OPTIONS + 1).map((o): RecordOption => {
      const x = (typeof o === 'object' && o !== null ? o : {}) as Record<string, unknown>;
      const texto = str(x.texto, 120);
      const opt: RecordOption = { id: kebab(str(x.id, 40) || texto, 40), texto };
      const con = str(x.con, 300);
      if (con) opt.con = con;
      return opt;
    });
    d.recomienda = kebab(recomienda, 40);
  } else {
    const con_si = str(i.con_si, 300);
    const con_no = str(i.con_no, 300);
    if (con_si) d.con_si = con_si;
    if (con_no) d.con_no = con_no;
  }
  const detalle = typeof i.detalle === 'string' ? i.detalle.trim().slice(0, 4000) : '';
  if (detalle) d.detalle = detalle;
  const { media, skipped } = readDecisionMedia(i.medios);
  if (skipped.length) throw new Error(skipped.map((s) => s.reason).join('; '));
  if (media.length) d.medios = media.map((m) => m.url);
  const cita = str(i.cita, 300);
  if (cita) d.cita = cita;
  if (Array.isArray(i.fuentes)) {
    const fuentes = i.fuentes.map((f) => str(f, 200)).filter(Boolean).slice(0, 6);
    if (fuentes.length) d.fuentes = fuentes.map((texto) => ({ texto }));
  }
  const vence = str(i.vence, 10);
  if (vence) d.vence = vence;
  if (i.importancia === 'alta') d.importancia = 'alta';
  const pide = str(i.pide, 40);
  if (pide) d.pide = pide;
  // Only the blocks the app can draw are written; the others are named back to the agent (proposeDecision).
  const { keep } = sortBlocks(i.bloques);
  if (keep.length) d.bloques = keep;
  const problems = decisionProblems(d);
  if (problems.length) throw new Error(`${problems.join('; ')}. Lo largo va en \`detalle\`.`);
  // The reader is the judge: a decision it refuses is never committed.
  readDecision('comprobando', writeDecision({ id: 'comprobando', ...d }));
  return d;
}

/** A block as written, past which it is not kept: its lists are capped, so this only stops fields no reader knows. */
const MAX_BLOCK_CHARS = 4000;

/** The agent's blocks the app can draw, as it wrote them, and what it can't, and why, for the agent to fix next time. */
function sortBlocks(raw: unknown): { keep: unknown[]; skipped: { index: number; reason: string }[] } {
  if (raw === undefined || raw === null) return { keep: [], skipped: [] };
  if (!Array.isArray(raw)) return { keep: [], skipped: [{ index: -1, reason: '`bloques` debe ser una lista' }] };
  const skipped = readDecisionBlocks(raw).skipped;
  const out = new Set(skipped.map((x) => x.index));
  raw.forEach((b, index) => {
    if (!out.has(index) && JSON.stringify(b).length > MAX_BLOCK_CHARS) {
      out.add(index);
      skipped.push({ index, reason: `pasa de ${MAX_BLOCK_CHARS} caracteres` });
    }
  });
  return { keep: raw.filter((_, i) => !out.has(i)), skipped: skipped.sort((a, b) => a.index - b.index) };
}

function skippedBlocksNote(raw: unknown): string {
  const { skipped } = sortBlocks(raw);
  if (!skipped.length) return '';
  if (skipped[0]?.index === -1) return ' `bloques` debe ser una lista: la decisión va sin dibujos.';
  return ` No se dibuja ${skipped.map((x) => `el bloque ${x.index + 1} (${x.reason})`).join(', ')}; la decisión va sin ${skipped.length === 1 ? 'él' : 'ellos'}.`;
}

const fail = (content: string): { outcome: ToolOutcome } => ({ outcome: { content, isError: true } });

/** Opens a decision already checked, with an id that says who asks and what. */
export const openAsked = (
  opener: DecisionOpener,
  at: { orgId: string; agentId: string; messageId: string; propone: string },
  d: Omit<RecordDecision, 'id'>,
): ReturnType<DecisionOpener['open']> =>
  opener.open({
    orgId: at.orgId,
    agentId: at.agentId,
    messageId: at.messageId,
    base: `${kebab(at.propone, 20) || 'agente'}-${kebab(d.pregunta, 40) || 'decision'}`,
    decision: (id) => writeDecision({ id, ...d }),
  });

/** Turns one `pedir_decision` call into a decision in the record and a card in the message. */
export async function proposeDecision(
  opener: DecisionOpener,
  at: { orgId: string; agentId: string; messageId: string; propone: string; area: string; today: string },
  input: unknown,
  already: readonly DecisionPart[],
  /** How much the agent decides alone in this class of decision, as an owner chose (autonomy.ts). */
  levelFor: (tipo: string) => Promise<AutonomyLevel | null>,
): Promise<{ part?: DecisionPart; outcome: ToolOutcome }> {
  if (already.length >= MAX_DECISIONS) return fail(`Ya hay ${MAX_DECISIONS} decisiones en este mensaje: espera a que las contesten.`);
  let d: Omit<RecordDecision, 'id'>;
  try {
    d = decisionFromInput(input, at);
  } catch (e) {
    return fail(`La decisión no es válida: ${e instanceof Error ? e.message.replace(/^por-decidir\/comprobando\.yaml: /, '') : String(e)}`);
  }
  if (already.some((p) => p.question === d.pregunta)) return fail('Ya has pedido esa decisión en este mensaje.');
  const opened = await openAsked(opener, at, d);
  if (!opened) return fail('Esta organización todavía no tiene registro donde guardar decisiones: pregunta en el texto de tu mensaje.');
  // One of high importance waits for a person at any level.
  const go = d.importancia === 'alta' ? null : dontWait(await levelFor(d.tipo));
  const part: DecisionPart = { type: 'decision', decisionId: opened.decisionId, question: d.pregunta };
  return {
    part,
    outcome: {
      content: `Decisión abierta: «${d.pregunta}». Está en tu mensaje y en Decisiones. ${go ?? 'Di en una línea que espera su respuesta; no actúes hasta que la tengas.'}${skippedBlocksNote((input as { bloques?: unknown } | null)?.bloques)}`,
      isError: false,
    },
  };
}

const WITHDRAW_REFUSED: Record<Exclude<WithdrawOutcome, 'withdrawn'>, string> = {
  'not-found': 'No encuentro esa decisión: usa el id que ves entre corchetes en la conversación.',
  'not-yours': 'Esa decisión la pidió otro agente: solo puedes retirar las tuyas.',
  answered: 'Ya está respondida: no se puede retirar. Si cambia algo, pide otra.',
  closed: 'Ya está cerrada.',
  'no-record': 'Esta organización no tiene registro que este motor alcance ahora.',
};

/** Turns one `retirar_decision` call into the decision withdrawn, or the reason it stays. */
export async function withdrawDecision(opener: DecisionOpener, at: { orgId: string; agentId: string }, input: unknown): Promise<ToolOutcome> {
  const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const decisionId = str(i.decision, 64);
  const why = str(i.motivo, 200);
  if (!decisionId) return { content: 'Falta `decision`: el id de la decisión.', isError: true };
  if (!why) return { content: 'Falta `motivo`.', isError: true };
  const r = await opener.withdraw({ orgId: at.orgId, agentId: at.agentId, decisionId, why });
  if (r !== 'withdrawn') return { content: WITHDRAW_REFUSED[r], isError: true };
  return { content: 'Retirada: ya no está en Decisiones. Si todavía tienen que decidir algo, pídelo ahora con pedir_decision.', isError: false };
}

/** A decision as the agent reads it in the conversation: in its own message, or quoted by a person who asks about it. */
export function decisionLine(b: DecisionBrief | undefined, kind: 'mine' | 'quoted', question: string): string {
  if (!b) return kind === 'mine' ? `[Pedí decidir: «${question}».]` : `[Pregunta sobre la decisión «${question}».]`;
  const id = b.answer || b.closed ? '' : `id ${b.id}; `;
  if (b.toDo) {
    const state = b.answer
      ? b.answer.inWords
        ? `contestado por ${b.answer.by}: «${b.answer.note ?? ''}»`
        : `${b.answer.what === 'no' ? 'no lo hará' : 'hecho'}, según ${b.answer.by}${b.answer.note ? ` («${b.answer.note}»)` : ''}`
      : b.closed
        ? 'cerrado sin respuesta'
        : 'todavía pendiente';
    return kind === 'mine' ? `[Pedí a una persona: «${b.question}»; ${id}${state}.]` : `[Pregunta sobre lo que pediste: «${b.question}» (${id}${state}).]`;
  }
  const state = b.answer
    ? `respondida: ${b.answer.what}, por ${b.answer.by}${b.answer.note ? ` («${b.answer.note}»)` : ''}`
    : b.closed
      ? 'cerrada sin respuesta'
      : 'todavía sin responder';
  const choices = b.choices.length ? ` Opciones: ${b.choices.map((c) => `«${c}»`).join(', ')}; la primera es la recomendada.` : '';
  return kind === 'mine' ? `[Pedí decidir: «${b.question}»; ${id}${state}.]` : `[Pregunta sobre la decisión «${b.question}» (${id}${state}).${choices}]`;
}

/** The words of a decision's answer, as the agent reads what goes before them. */
export const answerLine = (p: DecisionQuotePart): string => `[Responde a la decisión «${p.question}»${p.chose ? `. Elige: «${p.chose}»` : ' con sus palabras'}:]`;

/** The decision ids a set of messages carries, to look them up once. */
export function decisionIds(parts: readonly MessagePart[][]): string[] {
  const ids = new Set<string>();
  for (const ps of parts) for (const p of ps) if (isDecisionPart(p) || isDecisionQuotePart(p)) ids.add(p.decisionId);
  return [...ids];
}

interface BriefRow {
  id: string;
  question: string;
  recommendation: string | null;
  options: { id: string; text: string }[] | null;
  recommended_option: string | null;
  answer: 'ok' | 'no' | 'nota' | null;
  answer_option: string | null;
  answered_by_name: string | null;
  answer_note: string | null;
  closed_at: string | null;
  to_do?: boolean | null;
}

/** A decision row as the agent reads it. Pure. */
export function briefOf(r: BriefRow): DecisionBrief {
  const options = r.options ?? [];
  const pick = options.find((o) => o.id === r.recommended_option);
  const choices = options.length ? [...(pick ? [pick.text] : []), ...options.filter((o) => o !== pick).map((o) => o.text)] : [r.recommendation || 'OK', 'No'];
  const chosen = r.answer_option ? options.find((o) => o.id === r.answer_option)?.text : null;
  // `nota`: the person answered with words, neither yes nor no; the words are the note, read whole.
  const what = r.answer === 'nota' ? 'con sus palabras, ni sí ni no' : (chosen ?? (r.answer === 'ok' ? (pick?.text ?? r.recommendation ?? 'OK') : 'no'));
  return {
    id: r.id,
    question: r.question,
    choices,
    answer: r.answer ? { what, by: r.answered_by_name ?? 'alguien', note: r.answer_note, ...(r.answer === 'nota' ? { inWords: true as const } : {}) } : null,
    closed: !!r.closed_at,
    ...(r.to_do ? { toDo: true as const, choices: [r.recommendation || DONE_LABEL] } : {}),
  };
}

/** The briefs over Supabase with the service role; the ids come from messages the engine already reads. */
export async function decisionBriefs(admin: Db, ids: string[]): Promise<Map<string, DecisionBrief>> {
  const { data, error } = await admin
    .from('decisions')
    .select('id, question, recommendation, options, recommended_option, answer, answer_option, answered_by_name, answer_note, closed_at, to_do')
    .in('id', ids.slice(0, 50));
  if (error) throw error;
  return new Map(rowsAs<BriefRow>()(data).map((r) => [r.id, briefOf(r)]));
}

/**
 * `withdraw` over Supabase with the service role. The row is claimed (closed) in one statement that checks the
 * organisation, the agent and that it still waits, so a person answering meanwhile either lands first (and it isn't
 * withdrawn) or is refused as closed; then `removeFile` takes its file out of the record. Should that fail, or find no
 * record, the row is opened again.
 */
export function decisionWithdrawer(
  admin: Db,
  removeFile: (a: { orgId: string; path: string; why: string }) => Promise<boolean>,
): DecisionOpener['withdraw'] {
  return async ({ orgId, agentId, decisionId, why }) => {
    if (!/^[0-9a-f-]{36}$/i.test(decisionId)) return 'not-found';
    const claimed = await admin
      .from('decisions')
      .update({ closed_at: new Date().toISOString() })
      .eq('id', decisionId)
      .eq('org_id', orgId)
      .eq('agent_id', agentId)
      .is('answer', null)
      .is('closed_at', null)
      .select('source_path')
      .maybeSingle();
    if (claimed.error) throw claimed.error;
    if (!claimed.data) {
      const { data, error } = await admin.from('decisions').select('org_id, agent_id, answer, closed_at').eq('id', decisionId).maybeSingle();
      if (error) throw error;
      if (!data || data.org_id !== orgId) return 'not-found';
      if (data.agent_id !== agentId) return 'not-yours';
      return data.answer ? 'answered' : 'closed';
    }
    const reopen = async () => {
      const { error } = await admin.from('decisions').update({ closed_at: null }).eq('id', decisionId);
      if (error) throw error;
    };
    let removed: boolean;
    try {
      removed = await removeFile({ orgId, path: claimed.data.source_path, why });
    } catch (e) {
      await reopen();
      throw e;
    }
    if (removed) return 'withdrawn';
    await reopen();
    return 'no-record';
  };
}
