import { MAIN_AGENT_NAME } from '@ghostaff/shared';
import type { KeyKnowledge } from '@ghostaff/shared/services';
import { Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { Button, ListRow, ListSection } from '@/components/ui';
import { usePalette } from '@/lib/theme';

// «Lo que aún no sabe» on Cerebro's home (agent-memory.md decision 18; the Huecos artboard): the ring of how many of
// the key things the main agent picked for this organisation the record already holds, when it last went over them,
// and what is still missing, each with why it matters and a way to tell the main agent.

const SIZE = 88;
const STROKE = 10;
const R = (SIZE - STROKE) / 2;
const AROUND = 2 * Math.PI * R;

/** «hoy», «ayer», or «el 3 dic», in Madrid; `today` is YYYY-MM-DD there. */
export function reviewedWhen(day: string, today: string): string {
  if (day === today) return 'hoy';
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (day === yesterday.toISOString().slice(0, 10)) return 'ayer';
  return `el ${new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))}`;
}

const madridToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function Ring({ known, total }: { known: number; total: number }) {
  const c = usePalette();
  const share = total ? known / total : 0;
  return (
    <View style={{ width: SIZE, height: SIZE }} className="items-center justify-center">
      <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={c.sunk} strokeWidth={STROKE} />
        {known > 0 ? (
          <G rotation={-90} origin={`${SIZE / 2}, ${SIZE / 2}`}>
            <Circle
              testID="cerebro-keys-arc"
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              fill="none"
              stroke={c.accent}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`${AROUND * share} ${AROUND}`}
            />
          </G>
        ) : null}
      </Svg>
      <Text className="font-display text-title3 text-ink">
        {known}/{total}
      </Text>
    </View>
  );
}

export function KeyKnowledgeSection({
  orgName,
  knowledge,
  loading,
  error,
  onRetry,
  onTell,
  busy,
  today = madridToday(),
}: {
  orgName: string;
  /** Null once loaded when the main agent hasn't made the list yet. */
  knowledge: KeyKnowledge | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** Opens the main agent's chat with this message; null when there is no main agent to tell. */
  onTell: ((message: string) => void) | null;
  busy: boolean;
  today?: string;
}) {
  if (!knowledge) {
    if (loading) return null;
    if (error)
      return (
        <ListSection header="Lo que aún no sabe">
          <ListRow testID="cerebro-keys-error" title="No hemos podido cargar la lista" subtitle={error} onPress={onRetry} value="Reintentar" />
        </ListSection>
      );
    return (
      <View className="mt-7" testID="cerebro-keys-empty">
        <Text accessibilityRole="header" className="px-4 text-footnote font-medium text-muted">
          Lo que aún no sabe
        </Text>
        <Text className="mt-2 px-4 text-base text-ink">{`${MAIN_AGENT_NAME} aún no ha hecho la lista de lo que necesita saber de ${orgName}.`}</Text>
        {onTell ? (
          <View className="mt-3 px-4">
            <Button
              testID="cerebro-keys-ask"
              size="small"
              variant="secondary"
              label="Pedírsela"
              busy={busy}
              onPress={() => onTell(`Haz la lista de las cosas clave que necesitas saber de ${orgName}, y dime cuáles te faltan.`)}
            />
          </View>
        ) : null}
      </View>
    );
  }
  const missing = knowledge.items.filter((i) => !i.known);
  const total = knowledge.items.length;
  const known = total - missing.length;
  const reviewed = knowledge.reviewedOn
    ? [`${MAIN_AGENT_NAME} la revisó ${reviewedWhen(knowledge.reviewedOn, today)}`, knowledge.lastChange].filter(Boolean).join(' · ')
    : null;
  return (
    <View testID="cerebro-keys">
      <View className="mt-7 flex-row items-center gap-4 px-1" accessible accessibilityLabel={`Sabe ${known} de ${total} cosas clave de ${orgName}`}>
        <Ring known={known} total={total} />
        <View className="flex-1">
          <Text className="font-display text-title3 text-ink">{`Sabe ${known} de ${total} cosas clave de ${orgName}`}</Text>
          <Text className="mt-1 text-footnote text-muted">{`Las ha elegido ${MAIN_AGENT_NAME} para vosotros, y cambian cuando cambia la empresa.`}</Text>
        </View>
      </View>
      {reviewed ? (
        <Text testID="cerebro-keys-reviewed" className="mt-3 px-1 text-footnote text-muted">
          {reviewed}
        </Text>
      ) : null}
      {missing.length ? (
        <ListSection header="Lo que aún no sabe" footer={onTell ? `«Contárselo» abre el chat de ${MAIN_AGENT_NAME}, que te preguntará lo que necesite.` : undefined}>
          {missing.map((item) => (
            <ListRow
              key={item.title}
              title={item.title}
              subtitle={item.reason || null}
              controls={
                onTell ? (
                  <Button
                    size="small"
                    variant="secondary"
                    label="Contárselo"
                    busy={busy}
                    testID={`cerebro-keys-tell-${item.title}`}
                    onPress={() => onTell(`Quiero contarte «${item.title}», que aún no sabes. Pregúntame lo que necesites.`)}
                  />
                ) : undefined
              }
            />
          ))}
        </ListSection>
      ) : (
        <Text className="mt-3 px-1 text-base text-ink">{`Ya sabe todo lo de su lista. ${MAIN_AGENT_NAME} la irá ampliando cuando cambie la empresa.`}</Text>
      )}
    </View>
  );
}
