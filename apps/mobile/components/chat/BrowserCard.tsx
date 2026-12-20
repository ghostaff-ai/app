import type { BrowserPart } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useMinutesLeft } from '@/lib/hooks/useMinutesLeft';

// The card an agent's «necesito_persona» posts in its chat: it needs a person to take over its browser tab. The
// database keeps the part in step with the hand-off, so this only reads it. The button is the asked person's alone;
// the screen it opens (/navegador/<id>) checks that again.

const ENDED: Partial<Record<BrowserPart['status'], string>> = { done: 'Hecho', cancelled: 'No se pudo', expired: 'Caducado' };

export function BrowserCard({ part, me }: { part: BrowserPart; me?: string }) {
  const minutes = useMinutesLeft(part.openBy, part.status === 'waiting');
  const mine = !!me && me === part.personId;
  const open = part.status === 'waiting' || part.status === 'live';
  const status = open
    ? mine
      ? part.status === 'waiting'
        ? `Te queda ${minutes} min`
        : 'Abierto en tu móvil'
      : `Se lo ha pedido a ${part.personName ?? 'otra persona'}`
    : (ENDED[part.status] ?? null);
  const asked = mine ? 'Te necesita para tomar su navegador' : `Necesita que ${part.personName ?? 'otra persona'} tome su navegador`;

  return (
    <View className="mt-2 rounded-xl border border-line bg-card p-3" accessibilityLabel={asked}>
      <Text className="text-footnote font-semibold text-ink">{part.motivo}</Text>
      {status ? (
        <Text accessibilityLiveRegion="polite" className="mt-1.5 text-caption text-muted">
          {status}
        </Text>
      ) : null}
      {open && mine ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(`/navegador/${part.handoffId}`)}
          className="mt-3 min-h-[44px] items-center justify-center rounded-full bg-accent px-3 py-2"
        >
          <Text className="text-footnote font-semibold text-on-accent">Abrir navegador</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
