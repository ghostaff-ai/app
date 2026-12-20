import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import type { Block, FigureBlock, SeriesBlock } from '../src/blocks';
import { readBlock } from '../src/record/blocks';
import { photoFormat, readPhoto } from '../src/record/photo';
import { applyWidgetChange, readWidgetChange, readWidgetSettings, writeWidgetSettings } from '../src/record/widgetSettings';
import type { WidgetSettings } from '../src/widgets';

// A widget's look in the record (widget-look.md): the agent's `aspecto`, and people's `foto-ajustes.yaml`.

const one = (y: string) => readBlock(parse(y));
const figure = (title: string, look?: FigureBlock['look']): FigureBlock => ({ kind: 'figure', title, value: 1, unit: null, change: null, period: null, ...(look ? { look } : {}) });
const series = (title: string): SeriesBlock => ({ kind: 'series', title, unit: null, shape: 'lines', points: [['a', 1]] });
const none: WidgetSettings = { order: [], widgets: [] };

describe('aspecto', () => {
  it('reads it into the block, in the app’s words', () => {
    const b = one('{ tipo: meta, titulo: Descargas, objetivo: 3000, fecha: 2026-03-31, serie: [[2026-03-01, 0]], aspecto: { tamano: grande, estilo: color, color: violeta, grafico: anillo, fijado: true } }');
    expect(b.look).toEqual({ size: 'large', style: 'fill', color: 'violet', chart: 'ring', pinned: true });
  });

  it('leaves a block without one as it was', () => {
    expect(one('{ tipo: cifra, titulo: TikTok, valor: 12840 }')).not.toHaveProperty('look');
  });

  it('refuses a value it does not know, a chart the kind cannot draw and a size that chart cannot take, saying which', () => {
    expect(() => one('{ tipo: cifra, titulo: T, valor: 1, aspecto: { color: naranja } }')).toThrow('aspecto.color debe ser violeta, azul, turquesa, rosa, celeste, tinta');
    expect(() => one('{ tipo: cifra, titulo: T, valor: 1, aspecto: { grafico: anillo } }')).toThrow('aspecto.grafico de cifra debe ser cifra');
    expect(() => one('{ tipo: tabla, titulo: T, columnas: [a], filas: [[b]], aspecto: { tamano: pequeno } }')).toThrow('aspecto.tamano de tabla debe ser mediano, grande');
    expect(() => one('{ tipo: serie, titulo: T, puntos: [[a, 1]], aspecto: { grafico: area, tamano: pequeno } }')).toThrow('aspecto.tamano de serie en area debe ser mediano, grande');
  });

  it('skips a photo block with a wrong aspecto and names it, as any other mistake', () => {
    const photo = readPhoto('bloques:\n  - { tipo: cifra, titulo: T, valor: 1, aspecto: { estilo: neon } }\n');
    expect(photo.blocks).toEqual([]);
    expect(photo.skipped[0]!.reason).toContain('aspecto.estilo');
  });

  it('is in every agent’s format, with the file people change', () => {
    const format = photoFormat().join('\n');
    expect(format).toContain('`aspecto`');
    expect(format).toContain('foto-ajustes.yaml');
  });
});

describe('foto-ajustes.yaml', () => {
  const settings: WidgetSettings = {
    order: [{ kind: 'goal', title: 'Descargas en marzo' }, { kind: 'figure', title: 'Seguidores TikTok' }],
    widgets: [{ kind: 'figure', title: 'Seguidores TikTok', name: 'TikTok', style: 'fill', color: 'pink', size: 'small', pinned: false }],
  };

  it('writes it in Spanish with its header, and reads back what it wrote', () => {
    const file = writeWidgetSettings(settings);
    expect(file).toMatch(/^# Lo que el equipo ha cambiado/);
    expect(file).toContain('{tipo: cifra, titulo: Seguidores TikTok, nombre: TikTok, tamano: pequeno, estilo: color, color: rosa, fijado: false}');
    expect(readWidgetSettings(file)).toEqual(settings);
  });

  it('drops what it cannot read rather than failing, and is empty for no file or no YAML', () => {
    expect(readWidgetSettings(null)).toEqual(none);
    expect(readWidgetSettings('{ nope')).toEqual(none);
    expect(readWidgetSettings('orden: [{tipo: nada, titulo: X}]\nwidgets: [{tipo: cifra, titulo: T, color: naranja}, {tipo: cifra, titulo: U, color: rosa}]')).toEqual({
      order: [],
      widgets: [{ kind: 'figure', title: 'U', color: 'pink' }],
    });
  });
});

describe('a person’s change', () => {
  const blocks: Block[] = [figure('A'), figure('B'), series('C')];

  it('sets look keys and a title on one widget, keeping what was set before', () => {
    let s = applyWidgetChange(none, { op: 'look', ref: { kind: 'figure', title: 'A' }, patch: { color: 'teal' } }, blocks, []);
    s = applyWidgetChange(s, { op: 'look', ref: { kind: 'figure', title: 'a' }, patch: { style: 'fill', name: ' Seguidores ' } }, blocks, []);
    expect(s.widgets).toEqual([{ kind: 'figure', title: 'A', color: 'teal', style: 'fill', name: 'Seguidores' }]);
  });

  it('gives back the agent’s title for an empty name or the same one', () => {
    const s = applyWidgetChange({ order: [], widgets: [{ kind: 'figure', title: 'A', name: 'X' }] }, { op: 'look', ref: { kind: 'figure', title: 'A' }, patch: { name: '' } }, blocks, []);
    expect(s.widgets).toEqual([{ kind: 'figure', title: 'A' }]);
  });

  it('refuses a chart or size the widget cannot take, a widget that is gone and a pin past the most', () => {
    const ref = { kind: 'series' as const, title: 'C' };
    expect(() => applyWidgetChange(none, { op: 'look', ref, patch: { chart: 'ring' } }, blocks, [])).toThrow('sus datos no dan para ese gráfico');
    expect(() => applyWidgetChange(none, { op: 'look', ref, patch: { chart: 'area', size: 'small' } }, blocks, [])).toThrow('no cabe en ese tamaño');
    expect(() => applyWidgetChange(none, { op: 'look', ref: { kind: 'figure', title: 'Z' }, patch: {} }, blocks, [])).toThrow('«Z» ya no está entre los widgets');
    const pinned = [figure('P1', { pinned: true }), figure('P2', { pinned: true }), figure('P3', { pinned: true }), figure('D')];
    expect(() => applyWidgetChange(none, { op: 'look', ref: { kind: 'figure', title: 'D' }, patch: { pinned: true } }, pinned, [])).toThrow('ya hay 3 widgets fijados');
  });

  it('resets one widget, and keeps the entries of archived ones while dropping those of blocks gone', () => {
    const s: WidgetSettings = { order: [{ kind: 'figure', title: 'Gone' }, { kind: 'figure', title: 'B' }], widgets: [{ kind: 'figure', title: 'A', color: 'teal' }, { kind: 'figure', title: 'Old', color: 'sky' }, { kind: 'figure', title: 'Gone', color: 'ink' }] };
    const out = applyWidgetChange(s, { op: 'reset', ref: { kind: 'figure', title: 'A' } }, blocks, [figure('Old')]);
    expect(out).toEqual({ order: [{ kind: 'figure', title: 'B' }], widgets: [{ kind: 'figure', title: 'Old', color: 'sky' }] });
  });

  it('orders by the agent’s titles, once each, only blocks it has', () => {
    const out = applyWidgetChange(none, { op: 'order', order: [{ kind: 'series', title: 'c' }, { kind: 'figure', title: 'A' }, { kind: 'series', title: 'C' }, { kind: 'goal', title: 'X' }] }, blocks, []);
    expect(out.order).toEqual([{ kind: 'series', title: 'C' }, { kind: 'figure', title: 'A' }]);
  });

  it('reads what the app sends, and refuses what it should not', () => {
    expect(readWidgetChange({ op: 'look', ref: { kind: 'figure', title: 'A' }, patch: { size: 'small', pinned: true } })).toEqual({ op: 'look', ref: { kind: 'figure', title: 'A' }, patch: { size: 'small', pinned: true } });
    expect(readWidgetChange({ op: 'reset', ref: { kind: 'goal', title: 'G' } })).toEqual({ op: 'reset', ref: { kind: 'goal', title: 'G' } });
    expect(() => readWidgetChange({ op: 'look', ref: { kind: 'figure', title: 'A' }, patch: { color: 'orange' } })).toThrow('bad color');
    expect(() => readWidgetChange({ op: 'look', ref: { kind: 'nope', title: 'A' }, patch: {} })).toThrow('a ref needs a title and a kind');
    expect(() => readWidgetChange({ op: 'drop' })).toThrow('op must be');
  });
});
