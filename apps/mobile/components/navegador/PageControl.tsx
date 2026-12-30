import type { ControlMessage, SelectOption } from '@ghostaff/shared';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, Icon } from '@/components/icons';
import { Button, Field, SearchField } from '@/components/ui';
import { datePlaceholder, formatDateDigits, fromPageDate, toPageDate } from '@/lib/navegador/dateField';
import { usePalette } from '@/lib/theme';

// The phone's own control for a `<select>` or a date field of the agent's page (browser-live-view.md, «Selects and
// pickers»): the runner's browser draws neither. It covers the page, from the top so the keyboard never hides it, until
// the person picks or cancels.

type Select = Extract<ControlMessage, { kind: 'select' }>;
type DateControl = Extract<ControlMessage, { kind: 'date' }>;

/** From this many options there is a search: a list of countries is not read through. */
const SEARCH_FROM = 12;

export function PageControl({
  control,
  onChoose,
  onFill,
  onCancel,
}: {
  control: ControlMessage;
  onChoose: (options: number[]) => void;
  onFill: (value: string) => void;
  onCancel: () => void;
}) {
  return (
    <View testID="navegador-control" className="absolute inset-0 bg-surface px-4 pt-3">
      <View className="flex-row items-center">
        <Text accessibilityRole="header" numberOfLines={2} className="flex-1 pr-2 text-base font-semibold text-ink">
          {control.label || (control.kind === 'select' ? 'Elige una opción' : 'Escribe la fecha')}
        </Text>
        <Button label="Cancelar" variant="plain" size="small" onPress={onCancel} />
      </View>
      {control.kind === 'select' ? <Options control={control} onChoose={onChoose} /> : <DateBox control={control} onFill={onFill} />}
    </View>
  );
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function Options({ control, onChoose }: { control: Select; onChoose: (options: number[]) => void }) {
  const { options, multiple } = control;
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState(() => new Set(options.filter((o) => o.selected).map((o) => o.index)));
  const wanted = plain(search.trim());
  const shown = wanted ? options.filter((o) => plain(o.label).includes(wanted)) : options;

  const press = (index: number) => {
    if (!multiple) return onChoose([index]);
    setPicked((before) => {
      const next = new Set(before);
      if (!next.delete(index)) next.add(index);
      return next;
    });
  };

  return (
    <>
      {options.length >= SEARCH_FROM ? (
        <View className="mt-2">
          <SearchField value={search} onChangeText={setSearch} placeholder="Buscar" label="Buscar una opción" />
        </View>
      ) : null}
      <FlatList
        className="mt-2 flex-1"
        data={shown}
        extraData={picked}
        keyExtractor={(o) => String(o.index)}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text className="py-3 text-footnote text-muted">No hay ninguna opción con ese texto.</Text>}
        renderItem={({ item, index }) => (
          <OptionRow
            option={item}
            group={item.group !== (shown[index - 1]?.group ?? null) ? item.group : null}
            multiple={multiple}
            on={picked.has(item.index)}
            onPress={() => press(item.index)}
          />
        )}
      />
      {multiple ? (
        <View className="py-3">
          <Button label="Elegir" onPress={() => onChoose([...picked].sort((a, b) => a - b))} />
        </View>
      ) : null}
    </>
  );
}

function OptionRow({ option, group, multiple, on, onPress }: { option: SelectOption; group: string | null; multiple: boolean; on: boolean; onPress: () => void }) {
  const c = usePalette();
  // An option with no text is usually the page's «none».
  const label = option.label || 'Sin elegir';
  return (
    <>
      {group ? <Text className="pb-1 pt-4 text-footnote font-semibold text-muted">{group}</Text> : null}
      <Pressable
        accessibilityRole={multiple ? 'checkbox' : 'radio'}
        accessibilityLabel={label}
        accessibilityState={{ checked: on, disabled: option.disabled }}
        disabled={option.disabled}
        onPress={onPress}
        className={`min-h-[48px] flex-row items-center py-2 ${option.disabled ? 'opacity-40' : 'active:opacity-60'}`}
        style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line }}
      >
        <Text className="flex-1 text-base text-ink">{label}</Text>
        {on ? <Icon icon={Check} size={18} color={c.ink} weight="bold" /> : null}
      </Pressable>
    </>
  );
}

function DateBox({ control, onFill }: { control: DateControl; onFill: (value: string) => void }) {
  const { field } = control;
  const [typed, setTyped] = useState(() => fromPageDate(field, control.value));
  const value = toPageDate(field, typed);
  const wrong = typed.length === datePlaceholder(field).length && value === null;
  return (
    <>
      <Field
        label={field === 'time' ? 'Hora' : 'Fecha'}
        hint={wrong ? 'Esa fecha u hora no existe.' : 'Escribe solo los números.'}
        placeholder={datePlaceholder(field)}
        value={typed}
        onChangeText={(text) => setTyped(formatDateDigits(field, text))}
        keyboardType="number-pad"
        autoFocus
      />
      <View className="mt-4 flex-row items-center">
        <Button label="Poner" size="small" disabled={value === null} onPress={() => value !== null && onFill(value)} />
        {control.value ? <Button label="Dejar vacío" variant="plain" size="small" onPress={() => onFill('')} /> : null}
      </View>
    </>
  );
}
