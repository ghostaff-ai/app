import { pushHourName, pushSwitchOn } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, ScreenTitle } from '@/components/ui';
import { PushPage, PushSwitchRow } from '@/components/push/PushPage';
import { usePushSettings } from '@/lib/hooks/usePushSettings';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// «Notificaciones», under Tu cuenta (decision-notifications.md, «Settings», Álvaro 2026-12-10): every
// push off at once, the daily summary's hour, and each space the person is in, which opens to its own
// switches and its agents'. Everything starts on. Secretaría can change the same switches, on a card the
// person approves (settings_notifications).

export default function Notificaciones() {
  const { organizations } = useActiveOrg();
  const { settings, error, setPaused, reload } = usePushSettings();

  if (!settings && error) return <Notice title="No hemos podido leer tus avisos" body={error} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;
  if (!settings) return <Loading />;

  return (
    <PushPage>
      <ScreenTitle subtitle="Qué te avisa en el teléfono, y cuándo.">Notificaciones</ScreenTitle>
      <ListSection footer={settings.paused ? 'Ahora no te llega ningún aviso.' : undefined}>
        <PushSwitchRow testID="push-all" title="Avisos" subtitle="Apágalos todos de una vez" on={!settings.paused} onChange={(on) => void setPaused(!on)} />
      </ListSection>
      {settings.paused ? null : (
        <>
          <ListSection footer="Una vez al día, si hay decisiones que te esperan, a la hora de tu teléfono.">
            <ListRow
              testID="push-hour"
              title="Resumen diario"
              value={pushHourName(settings.dailyHour)}
              chevron
              onPress={() => router.push('/empresa/notificaciones/hora')}
            />
          </ListSection>
          <ListSection header="Tus espacios">
            {organizations.map((o) => (
              <ListRow
                key={o.id}
                testID={`push-org-${o.slug}`}
                title={o.name}
                value={pushSwitchOn(settings, o.id, null, 'all') ? undefined : 'Apagados'}
                chevron
                onPress={() => router.push(`/empresa/notificaciones/${o.id}`)}
              />
            ))}
          </ListSection>
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </PushPage>
  );
}
