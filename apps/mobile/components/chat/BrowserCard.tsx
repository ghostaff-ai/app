import type { BrowserPart } from '@ghostaff/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

// The card an agent's «necesito_persona» posts in its chat: it needs a person to take over its browser tab. The
// database keeps the part in step with the hand-off, so this only reads it. The button is the asked person's alone;
// the screen it opens (/navegador/<id>) checks that again.

const ENDED: Partial<Record<BrowserPart['status'], string>> = { done: 'Hecho', cancelled: 'No se pudo', expired: 'Caducado' };

/** Whole minutes left until `iso`, rounded up, never below 0; re-read every 15 s while `active`. */
function useMinutesLeft(iso: string, active: boolean): number {
  const left = () => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 60_000));
  const [minutes, setMinutes] = useState(left);
  useEffect(() => {
    setMinutes(left());
    if (!active) return;
    const t = setInterval(() => setMinutes(left()), 15_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iso, active]);
  return minutes;
}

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

  return (
    <View className="mt-2 rounded-xl border border-line bg-card p-3" accessibilityLabel="Necesita que tomes el navegador">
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
