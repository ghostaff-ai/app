import { ACCOUNT_PROVIDERS, type AccountProvider, type AgentDraft, connectorFor, DEPARTMENT_NAMES, describeWhen, draftParts } from '@ghostaff/shared';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { CaretDown, CaretUp, Icon } from '@/components/icons';
import { whenLabel } from '@/lib/format';
import { GHOSTS } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// The card of an agent being created (agent-builder.md, «Nuevo agente»): above the conversation,
// collapsed to its name and one line saying which parts are settled («Qué hace ✓ · Cuándo …»),
// and on a tap every field the main agent has written. It follows the draft live, and opens by
// itself when a trial («Probar», slice 3) brings what the agent would have done today.

const isProvider = (p: string): p is AccountProvider => (ACCOUNT_PROVIDERS as readonly string[]).includes(p);
const accountName = (p: string) => (isProvider(p) ? connectorFor(p).name : p);

/** «Qué hace ✓ · Conectores … · Cuándo …». */
export function partsLine(draft: Pick<AgentDraft, 'task' | 'accounts' | 'routines'>): string {
  return draftParts(draft)
    .map((p) => `${p.label} ${p.done ? '✓' : '…'}`)
    .join(' · ');
}

export function DraftCard({ draft, startOpen = false }: { draft: AgentDraft; startOpen?: boolean }) {
  const c = usePalette();
  const [open, setOpen] = useState(startOpen);
  const trialAt = draft.trial?.ranAt ?? null;
  const seenTrial = useRef(trialAt);
  useEffect(() => {
    if (trialAt && trialAt !== seenTrial.current) setOpen(true);
    seenTrial.current = trialAt;
  }, [trialAt]);
  const g = GHOSTS[draft.ghost];
  const name = draft.name?.trim() || 'Nuevo agente';

  return (
    <View testID="draft-card" className="rounded-3xl bg-card">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${name}. ${partsLine(draft)}`}
        accessibilityHint={open ? 'Pliega la ficha' : 'Despliega la ficha'}
        onPress={() => setOpen((o) => !o)}
        className="min-h-11 flex-row items-center px-4 py-3 active:opacity-80"
      >
        <Image source={g.picture} style={{ width: 44, height: 44 }} resizeMode="contain" />
        <View className="ml-3 flex-1">
          <Text testID="draft-name" className="font-display-medium text-title3 text-ink" numberOfLines={1}>
            {name}
          </Text>
          <Text testID="draft-parts" className="mt-0.5 text-footnote text-muted" numberOfLines={1}>
            {partsLine(draft)}
          </Text>
        </View>
        <Icon icon={open ? CaretUp : CaretDown} size={18} color={c.muted} />
      </Pressable>
      {open ? (
        <View className="gap-3 px-4 pb-4">
          {draft.description ? <Text className="text-base text-ink">{draft.description}</Text> : null}
          <Field label="Departamento" value={draft.department ? DEPARTMENT_NAMES[draft.department] : null} />
          <Field label="Qué hace" value={draft.task} long />
          <Field
            label="Conectores"
            value={draft.accounts === null ? (draft.task ? 'Todas las cuentas conectadas' : null) : draft.accounts.length ? draft.accounts.map(accountName).join(', ') : 'Ninguna'}
          />
          <Field
            label="Cuándo"
            value={
              draft.routines.length
                ? draft.routines
                    .map((r) => `${r.title}: ${describeWhen({ kind: r.kind, weekdays: r.weekdays ?? [], monthDay: r.monthDay, hour: r.hour, minute: r.minute })}`)
                    .join('\n')
                : null
            }
          />
          {draft.trial ? (
            <View testID="draft-trial">
              <Field label={`Prueba · ${whenLabel(draft.trial.ranAt)}`} value={draft.trial.text} long />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Field({ label, value, long }: { label: string; value: string | null; long?: boolean }) {
  return (
    <View>
      <Text className="text-footnote font-semibold text-muted">{label}</Text>
      <Text className={`mt-0.5 text-base ${value ? 'text-ink' : 'text-muted'}`} selectable={long}>
        {value ?? 'Aún por decidir'}
      </Text>
    </View>
  );
}
