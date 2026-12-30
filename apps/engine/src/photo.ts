// A chat agent's photo (docs/plans/ongoing/agent-photo.md, PR 2): the same
// `agentes/<slug>/foto.yaml` an agent on our runner keeps, written from a chat
// turn through two tools, as memory.ts writes its memory. A write is checked
// with the sync's own reader, committed signed with who the agent works for,
// and projected at once, so the person sees it on the agent's page as soon as
// the reply ends. Nothing outside Ghostaff changes: no approval card.

import { arrangeWidgets, blockTitle, sameRef, type WidgetSettings } from '@ghostaff/shared';
import {
  agentPhotoPath,
  answerProposal,
  applyWidgetChange,
  type BlockMove,
  type BlockRef,
  moveBlock,
  photoDayPath,
  photoDaysFormat,
  photoFormat,
  type ProposalAnswer,
  readPhoto,
  readWidgetSettings,
  type WidgetChange,
  widgetSettingsPath,
  writeWidgetSettings,
} from '@ghostaff/shared/record';
import { type Db, rowAs } from '@ghostaff/shared/services';
import { gitBlobSha } from './memory';
import type { PhotoDayRow, PhotoRow, RecordRepo } from './recordSync';
import { validDay } from './finance';
import { type AgentTools, step, ToolError, type ToolSpec, WORKING } from './tools';
import { log } from './log';
import { skippedLine, viewNote } from './unreadFiles';

export const PHOTO_VIEW = 'photo_view';
export const PHOTO_WRITE = 'photo_write';
export const PHOTO_DAY_VIEW = 'photo_day_view';
export const PHOTO_DAY_WRITE = 'photo_day_write';

export interface PhotoDeps {
  /** Writes the projection the app reads (`agent_photos`), as the sync does. */
  setPhoto(photo: PhotoRow): Promise<void>;
  /** Writes a day's panel where the app reads it (`agent_photo_days`), as the sync does. */
  setPhotoDay(day: PhotoDayRow): Promise<void>;
  /** Writes people's widget settings beside the photo (widget-look.md), with the blob of their file; null when there is none. */
  setSettings(agentId: string, settings: WidgetSettings, sha: string | null): Promise<void>;
  /** How a member signs, for the commit («Cuentas (por Ana)»). */
  memberName(orgId: string, userId: string): Promise<string | null>;
  /**
   * The chat message in which the agent wrote the proposal it has now, for the card's «Cómo surgió» (card-screen.md,
   * PR 4). Tied to the proposal's title, so a later one doesn't take it.
   */
  proposalFrom?(agentId: string, messageId: string): Promise<void>;
  now?: () => Date;
}

const SPECS: ToolSpec[] = [
  {
    name: PHOTO_VIEW,
    description: 'Lee tu foto tal y como está ahora en el registro: el fichero YAML entero, o que aún no tienes.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: PHOTO_WRITE,
    description:
      'Guarda tu foto entera: el fichero YAML completo, con `actualizado` y `bloques`, que sustituye al que haya. ' +
      'Léela antes con photo_view si ya tienes una. Si un bloque está mal escrito no se guarda nada y te digo cuál y por qué.',
    input_schema: {
      type: 'object',
      properties: { yaml: { type: 'string', description: 'El fichero entero, en YAML.' } },
      required: ['yaml'],
    },
  },
  {
    name: PHOTO_DAY_VIEW,
    description: 'Lee tu panel de un día tal y como está en el registro, o que ese día no tiene.',
    input_schema: { type: 'object', properties: { day: { type: 'string', description: 'El día, AAAA-MM-DD.' } }, required: ['day'] },
  },
  {
    name: PHOTO_DAY_WRITE,
    description:
      'Guarda tu panel de un día entero: el YAML completo, con `actualizado` y `bloques`, que sustituye al que hubiera de ese día. La gente pasa de un día a otro en tu ficha. ' +
      'Si un bloque está mal escrito no se guarda nada y te digo cuál y por qué.',
    input_schema: {
      type: 'object',
      properties: { day: { type: 'string', description: 'El día, AAAA-MM-DD; ninguno futuro.' }, yaml: { type: 'string', description: 'El fichero entero, en YAML.' } },
      required: ['day', 'yaml'],
    },
  },
];

const STEPS: Record<string, string> = { [PHOTO_VIEW]: 'Mirando su foto', [PHOTO_WRITE]: 'Guardando su foto', [PHOTO_DAY_VIEW]: 'Mirando su panel del día', [PHOTO_DAY_WRITE]: 'Guardando su panel del día' };

/** A failure the model hears, in words it can act on. */
class PhotoRefusal extends Error {}

/**
 * Writes an agent's photo on the record's head and projects it at once, as the sync would.
 * `next` makes the file from what is there now (null when there is none), so a write that loses
 * a race reads again. False when the record kept moving.
 */
async function commitPhoto(
  deps: PhotoDeps,
  repo: RecordRepo,
  ctx: { orgId: string; agentId: string; slug: string },
  next: (current: string | null) => string,
  message: string,
): Promise<boolean> {
  const path = agentPhotoPath(ctx.slug);
  for (let attempt = 0; attempt < 2; attempt++) {
    const head = await repo.head();
    const content = next(await repo.file(path, head.sha));
    const photo = readPhoto(content);
    if (await repo.commit(head, [{ path, content }], message)) {
      const now = deps.now?.() ?? new Date();
      await deps.setPhoto({
        orgId: ctx.orgId,
        agentId: ctx.agentId,
        blocks: photo.blocks,
        proposal: photo.proposal,
        archived: photo.archived,
        skipped: photo.skipped,
        sha: gitBlobSha(content),
        updatedAt: photo.updatedAt ?? now.toISOString(),
      });
      return true;
    }
  }
  return false;
}

/**
 * An agent's panel of one day (agent-photo.md, «Days»), checked with the sync's reader, committed and projected at
 * once. Throws ToolError, saying why, when it can't be saved whole.
 */
export async function savePhotoDay(
  deps: PhotoDeps,
  repo: RecordRepo,
  ctx: { orgId: string; agentId: string; agentName: string; slug: string; userId: string | null },
  day: string,
  yaml: string,
): Promise<string> {
  const now = deps.now?.() ?? new Date();
  if (!validDay(day)) throw new ToolError('`day` tiene que ser una fecha AAAA-MM-DD.');
  // A day ahead is allowed for: it may already be tomorrow where the person is.
  if (Date.parse(`${day}T00:00:00Z`) > now.getTime() + 86_400_000) throw new ToolError('No lo guardo: ese día aún no ha llegado.');
  const content = yaml.endsWith('\n') ? yaml : `${yaml}\n`;
  let read: ReturnType<typeof readPhoto>;
  try {
    read = readPhoto(content);
  } catch (e) {
    throw new ToolError(`No lo guardo: ${e instanceof Error ? e.message : String(e)}.`);
  }
  if (read.skipped.length) throw new ToolError(`No lo guardo, ${read.skipped.map((s) => skippedLine(s, 'el bloque')).join('; ')}. Corrígelo y vuelve a guardarlo entero.`);
  if (!read.blocks.length) throw new ToolError('No lo guardo: no tiene ningún bloque.');
  const who = ctx.userId ? await deps.memberName(ctx.orgId, ctx.userId).catch(() => null) : null;
  const path = photoDayPath(ctx.slug, day);
  for (let attempt = 0; attempt < 2; attempt++) {
    const head = await repo.head();
    const same = (await repo.file(path, head.sha)) === content;
    if (same || (await repo.commit(head, [{ path, content }], `foto: ${path} (${who ? `${ctx.agentName} (por ${who})` : ctx.agentName})`))) {
      await deps.setPhotoDay({ orgId: ctx.orgId, agentId: ctx.agentId, day, blocks: read.blocks, skipped: read.skipped, sha: gitBlobSha(content), updatedAt: read.updatedAt ?? now.toISOString() });
      const n = read.blocks.length;
      return `Guardado el panel del ${day}: ${n} bloque${n === 1 ? '' : 's'}. Ya se ve en tu ficha.`;
    }
  }
  throw new ToolError('El registro ha cambiado mientras guardaba; inténtalo otra vez.');
}

/** A person's answer that can't be applied, in Spanish, for the app to show. */
export class ProposalRefusal extends Error {}

/**
 * A person's «Añadir» or «Ahora no» to the block an agent proposes for its photo (agent-photo.md,
 * PR 3): the file's `propuesta` moved into `bloques`, or its title into `descartadas`, committed
 * signed with who answered, and projected at once. `title` is the proposal the person saw.
 */
export async function answerPhotoProposal(
  deps: PhotoDeps,
  repo: RecordRepo,
  ctx: { orgId: string; agentId: string; agentName: string; slug: string; userId: string },
  title: string,
  answer: ProposalAnswer,
): Promise<void> {
  const who = (await deps.memberName(ctx.orgId, ctx.userId).catch(() => null)) ?? 'alguien del equipo';
  const verb = answer === 'add' ? 'añade' : 'descarta';
  const next = (current: string | null) => {
    if (current === null) throw new ProposalRefusal('Este agente ya no tiene foto.');
    try {
      return answerProposal(current, title, answer);
    } catch (e) {
      throw new ProposalRefusal(`No se ha podido: ${e instanceof Error ? e.message : String(e)}.`);
    }
  };
  if (!(await commitPhoto(deps, repo, ctx, next, `foto: ${who} ${verb} «${title}» (${ctx.agentName})`))) {
    throw new ProposalRefusal('El registro ha cambiado mientras guardaba; inténtalo otra vez.');
  }
}

/** A person puts one of the agent's blocks away, or brings it back, from the app: signed and projected at once. */
export async function movePhotoBlock(
  deps: PhotoDeps,
  repo: RecordRepo,
  ctx: { orgId: string; agentId: string; agentName: string; slug: string; userId: string },
  ref: BlockRef,
  move: BlockMove,
): Promise<void> {
  const who = (await deps.memberName(ctx.orgId, ctx.userId).catch(() => null)) ?? 'alguien del equipo';
  const verb = move === 'archive' ? 'archiva' : 'recupera';
  const next = (current: string | null) => {
    if (current === null) throw new ProposalRefusal('Este agente ya no tiene widgets.');
    try {
      return moveBlock(current, ref, move);
    } catch (e) {
      throw new ProposalRefusal(`No se ha podido: ${e instanceof Error ? e.message : String(e)}.`);
    }
  };
  if (!(await commitPhoto(deps, repo, ctx, next, `foto: ${who} ${verb} «${ref.title}» (${ctx.agentName})`))) {
    throw new ProposalRefusal('El registro ha cambiado mientras guardaba; inténtalo otra vez.');
  }
}

/**
 * A person changes how an agent's widgets look or their order (widget-look.md): `foto-ajustes.yaml` rewritten from
 * the head, committed signed with who changed it, and projected at once. Only that file: the agent's photo is read,
 * never written. Throws ProposalRefusal, in Spanish, when the change can't be applied.
 */
export async function changeWidgets(
  deps: PhotoDeps,
  repo: RecordRepo,
  ctx: { orgId: string; agentId: string; agentName: string; slug: string; userId: string },
  change: WidgetChange,
): Promise<void> {
  const who = (await deps.memberName(ctx.orgId, ctx.userId).catch(() => null)) ?? 'alguien del equipo';
  const path = widgetSettingsPath(ctx.slug);
  for (let attempt = 0; attempt < 2; attempt++) {
    const head = await repo.head();
    const raw = await repo.file(agentPhotoPath(ctx.slug), head.sha);
    if (raw === null) throw new ProposalRefusal('Este agente ya no tiene widgets.');
    let photo: ReturnType<typeof readPhoto>;
    try {
      photo = readPhoto(raw);
    } catch (e) {
      throw new ProposalRefusal(`No se ha podido: ${e instanceof Error ? e.message : String(e)}.`);
    }
    const beforeRaw = await repo.file(path, head.sha);
    const before = readWidgetSettings(beforeRaw);
    let after: WidgetSettings;
    try {
      after = applyWidgetChange(before, change, photo.blocks, photo.archived);
    } catch (e) {
      throw new ProposalRefusal(`No se ha podido: ${e instanceof Error ? e.message : String(e)}.`);
    }
    const content = writeWidgetSettings(after);
    // The row first: a sync between the commit and the row would take this file for an agent's and put the old one back.
    await deps.setSettings(ctx.agentId, after, gitBlobSha(content));
    let committed: string | null = null;
    try {
      committed = await repo.commit(head, [{ path, content }], `foto: ${who} ${widgetVerb(change, photo.blocks, before)} (${ctx.agentName})`);
    } finally {
      // Not written: the row goes back to the file as it is, or the sync would write a change the person was told failed.
      if (!committed) await deps.setSettings(ctx.agentId, before, beforeRaw === null ? null : gitBlobSha(beforeRaw));
    }
    if (committed) return;
  }
  throw new ProposalRefusal('El registro ha cambiado mientras guardaba; inténtalo otra vez.');
}

/** What the commit says a person did: «cambia «TikTok»», «restablece «TikTok»», «ordena los widgets». */
function widgetVerb(change: WidgetChange, blocks: ReturnType<typeof readPhoto>['blocks'], before: WidgetSettings): string {
  if (change.op === 'order') return 'ordena los widgets';
  const name = arrangeWidgets(blocks, before).find((w) => sameRef(w.ref, change.ref))?.name ?? change.ref.title;
  return `${change.op === 'reset' ? 'restablece' : 'cambia'} «${name}»`;
}

/** What a chat agent with a photo reads in its system prompt. */
export function photoLines(): string[] {
  return [
    `Tienes una foto: lo que la gente ve de ti en tu ficha de Ghostaff, bloques que eliges tú y Ghostaff dibuja. Léela con ${PHOTO_VIEW} y guárdala con ${PHOTO_WRITE}.`,
    ...photoFormat(),
    ...photoDaysFormat(),
    `Ese panel lo lees con ${PHOTO_DAY_VIEW} y lo guardas con ${PHOTO_DAY_WRITE}.`,
    'Si aún no tienes foto, no te la hagas por tu cuenta: cuando venga a cuento (al empezar a trabajar con alguien, o al hablar de cómo va tu trabajo), ' +
      'guárdala con `bloques: []` y, en `propuesta`, lo primero que mostrarías. Si te piden un bloque (un widget, un gráfico) en la conversación, o cambiar uno que tienes, hazlo directamente en `bloques`; si no tienes el dato, dilo.',
  ];
}

/** The photo tools of one agent of one organisation, whose record is `repo`. `userId` is who it works for in this turn. */
export function photoTools(
  deps: PhotoDeps,
  repo: RecordRepo,
  ctx: { orgId: string; agentId: string; agentName: string; slug: string; userId: string | null },
): AgentTools {
  const path = agentPhotoPath(ctx.slug);

  const write = async (yaml: string): Promise<string> => {
    const content = yaml.endsWith('\n') ? yaml : `${yaml}\n`;
    let photo: ReturnType<typeof readPhoto>;
    try {
      photo = readPhoto(content);
    } catch (e) {
      throw new PhotoRefusal(`No la guardo: ${e instanceof Error ? e.message : String(e)}.`);
    }
    if (photo.skipped.length) {
      throw new PhotoRefusal(`No la guardo, ${photo.skipped.map((s) => skippedLine(s, 'el bloque')).join('; ')}. Corrígelo y vuelve a guardarla entera.`);
    }
    if (!photo.blocks.length && !photo.proposal) throw new PhotoRefusal('No la guardo: no tiene ningún bloque ni propuesta.');
    const who = ctx.userId ? await deps.memberName(ctx.orgId, ctx.userId).catch(() => null) : null;
    const by = who ? `${ctx.agentName} (por ${who})` : ctx.agentName;
    // It writes the whole file: what people put away must still be in it, or an archived block would be lost.
    const keepsArchived = (current: string | null) => {
      let before: ReturnType<typeof readPhoto> | null = null;
      try {
        before = current === null ? null : readPhoto(current);
      } catch {
        // A file that could not be read has nothing to keep; this write repairs it.
      }
      const kept = new Set([...photo.archived, ...photo.blocks].map((b) => blockTitle(b)));
      const lost = before?.archived.find((b) => !kept.has(blockTitle(b)));
      if (lost) throw new PhotoRefusal(`No la guardo: falta «${blockTitle(lost)}» en \`archivados\`. Léela otra vez con ${PHOTO_VIEW} y déjalos como están.`);
      return content;
    };
    if (!(await commitPhoto(deps, repo, ctx, keepsArchived, `foto: ${path} (${by})`))) {
      throw new PhotoRefusal('El registro ha cambiado mientras guardaba; inténtalo otra vez.');
    }
    const n = photo.blocks.length;
    return `Guardada: ${n} bloque${n === 1 ? '' : 's'}${photo.proposal ? ` y tu propuesta «${photo.proposal.title}», que ya ven para responderte` : ''}. Ya se ve en tu ficha.`;
  };

  const run = async (name: string, input: Record<string, unknown>): Promise<string> => {
    if (name === PHOTO_VIEW) {
      const head = await repo.head();
      const file = await repo.file(path, head.sha);
      if (file === null) return `Aún no tienes foto (\`${path}\`).`;
      const settingsPath = widgetSettingsPath(ctx.slug);
      const settings = await repo.file(settingsPath, head.sha);
      const people = settings === null ? '' : `\n\nLo que el equipo ha cambiado de tus widgets, \`${settingsPath}\` (solo lo lees):\n\n${settings}`;
      return `\`${path}\`:\n\n${file}${viewNote(() => readPhoto(file), 'el bloque')}${people}`;
    }
    if (name === PHOTO_DAY_VIEW) {
      if (typeof input.day !== 'string' || !validDay(input.day)) throw new PhotoRefusal('`day` tiene que ser una fecha AAAA-MM-DD.');
      const at = photoDayPath(ctx.slug, input.day);
      const file = await repo.file(at, (await repo.head()).sha);
      return file === null ? `No tienes panel del ${input.day}.` : `\`${at}\`:\n\n${file}${viewNote(() => readPhoto(file), 'el bloque')}`;
    }
    if (typeof input.yaml !== 'string' || !input.yaml.trim()) throw new PhotoRefusal('Falta `yaml`, el fichero entero como texto.');
    if (name === PHOTO_DAY_WRITE) return savePhotoDay(deps, repo, ctx, String(input.day), input.yaml);
    return write(input.yaml);
  };

  return {
    specs: SPECS,
    accounts: [],
    stepFor: (name) => step(STEPS[name] ?? WORKING.text, 'files'),
    // Only Ghostaff changes: no approval card (as the memory, agent-memory.md).
    writes: (name) => !(name in STEPS),
    actionFor: (name) => STEPS[name] ?? name,
    async run(name, input) {
      if (!(name in STEPS)) return { content: `No existe la herramienta ${name}.`, isError: true };
      if (typeof input !== 'object' || input === null || Array.isArray(input)) return { content: 'La entrada de la herramienta tiene que ser un objeto.', isError: true };
      try {
        return { content: await run(name, input as Record<string, unknown>), isError: false };
      } catch (e) {
        if (e instanceof PhotoRefusal || e instanceof ToolError) return { content: e.message, isError: true };
        log.error('engine.photo.tool.failed', { tool: name, error: e });
        return { content: 'No he podido guardar la foto ahora. Dilo tal cual y no digas que está guardada.', isError: true };
      }
    },
  };
}

/**
 * `proposalFrom` over Supabase with the service role: the message, and the title of the proposal it is the origin of.
 * A proposal that already has an origin keeps it.
 */
export async function markProposalOrigin(admin: Db, agentId: string, messageId: string): Promise<void> {
  const { data, error } = await admin
    .from('agent_photos')
    .select('proposal, proposal_origin_title')
    .eq('agent_id', agentId)
    .maybeSingle();
  if (error) throw error;
  const photo = rowAs<{ proposal: { title?: string } | null; proposal_origin_title: string | null }>()(data);
  const title = photo?.proposal?.title;
  // A photo saved again with the same proposal keeps where the proposal started.
  if (!title || photo?.proposal_origin_title === title) return;
  const { error: e2 } = await admin
    .from('agent_photos')
    .update({ proposal_origin_message: messageId, proposal_origin_title: title })
    .eq('agent_id', agentId)
    .eq('proposal->>title', title);
  if (e2) throw e2;
}
