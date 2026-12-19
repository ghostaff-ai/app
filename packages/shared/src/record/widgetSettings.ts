import { Document, isMap as isYamlMap, isSeq, parse } from 'yaml';
import { type Block, BLOCK_LIMITS, type BlockRef, blockTitle, isBlockKind } from '../blocks';
import {
  arrangeWidgets,
  type BlockLook,
  chartsFor,
  MAX_PINNED,
  sameRef,
  sizesFor,
  WIDGET_CHARTS,
  WIDGET_COLORS,
  WIDGET_SIZES,
  WIDGET_STYLES,
  type WidgetEntry,
  type WidgetSettings,
} from '../widgets';
import { kindOfTipo, lookKeys, readLookKeys, TIPOS } from './look';

// People's changes to an agent's widgets (widget-look.md, «The files»): `agentes/<slug>/foto-ajustes.yaml`, beside
// its photo, written only by Ghostaff for whoever changed them, and read by the agent. Pure, no I/O.

export const WIDGET_SETTINGS_FILE = 'foto-ajustes.yaml';

export const widgetSettingsPath = (slug: string) => `agentes/${slug}/${WIDGET_SETTINGS_FILE}`;

type Map = Record<string, unknown>;

const isMap = (v: unknown): v is Map => !!v && typeof v === 'object' && !Array.isArray(v);

/** `{ tipo, titulo }`, or null. */
function readRef(v: unknown): BlockRef | null {
  if (!isMap(v)) return null;
  const kind = kindOfTipo(v.tipo);
  return kind && typeof v.titulo === 'string' && v.titulo.trim() ? { kind, title: v.titulo } : null;
}

/**
 * The file as Ghostaff wrote it, or nothing. Lenient: Ghostaff wrote it, so an entry it can't read (a hand edit) is
 * dropped rather than failing the photo, and a file that isn't YAML is no settings.
 */
export function readWidgetSettings(raw: string | null): WidgetSettings {
  let data: unknown;
  try {
    data = raw === null ? null : parse(raw);
  } catch {
    return { order: [], widgets: [] };
  }
  if (!isMap(data)) return { order: [], widgets: [] };
  const order = (Array.isArray(data.orden) ? data.orden : []).map(readRef).filter((r): r is BlockRef => r !== null);
  const widgets: WidgetEntry[] = [];
  for (const v of Array.isArray(data.widgets) ? data.widgets : []) {
    const ref = readRef(v);
    if (!ref || !isMap(v)) continue;
    try {
      const entry: WidgetEntry = { ...ref, ...readLookKeys(v, ref.kind, 'widgets') };
      if (typeof v.nombre === 'string' && v.nombre.trim()) entry.name = v.nombre.trim();
      widgets.push(entry);
    } catch {
      // A value Ghostaff never writes: the rest of the file still stands.
    }
  }
  return { order, widgets };
}

const HEADER = ' Lo que el equipo ha cambiado de estos widgets desde Ghostaff. Lo escribe Ghostaff: no lo cambies a mano.';

/** The file for these settings, as Ghostaff writes it. */
export function writeWidgetSettings(s: WidgetSettings): string {
  const ref = (r: BlockRef) => ({ tipo: TIPOS[r.kind], titulo: r.title });
  const doc = new Document({
    orden: s.order.map(ref),
    widgets: s.widgets.map((e) => ({ ...ref(e), ...(e.name ? { nombre: e.name } : {}), ...lookKeys(e) })),
  });
  doc.commentBefore = HEADER;
  for (const key of ['orden', 'widgets']) {
    const seq = doc.get(key, true);
    if (isSeq(seq)) for (const item of seq.items) if (isYamlMap(item)) item.flow = true;
  }
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

/** What a person sets on one widget: any look key, and its title (`name`; empty gives back the agent's). */
export interface WidgetPatch extends BlockLook {
  name?: string;
}

/** A person's change to an agent's widgets, from the app. */
export type WidgetChange = { op: 'look'; ref: BlockRef; patch: WidgetPatch } | { op: 'reset'; ref: BlockRef } | { op: 'order'; order: BlockRef[] };

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

function changeRef(v: unknown): BlockRef {
  if (!isMap(v) || typeof v.title !== 'string' || !v.title.trim() || !isBlockKind(v.kind)) throw new Error('a ref needs a title and a kind');
  return { title: v.title, kind: v.kind };
}

/** A change as the app sends it (`POST /agents/:id/photo/settings`), or why not, in English for the API's 400. */
export function readWidgetChange(body: unknown): WidgetChange {
  if (!isMap(body)) throw new Error('the body must be an object');
  if (body.op === 'order') {
    if (!Array.isArray(body.order) || body.order.length > 50) throw new Error('order must be a list of refs');
    return { op: 'order', order: body.order.map(changeRef) };
  }
  if (body.op === 'reset') return { op: 'reset', ref: changeRef(body.ref) };
  if (body.op !== 'look') throw new Error('op must be look, reset or order');
  const p = body.patch;
  if (!isMap(p)) throw new Error('patch must be an object');
  const patch: WidgetPatch = {};
  if (p.size !== undefined) {
    if (!oneOf(WIDGET_SIZES, p.size)) throw new Error('bad size');
    patch.size = p.size;
  }
  if (p.style !== undefined) {
    if (!oneOf(WIDGET_STYLES, p.style)) throw new Error('bad style');
    patch.style = p.style;
  }
  if (p.color !== undefined) {
    if (!oneOf(WIDGET_COLORS, p.color)) throw new Error('bad color');
    patch.color = p.color;
  }
  if (p.chart !== undefined) {
    if (!oneOf(WIDGET_CHARTS, p.chart)) throw new Error('bad chart');
    patch.chart = p.chart;
  }
  if (p.pinned !== undefined) {
    if (typeof p.pinned !== 'boolean') throw new Error('pinned must be a boolean');
    patch.pinned = p.pinned;
  }
  if (p.name !== undefined) {
    if (typeof p.name !== 'string' || p.name.length > BLOCK_LIMITS.text) throw new Error(`name must be text of ${BLOCK_LIMITS.text} characters at most`);
    patch.name = p.name;
  }
  return { op: 'look', ref: changeRef(body.ref), patch };
}

/**
 * The settings with a person's change applied, for the agent's `blocks` (and `archived`, whose entries are kept so a
 * widget brought back looks as it did). Entries of blocks that are gone are dropped. Throws, saying why, in Spanish.
 */
export function applyWidgetChange(s: WidgetSettings, change: WidgetChange, blocks: Block[], archived: Block[]): WidgetSettings {
  const refOf = (b: Block): BlockRef => ({ title: blockTitle(b), kind: b.kind });
  const shown = (r: BlockRef) => blocks.some((b) => sameRef(refOf(b), r));
  const kept = (r: BlockRef) => shown(r) || archived.some((b) => sameRef(refOf(b), r));
  let order = s.order;
  let widgets = s.widgets;
  if (change.op === 'order') {
    order = [];
    for (const r of change.order) {
      const b = blocks.find((x) => sameRef(refOf(x), r));
      if (b && !order.some((o) => sameRef(o, r))) order.push(refOf(b));
    }
  } else {
    const block = blocks.find((b) => sameRef(refOf(b), change.ref));
    if (!block) throw new Error(`«${change.ref.title}» ya no está entre los widgets`);
    const ref = refOf(block);
    const rest = widgets.filter((e) => !sameRef(e, ref));
    if (change.op === 'reset') widgets = rest;
    else {
      const { patch } = change;
      const now = arrangeWidgets(blocks, s).find((w) => sameRef(w.ref, ref))!;
      if (patch.chart && !chartsFor(ref.kind).includes(patch.chart)) throw new Error(`«${now.name}» no se puede ver así: sus datos no dan para ese gráfico`);
      if (patch.size && !sizesFor(ref.kind, patch.chart ?? now.chart).includes(patch.size)) throw new Error(`«${now.name}» no cabe en ese tamaño con ese gráfico`);
      if (patch.pinned && !now.pinned && arrangeWidgets(blocks, s).filter((w) => w.pinned).length >= MAX_PINNED) {
        throw new Error(`ya hay ${MAX_PINNED} widgets fijados: quita uno antes`);
      }
      const entry: WidgetEntry = { ...(widgets.find((e) => sameRef(e, ref)) ?? {}), ...patch, ...ref };
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name || name === ref.title) delete entry.name;
        else entry.name = name;
      }
      widgets = [...rest, entry];
    }
  }
  return { order: order.filter(shown), widgets: widgets.filter(kept) };
}
