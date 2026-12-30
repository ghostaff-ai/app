import { chartsFor, MAX_PINNED, sizesFor, type Widget, type WidgetChart, type WidgetColor, type WidgetSize, type WidgetStyle, widgetTitle } from '@ghostaff/shared';
import type { WidgetPatch } from '@ghostaff/shared/record';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { ModalTouch } from '@/components/ModalTouch';
import { Check, Icon } from '@/components/icons';
import { useWidgetInk, WidgetTile } from '@/components/photo/widget/WidgetTile';
import { Button, Chip, ErrorText, Field, Segmented } from '@/components/ui';
import { selection } from '@/lib/haptics';
import { PALETTES, useColorVars, usePalette, WIDGET_TONES } from '@/lib/theme';

// A widget's sheet in edit mode (widget-look.md, «How it is edited»): its preview, and what a person changes alone —
// title, style, colour, chart (only those its data can draw), size and pinned — saved once, on «Listo». What needs
// the agent (other data, another period) still goes to it in words.

export const CHART_NAMES: Record<WidgetChart, string> = {
  path: 'Camino',
  ring: 'Anillo',
  progress: 'Progreso',
  figure: 'Cifra',
  lines: 'Líneas',
  bars: 'Barras',
  area: 'Área',
  horizontal: 'Horizontales',
  heatmap: 'Mapa de calor',
  rings: 'Anillos',
  rows: 'Filas',
  stages: 'Fases',
  table: 'Tabla',
  list: 'Lista',
  headlines: 'Titulares',
};
const SIZE_NAMES: Record<WidgetSize, string> = { small: 'Pequeño', medium: 'Mediano', large: 'Grande' };
const STYLE_NAMES: Record<WidgetStyle, string> = { plain: 'Claro', tint: 'Tinte', fill: 'Color' };
const COLOR_NAMES: Record<WidgetColor, string> = { violet: 'Violeta', blue: 'Azul', teal: 'Turquesa', pink: 'Rosa', sky: 'Celeste', ink: 'Tinta' };
const STYLES: WidgetStyle[] = ['plain', 'tint', 'fill'];
const COLORS: WidgetColor[] = ['violet', 'blue', 'teal', 'pink', 'sky', 'ink'];

type Draft = Pick<Widget, 'name' | 'style' | 'color' | 'chart' | 'size' | 'pinned'>;

const draftOf = (w: Widget): Draft => ({ name: w.name, style: w.style, color: w.color, chart: w.chart, size: w.size, pinned: w.pinned });

/** What the person changed, as the engine takes it; null when nothing. */
export function patchOf(w: Widget, d: Draft): WidgetPatch | null {
  const p: WidgetPatch = {};
  if (d.name.trim() !== w.name) p.name = d.name.trim();
  if (d.style !== w.style) p.style = d.style;
  if (d.color !== w.color) p.color = d.color;
  if (d.chart !== w.chart) p.chart = d.chart;
  if (d.size !== w.size) p.size = d.size;
  if (d.pinned !== w.pinned) p.pinned = d.pinned;
  return Object.keys(p).length ? p : null;
}

/** A swatch of one style, drawn as a small tile in the widget's colour. */
function StyleSwatch({ style, color, on, onPress }: { style: WidgetStyle; color: WidgetColor; on: boolean; onPress: () => void }) {
  const ink = useWidgetInk({ style, color });
  const c = usePalette();
  return (
    <Pressable
      testID={`widget-style-${style}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={STYLE_NAMES[style]}
      onPress={onPress}
      className="flex-1 overflow-hidden rounded-2xl"
      style={{ height: 76, borderWidth: on ? 2 : 1, borderColor: on ? c.ink : c.line }}
    >
      <View style={{ flex: 1, padding: 10, justifyContent: 'space-between', backgroundColor: ink.background === 'fill' ? ink.to : ink.from }}>
        <Text className="text-caption font-semibold" style={{ color: ink.muted }}>
          {STYLE_NAMES[style]}
        </Text>
        <Text className="font-display text-[20px]" style={{ color: ink.background === 'card' ? ink.accentText : ink.ink }}>
          12,8k
        </Text>
      </View>
    </Pressable>
  );
}

export function WidgetEditSheet({
  widget,
  pinnedCount,
  agentName,
  onSave,
  onReset,
  onAskAgent,
  onClose,
}: {
  widget: Widget | null;
  /** How many are pinned now: a fourth can't be. */
  pinnedCount: number;
  agentName: string;
  onSave: (w: Widget, patch: WidgetPatch) => Promise<void>;
  onReset: (w: Widget) => Promise<void>;
  /** Asks the agent for a change in words, as «Pedir un cambio» does. */
  onAskAgent: (w: Widget) => void;
  onClose: () => void;
}) {
  const themed = useColorVars();
  const c = usePalette();
  const tones = WIDGET_TONES[c === PALETTES.dark ? 'dark' : 'light'];
  const [draft, setDraft] = useState<Draft | null>(widget && draftOf(widget));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    setDraft(widget && draftOf(widget));
    setError(null);
  }, [widget]);
  if (!widget || !draft) return <Modal visible={false} transparent />;

  const set = (patch: Partial<Draft>) => {
    selection();
    setDraft((d) => {
      const next = { ...d!, ...patch };
      // A chart that can't take the size moves it to the nearest it can.
      const sizes = sizesFor(widget.block.kind, next.chart);
      if (!sizes.includes(next.size)) next.size = sizes[0]!;
      return next;
    });
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const done = () => {
    const patch = patchOf(widget, draft);
    if (!patch) return onClose();
    void run(() => onSave(widget, patch));
  };
  const preview: Widget = { ...widget, ...draft, name: draft.name.trim() || widget.ref.title };
  // The preview at the size it will have on a phone's grid, inside the sunk box's padding.
  const inner = width - 32;
  const unit = (inner - 12) / 2;
  const previewW = preview.size === 'small' ? unit : inner;
  const previewH = preview.size === 'large' ? unit * 2 + 12 : unit;
  const charts = chartsFor(widget.block.kind);
  const sizes = sizesFor(widget.block.kind, draft.chart);
  const canPin = draft.pinned || widget.pinned || pinnedCount < MAX_PINNED;

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <ModalTouch>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[{ flex: 1 }, themed]}>
          <View className="flex-1 justify-end">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
              onPress={() => {
                if (!busy) onClose();
              }}
              className="absolute inset-0 bg-black/40"
            />
            <View testID="widget-edit-sheet" accessibilityViewIsModal className="self-center rounded-t-[28px] bg-surface" style={{ width: '100%', maxWidth: 520, maxHeight: '92%' }}>
              <View className="flex-row items-center justify-between px-5 pb-2 pt-4">
                <Text accessibilityRole="header" className="font-display text-title3 text-ink">
                  Editar widget
                </Text>
                <Button testID="widget-edit-done" label="Listo" size="small" busy={busy} onPress={done} />
              </View>
              <ScrollView contentContainerClassName="px-5 pb-10" keyboardShouldPersistTaps="handled">
                <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} className="items-center rounded-3xl bg-sunk py-4" style={{ minHeight: 120 }}>
                  {width > 0 ? <WidgetTile widget={preview} width={previewW} height={previewH} /> : null}
                </View>

                <Field testID="widget-edit-name" label="Título" placeholder={widgetTitle(widget.block)} value={draft.name} onChangeText={(name) => setDraft((d) => ({ ...d!, name }))} maxLength={200} editable={!busy} />

                <Text className="mb-2 mt-5 text-footnote font-medium text-ink">Estilo</Text>
                <View accessibilityRole="radiogroup" accessibilityLabel="Estilo" className="flex-row gap-2.5">
                  {STYLES.map((s) => (
                    <StyleSwatch key={s} style={s} color={draft.color} on={draft.style === s} onPress={() => set({ style: s })} />
                  ))}
                </View>

                <Text className="mb-2 mt-5 text-footnote font-medium text-ink">Color</Text>
                <View accessibilityRole="radiogroup" accessibilityLabel="Color" className="flex-row gap-3">
                  {COLORS.map((k) => (
                    <Pressable
                      key={k}
                      testID={`widget-color-${k}`}
                      accessibilityRole="radio"
                      accessibilityLabel={COLOR_NAMES[k]}
                      accessibilityState={{ checked: draft.color === k }}
                      onPress={() => set({ color: k })}
                      className="h-11 w-11 items-center justify-center rounded-full"
                      style={{ borderWidth: 2, borderColor: draft.color === k ? c.ink : 'transparent' }}
                    >
                      <View className="h-8 w-8 items-center justify-center rounded-full" style={{ backgroundColor: tones[k].fill[1] }}>
                        {draft.color === k ? <Icon icon={Check} size={15} color="#FFFFFF" weight="bold" /> : null}
                      </View>
                    </Pressable>
                  ))}
                </View>

                {charts.length > 1 ? (
                  <>
                    <Text className="mb-2 mt-5 text-footnote font-medium text-ink">Gráfico</Text>
                    <View accessibilityRole="radiogroup" accessibilityLabel="Gráfico" className="flex-row flex-wrap gap-2">
                      {charts.map((k) => (
                        <Chip key={k} testID={`widget-chart-${k}`} label={CHART_NAMES[k]} on={draft.chart === k} onPress={() => set({ chart: k })} />
                      ))}
                    </View>
                    <Text className="mt-1.5 text-caption text-muted">Solo los que se pueden dibujar con sus datos.</Text>
                  </>
                ) : null}

                {sizes.length > 1 ? (
                  <View className="mt-5">
                    <Segmented label="Tamaño" stretch options={sizes.map((s) => ({ value: s, label: SIZE_NAMES[s], testID: `widget-size-${s}` }))} value={draft.size} onChange={(size) => set({ size })} />
                  </View>
                ) : null}

                <View className="mt-5 min-h-12 flex-row items-center justify-between rounded-xl bg-card px-4">
                  <View className="flex-1 pr-3">
                    <Text className="text-base text-ink">Fijar arriba</Text>
                    <Text className="text-caption text-muted">{canPin ? 'Sale el primero, para encontrarlo de un vistazo.' : `Ya hay ${MAX_PINNED} fijados: quita uno antes.`}</Text>
                  </View>
                  <Switch testID="widget-pin" accessibilityLabel="Fijar arriba" value={draft.pinned} disabled={!canPin || busy} onValueChange={(pinned) => set({ pinned })} />
                </View>

                <ErrorText>{error}</ErrorText>

                <View className="mt-6 gap-2">
                  <Button testID="widget-ask-agent" label={`Pedir otros datos a ${agentName}`} variant="secondary" disabled={busy} onPress={() => onAskAgent(widget)} />
                  {widget.changed ? <Button testID="widget-reset" label={`Volver al de ${agentName}`} variant="plain" disabled={busy} onPress={() => void run(() => onReset(widget))} /> : null}
                </View>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </ModalTouch>
    </Modal>
  );
}
