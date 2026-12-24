import { DEPARTMENT_NAMES, type Department, type OrgMember } from '@ghostaff/shared';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { FunnelSimple, Icon } from '@/components/icons';
import { filterCount, onlyMine, TEAM_STATES, type TeamFilter, type TeamState, toggled, toggleMine } from '@/lib/team/filters';
import { useColorVars, usePalette } from '@/lib/theme';

// Equipo's filters (agents-under-agents.md, decision 8), drawn as Órdago's match registry draws its own
// (RegistryFilters.tsx): pills that share the row, the chosen ones in the accent's tint with its border, and at the
// end a button, only an icon, with how many choices are on, which opens the rest in a sheet.

/** A ring on keyboard focus, on the web (global.css, `[data-focusring]`); react-native-web draws `dataSet` as `data-*`. */
const focusRing = { dataSet: { focusring: '' } } as object;

/** One choice that is on or off. */
export function FilterPill({ label, on, onPress, fill = false, testID }: { label: string; on: boolean; onPress: () => void; fill?: boolean; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      {...focusRing}
      className={`min-h-11 flex-row items-center justify-center rounded-full border px-3 active:opacity-75 ${fill ? 'grow' : ''} ${
        on ? 'border-chat-accent bg-mine' : 'border-transparent bg-sunk'
      }`}
    >
      <Text numberOfLines={1} className={`text-footnote font-bold ${on ? 'text-chat-accent' : 'text-muted'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The row under General: «Míos», «Te esperan», «Trabajando», and the button to the rest. */
export function TeamFilterBar({
  filter,
  me,
  onChange,
  onOpen,
}: {
  filter: TeamFilter;
  me: string;
  onChange: (f: TeamFilter, what: string) => void;
  onOpen: () => void;
}) {
  const c = usePalette();
  const count = filterCount(filter);
  const state = (key: TeamState) => () => onChange({ ...filter, states: toggled(filter.states, key) }, key);
  return (
    <View testID="team-filters" className="flex-row items-center gap-2">
      <FilterPill testID="filter-mine" label="Míos" fill on={onlyMine(filter, me)} onPress={() => onChange(toggleMine(filter, me), onlyMine(filter, me) ? 'all' : 'mine')} />
      <FilterPill testID="filter-waiting" label="Te esperan" fill on={filter.states.includes('waiting')} onPress={state('waiting')} />
      <FilterPill testID="filter-working" label="Trabajando" fill on={filter.states.includes('working')} onPress={state('working')} />
      <Pressable
        testID="filter-more"
        accessibilityRole="button"
        accessibilityLabel={count ? `${count} ${count === 1 ? 'filtro puesto' : 'filtros puestos'}` : 'Filtrar el equipo'}
        onPress={onOpen}
        {...focusRing}
        className="h-11 w-11 items-center justify-center rounded-full bg-sunk active:opacity-75"
      >
        <Icon icon={FunnelSimple} size={18} color={c.ink} />
        {count ? (
          <View testID="filter-count" className="absolute -right-1 -top-1 min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-chat-accent px-1">
            <Text className="text-caption font-bold text-on-chat-accent">{count}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-footnote font-semibold text-muted">
        {title}
      </Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  );
}

/** Everything Equipo can be filtered by: whose agents, how they are, which area. */
export function TeamFilterSheet({
  visible,
  filter,
  me,
  members,
  areas,
  shown,
  onChange,
  onClose,
}: {
  visible: boolean;
  filter: TeamFilter;
  me: string;
  members: readonly OrgMember[];
  /** The departments the team has. */
  areas: readonly Department[];
  /** How many agents the filter lets through now. */
  shown: number;
  onChange: (f: TeamFilter, what: string) => void;
  onClose: () => void;
}) {
  const themed = useColorVars();
  const others = members.filter((m) => m.userId !== me);
  const first = (name: string) => name.split(' ')[0] ?? name;
  // Two Anas read as «De Ana López» and «De Ana Ruiz».
  const named = (name: string) => (others.filter((m) => first(m.displayName) === first(name)).length > 1 ? name : first(name));
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={themed} className="flex-1 justify-end">
        <Pressable accessibilityLabel="Cerrar" onPress={onClose} className="absolute inset-0 bg-black/40" />
        <View testID="filter-sheet" accessibilityViewIsModal className="max-h-[85%] self-center rounded-t-3xl bg-card px-5 pb-8 pt-3" style={{ width: '100%', maxWidth: 560 }}>
          <View className="mb-2 h-1.5 w-10 self-center rounded-full bg-line" />
          <View className="flex-row items-center justify-between">
            <Text accessibilityRole="header" className="font-display text-title2 text-ink">
              Filtrar el equipo
            </Text>
            <Pressable
              testID="filter-clear"
              accessibilityRole="button"
              onPress={() => onChange({ people: [], states: [], areas: [] }, 'clear')}
              {...focusRing}
              className="min-h-11 justify-center px-2"
            >
              <Text className="text-base font-semibold text-chat-accent">Quitar</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ gap: 18, paddingVertical: 12 }}>
            <Group title="De quién">
              <FilterPill testID="sheet-person-me" label="Míos" on={filter.people.includes(me)} onPress={() => onChange({ ...filter, people: toggled(filter.people, me) }, 'person')} />
              {others.map((m) => (
                <FilterPill
                  key={m.userId}
                  testID={`sheet-person-${m.userId}`}
                  label={`De ${named(m.displayName)}`}
                  on={filter.people.includes(m.userId)}
                  onPress={() => onChange({ ...filter, people: toggled(filter.people, m.userId) }, 'person')}
                />
              ))}
            </Group>
            <Group title="Cómo están">
              {TEAM_STATES.map((s) => (
                <FilterPill
                  key={s.key}
                  testID={`sheet-state-${s.key}`}
                  label={s.label}
                  on={filter.states.includes(s.key)}
                  onPress={() => onChange({ ...filter, states: toggled(filter.states, s.key) }, s.key)}
                />
              ))}
            </Group>
            {areas.length > 1 ? (
              <Group title="Área">
                {areas.map((a) => (
                  <FilterPill
                    key={a}
                    testID={`sheet-area-${a}`}
                    label={DEPARTMENT_NAMES[a] ?? a}
                    on={filter.areas.includes(a)}
                    onPress={() => onChange({ ...filter, areas: toggled(filter.areas, a) }, 'area')}
                  />
                ))}
              </Group>
            ) : null}
          </ScrollView>
          <Pressable testID="filter-show" accessibilityRole="button" onPress={onClose} {...focusRing} className="min-h-[52px] items-center justify-center rounded-full bg-accent active:opacity-80">
            <Text className="text-base font-semibold text-on-accent">{shown === 1 ? 'Ver 1 agente' : `Ver ${shown} agentes`}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
