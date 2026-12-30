import { isMap as isYamlMap, isNode, isSeq, parse, parseDocument, stringify } from 'yaml';
import { type Block, BLOCK_LIMITS, type BlockRef, blockTitle } from '../blocks';
import { PHOTO_LIMITS, type PhotoProposal, type SkippedBlock } from '../photo';
import { blockTypesFormat, optText, readBlock, readBlocks } from './blocks';
import { aspectoFormat } from './look';
import { WIDGET_SETTINGS_FILE } from './widgetSettings';

// An agent's photo as a file of its record, `agentes/<slug>/foto.yaml`
// (docs/plans/ongoing/agent-photo.md, «The file»): Spanish keys, the way the
// agent writes it, read into the app's blocks. A block the app doesn't draw,
// or one that breaks a limit, is skipped and named; the others still show.
// Pure, no I/O, so the sync and the tests share it.

export const AGENT_PHOTO_FILE = 'foto.yaml';

export const agentPhotoPath = (slug: string) => `agentes/${slug}/${AGENT_PHOTO_FILE}`;

/** Where an agent keeps its panel of each day, `agentes/<slug>/dias/AAAA-MM-DD.yaml`: the same format, only `bloques`. */
const PHOTO_DAYS_DIR = 'dias';

export const photoDayPath = (slug: string, day: string) => `agentes/${slug}/${PHOTO_DAYS_DIR}/${day}.yaml`;

/** The agent and the day of a file inside `agentes/`, or null when it isn't a day's panel. */
export function photoDayOf(pathInAgents: string): { slug: string; day: string } | null {
  const m = /^([^/]+)\/dias\/(\d{4}-\d{2}-\d{2})\.yaml$/.exec(pathInAgents);
  if (!m) return null;
  const at = new Date(`${m[2]}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === m[2] ? { slug: m[1]!, day: m[2]! } : null;
}

export interface ReadPhoto {
  blocks: Block[];
  /** `propuesta`, the block waiting for a person's answer, when it can be drawn. */
  proposal: PhotoProposal | null;
  /** `descartadas`: the titles people turned down, which the agent doesn't propose again. */
  declined: string[];
  /** `archivados`: the blocks people put away, kept whole so they can come back. */
  archived: Block[];
  /** Blocks it could not draw; a proposal it could not draw has index -1. */
  skipped: SkippedBlock[];
  /** `actualizado`, as an ISO instant, when the file says it. */
  updatedAt: string | null;
}

type Map = Record<string, unknown>;

const isMap = (v: unknown): v is Map => !!v && typeof v === 'object' && !Array.isArray(v);

const sameTitle = (a: string, b: string) => a.trim().toLocaleLowerCase('es') === b.trim().toLocaleLowerCase('es');

const bytesOf = (s: string) => new TextEncoder().encode(s).length;

const TOO_BIG = `el fichero pasa de ${PHOTO_LIMITS.fileBytes / 1000} KB`;

/** The file as a person's change leaves it. Lines stay as long as the agent wrote them: wrapped, a list of numbers takes half as much again. */
const written = (doc: ReturnType<typeof parseDocument>) => doc.toString({ lineWidth: 0, flowCollectionPadding: false });

/** `propuesta`: one block and why, or why it can't be shown. */
function readProposal(p: unknown, blocks: Block[], declined: string[], archived: Block[]): PhotoProposal {
  if (!isMap(p)) throw new Error('debe ser un mapa con motivo y bloque');
  const block = readBlock(p.bloque);
  const title = blockTitle(block);
  if (declined.some((d) => sameTitle(d, title))) throw new Error(`«${title}» ya lo descartaron`);
  if (archived.some((b) => sameTitle(blockTitle(b), title))) throw new Error(`«${title}» lo archivaron`);
  if (blocks.some((b) => sameTitle(blockTitle(b), title))) throw new Error(`ya hay un bloque «${title}»`);
  if (blocks.length >= PHOTO_LIMITS.blocks) throw new Error(`la foto ya tiene ${PHOTO_LIMITS.blocks} bloques`);
  return { title, why: optText(p.motivo, 'motivo'), block };
}

/**
 * Reads an agent's photo. Throws, saying why, only when the whole file can't be read (not YAML,
 * too big, no `bloques`): the sync then keeps the last good photo. A bad block is skipped and named.
 */
export function readPhoto(raw: string): ReadPhoto {
  if (bytesOf(raw) > PHOTO_LIMITS.fileBytes) throw new Error(TOO_BIG);
  let data: unknown;
  try {
    data = parse(raw);
  } catch (e) {
    throw new Error(`no es YAML válido: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
  }
  if (!isMap(data)) throw new Error('el fichero debe ser un mapa con bloques');
  if (!Array.isArray(data.bloques)) throw new Error('falta la lista bloques');
  let updatedAt: string | null = null;
  if (data.actualizado instanceof Date) updatedAt = data.actualizado.toISOString();
  else if (typeof data.actualizado === 'string' && !Number.isNaN(Date.parse(data.actualizado))) updatedAt = new Date(data.actualizado).toISOString();

  const { blocks, skipped } = readBlocks(data.bloques, PHOTO_LIMITS.blocks);
  // One put away that can't be drawn is simply not offered back: nobody is looking at it.
  const archived = Array.isArray(data.archivados) ? readBlocks(data.archivados, PHOTO_LIMITS.archived).blocks : [];
  const declined = Array.isArray(data.descartadas) ? data.descartadas.filter((d): d is string => typeof d === 'string') : [];
  let proposal: PhotoProposal | null = null;
  if (data.propuesta !== undefined && data.propuesta !== null) {
    try {
      proposal = readProposal(data.propuesta, blocks, declined, archived);
    } catch (e) {
      skipped.push({ index: -1, reason: `la propuesta: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  return { blocks, proposal, declined, archived, skipped, updatedAt };
}

/** A day's panel as its file, from blocks Ghostaff worked out itself. Every text in quotes, so an hour or a date stays text. */
export const writePhotoDay = (bloques: Record<string, unknown>[]): string => stringify({ bloques }, { lineWidth: 0, defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN' });

/** When an agent keeps a panel per day, for any agent. Spanish, as every prompt the agents read. */
export function photoDaysFormat(): string[] {
  return [
    'Además de tu foto puedes tener un panel por día, si tu trabajo se mira día a día (la caja, las visitas, la salud): la gente pasa de un día a otro en tu ficha, encima de tu foto. ' +
      'Cada día lleva `actualizado` y `bloques`, con los mismos tipos. Usa los mismos títulos todos los días y pon solo lo de ese día; lo que no depende del día va en tu foto. Empiézalo solo si te lo piden o lo aceptan.',
  ];
}

/** How a photo is written, for any agent: its format and its blocks. Spanish, as every prompt the agents read. */
export function photoFormat(): string[] {
  return [
    'Formato (YAML): `actualizado` (fecha y hora) y `bloques`, una lista. Tipos:',
    ...blockTypesFormat(),
    `Hasta ${PHOTO_LIMITS.blocks} bloques.`,
    'Nunca inventes una cifra: si no la tienes, no la pongas. Cambia qué bloques hay solo cuando te lo pidan o lo hayan aceptado.',
    'En `archivados` están los bloques que una persona ha archivado desde la app: déjalos como están, no los actualices ni los vuelvas a poner o a proponer. Si te piden recuperar uno, pásalo a `bloques`.',
    ...aspectoFormat(),
    `Lo que el equipo cambia de tus widgets desde la app (título, aspecto, orden) lo guarda Ghostaff en \`${WIDGET_SETTINGS_FILE}\`, junto a tu foto: léelo para saber qué prefieren, pero no lo escribas nunca (Ghostaff deshace cualquier cambio tuyo). Manda sobre tu \`aspecto\`. No cambies el título de un bloque que aparezca ahí: perdería lo que eligieron.`,
    ...proposalFormat(),
  ];
}

/**
 * How an agent proposes a block (agent-photo.md, PR 3): it writes it, with its real data, as the
 * file's `propuesta`, and the people who work with it see it drawn, in Decisiones and on its page,
 * with «Añadir» and «Ahora no». Ghostaff moves it into `bloques`, or its title into `descartadas`.
 */
export function proposalFormat(): string[] {
  return [
    `Para proponer un bloque nuevo, no lo pongas en \`bloques\`: escríbelo en \`propuesta\`, con \`motivo\` (una frase de ${BLOCK_LIMITS.text} caracteres como mucho: por qué le serviría a quien trabaja contigo) y \`bloque\` (el bloque entero, con datos reales). ` +
      'La gente lo ve dibujado, en Decisiones y en tu ficha, y responde «Añadir» o «Ahora no». Ghostaff lo pasa a `bloques`, o apunta su título en `descartadas`; no toques tú ninguna de las dos cosas.',
    'El título del bloque se lee solo, sin la conversación: di qué se ve y de qué («Pedidos pendientes de cobro», no «Lo que espera»). El motivo dice en una frase para qué le sirve a quien lo vea. ' +
      'Una propuesta cada vez: mientras haya una, no propongas otra. Nunca propongas lo que está en `descartadas` ni un título que ya tengas.',
    'Propón cuando veas algo que merezca seguirse de cerca con lo que te dan tus conexiones, no por proponer. Si el tipo que haría falta no existe (un embudo, un calendario), propón el más cercano y dilo en el motivo.',
  ];
}

/** A proposal's answer, written into the file: `propuesta` into `bloques`, or its title into `descartadas`. */
export type ProposalAnswer = 'add' | 'decline';

/**
 * Applies a person's answer to the file's proposal, keeping the rest of the file as the agent wrote
 * it. `title` is the proposal the person saw: a file whose proposal has changed since refuses, so
 * an answer never lands on a block nobody saw. Throws, saying why, in Spanish.
 */
export function answerProposal(raw: string, title: string, answer: ProposalAnswer): string {
  const read = readPhoto(raw);
  if (!read.proposal) throw new Error('ya no hay ninguna propuesta');
  if (!sameTitle(read.proposal.title, title)) throw new Error(`la propuesta ha cambiado: ahora es «${read.proposal.title}»`);
  const doc = parseDocument(raw);
  if (answer === 'add') {
    const block = doc.get('propuesta', true);
    const bloque = isYamlMap(block) ? block.get('bloque', true) : null;
    const list = doc.get('bloques', true);
    if (!isSeq(list) || !bloque) throw new Error('el fichero no tiene la forma esperada');
    list.flow = false;
    list.items.push(bloque);
  } else {
    const list = doc.get('descartadas', true);
    if (isSeq(list)) {
      list.items.push(doc.createNode(read.proposal.title));
      while (list.items.length > PHOTO_LIMITS.declined) list.items.shift();
    } else doc.set('descartadas', [read.proposal.title]);
  }
  doc.delete('propuesta');
  return written(doc);
}

/** What a person does with a block from the app: puts it away, or brings it back. */
export type BlockMove = 'archive' | 'restore';

export type { BlockRef } from '../blocks';

/**
 * Moves one block between `bloques` and `archivados`, whole, keeping the rest of the file as the agent wrote
 * it. Throws, saying why, in Spanish.
 */
export function moveBlock(raw: string, ref: BlockRef, move: BlockMove): string {
  const read = readPhoto(raw);
  const doc = parseDocument(raw);
  const [from, to] = move === 'archive' ? ['bloques', 'archivados'] : ['archivados', 'bloques'];
  const source = doc.get(from, true);
  const at = isSeq(source)
    ? source.items.findIndex((item) => {
        try {
          const b = readBlock(isNode(item) ? item.toJS(doc) : item);
          return b.kind === ref.kind && sameTitle(blockTitle(b), ref.title);
        } catch {
          return false; // a block that can't be drawn was never on screen to touch
        }
      })
    : -1;
  if (!isSeq(source) || at < 0) throw new Error(`«${ref.title}» ya no está ahí`);
  if (move === 'restore' && read.blocks.length + read.skipped.filter((s) => s.index >= 0).length >= PHOTO_LIMITS.blocks) {
    throw new Error(`ya hay ${PHOTO_LIMITS.blocks} widgets, el máximo: archiva otro antes`);
  }
  const [block] = source.items.splice(at, 1);
  if (!isSeq(doc.get(to, true))) doc.set(to, doc.createNode([]));
  const target = doc.get(to, true);
  if (!isSeq(target)) throw new Error('el fichero no tiene la forma esperada');
  target.flow = false;
  target.items.push(block);
  if (move === 'archive') {
    while (target.items.length > PHOTO_LIMITS.archived) target.items.shift();
    while (target.items.length > 1 && bytesOf(written(doc)) > PHOTO_LIMITS.bytesWithArchived) target.items.shift();
  }
  const out = written(doc);
  if (bytesOf(out) > PHOTO_LIMITS.fileBytes) throw new Error(TOO_BIG);
  return out;
}

/**
 * What an agent on our runner is told about its photo: where it is, how it is written, and what to
 * do when it has none (agent-photo.md, decision 5).
 */
export function photoGuide(slug: string): string {
  const path = agentPhotoPath(slug);
  return [
    `Tu foto: \`${path}\` en el registro. Es lo que la gente ve de ti en tu ficha de Ghostaff: bloques que eliges tú y Ghostaff dibuja. Solo tú la escribes.`,
    ...photoFormat(),
    ...photoDaysFormat(),
    `El panel de cada día va en \`${photoDayPath(slug, 'AAAA-MM-DD')}\`.`,
    'Un bloque mal escrito no se ve; el resto sí. Actualiza sus datos en cada ejecución con lo que te dan tus conexiones.',
    'Si aún no tienes foto (el fichero no existe), no te la hagas por tu cuenta: créala con `bloques: []` y, en `propuesta`, lo primero que mostrarías en ella. Cuando la acepten o la descarten, propón la siguiente.',
    'Si te piden en el chat un widget, un gráfico o un bloque nuevo, o cambiar uno que ya tienes, hazlo directamente en `bloques` en esa misma ejecución y dilo en una frase. Si no tienes el dato, dilo y no inventes nada.',
  ].join('\n');
}
