import { agentsCanUse, type KeyAskPart } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { KeyLogo } from '@/components/connections/ConnectorLogo';
import { useOrgSecrets } from '@/lib/hooks/useOrgSecrets';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// A key an agent on our runner needed and could not get (docs/plans/ongoing/secrets-from-the-app.md, slice 3),
// under its report. It reads Claves live: one button opens the secure field with the key's name; once stored,
// it says the next run gets it. Nothing starts a run from here.

export function KeyAskCard({ ask }: { ask: KeyAskPart }) {
  const { active } = useActiveOrg();
  const { items, loaded } = useOrgSecrets(active?.id ?? null);
  const row = items.find((k) => k.name === ask.name) ?? null;
  const live = !!row?.storedAt && row.status === 'ok';
  const waiting = !live && !!row?.pendingAt;
  const label = row?.label ?? ask.label;
  const status = live
    ? agentsCanUse({ name: ask.name, secret: row })
      ? 'Guardada. La tendrá en su próxima ejecución.'
      : 'Guardada, pero tus agentes aún no pueden usarla.'
    : waiting
      ? `${row!.pendingByName ?? 'Alguien'} la ha guardado; espera a que la apruebe quien es propietario.`
      : null;

  return (
    <View className="mt-2 rounded-xl border border-line bg-card p-3" accessibilityLabel={`Falta la clave ${label}`}>
      <View className="flex-row items-center">
        <KeyLogo maker={row?.maker ?? null} name={label} keyName={ask.name} size={28} />
        <Text className="ml-2.5 shrink text-footnote font-semibold text-ink">Falta la clave {label}</Text>
      </View>
      {status ? (
        <Text accessibilityLiveRegion="polite" className={`mt-2 text-caption ${live ? 'text-ok' : 'text-muted'}`}>
          {status}
        </Text>
      ) : loaded ? (
        <>
          <Text className="mt-1.5 text-caption text-muted">Guárdala y la tendrá en su próxima ejecución. Nadie podrá volver a verla.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/empresa/conexiones/clave?name=${encodeURIComponent(ask.name)}`)}
            className="mt-3 min-h-[44px] items-center justify-center rounded-full bg-accent px-3 py-2"
          >
            <Text className="text-footnote font-semibold text-on-accent">{row ? 'Volver a guardarla' : 'Guardar la clave'}</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}
