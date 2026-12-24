import { type ChatMessage, describeError, type ReportReason } from '@ghostaff/shared';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ErrorText } from '@/components/ui';

// «Denunciar» on an agent's message (docs/plans/ongoing/public-release.md, item 2): it leaves the space for Ghostaff,
// so what goes is said first, and picking why is what sends it.

const REASONS: { why: ReportReason; label: string }[] = [
  { why: 'offensive', label: 'Es ofensivo' },
  { why: 'dangerous', label: 'Es peligroso' },
  { why: 'false', label: 'Engaña o se inventa cosas' },
  { why: 'other', label: 'Otro motivo' },
];

/** What goes whole (text) or not at all (somebody else's words, quoted); of the rest, only what kind of thing it is (report_message). */
const PLAIN = new Set(['text', 'quote']);

export function ReportMessage({ message, onReport, onClose }: { message: ChatMessage; onReport: (why: ReportReason) => Promise<void>; onClose: () => void }) {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const more = message.parts.some((p) => !PLAIN.has(p.type));

  // Thanked at once; if it didn't go, the reasons come back with why.
  const send = async (why: ReportReason) => {
    setSent(true);
    setError(null);
    try {
      await onReport(why);
    } catch (e) {
      setSent(false);
      setError(describeError(e).text);
    }
  };

  if (sent)
    return (
      <View testID="report-sent" className="overflow-hidden rounded-2xl bg-card">
        <Text accessibilityLiveRegion="polite" className="px-4 pt-3 text-base text-ink">
          Gracias. Lo revisaremos.
        </Text>
        <Quiet label="Cerrar" onPress={onClose} />
      </View>
    );
  return (
    <View className="overflow-hidden rounded-2xl bg-card">
      <View className="px-4 pb-3 pt-3">
        <Text accessibilityRole="header" className="text-base font-semibold text-ink">
          ¿Qué le pasa a este mensaje?
        </Text>
        <Text className="mt-1 text-footnote text-muted">
          {`Al elegir, mandas a Ghostaff el texto de este mensaje, el motivo, y desde qué cuenta y espacio.${more ? ' De sus fotos, archivos o tarjetas, solo que los lleva.' : ''} Nada más del chat.`}
        </Text>
        <ErrorText>{error}</ErrorText>
      </View>
      {REASONS.map((r) => (
        <Pressable
          key={r.why}
          testID={`report-${r.why}`}
          accessibilityRole="button"
          accessibilityLabel={r.label}
          onPress={() => void send(r.why)}
          className="min-h-12 justify-center border-t border-line px-4 active:bg-sunk"
        >
          <Text className="text-base text-ink">{r.label}</Text>
        </Pressable>
      ))}
      <View className="border-t border-line">
        <Quiet label="Cancelar" onPress={onClose} />
      </View>
    </View>
  );
}

function Quiet({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <View className="flex-row justify-end p-2">
      <Pressable accessibilityRole="button" onPress={onPress} className="min-h-11 justify-center px-4 active:opacity-60">
        <Text className="text-base text-muted">{label}</Text>
      </Pressable>
    </View>
  );
}
