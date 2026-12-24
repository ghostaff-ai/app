import { pushHourName } from '@ghostaff/shared';
import { router } from 'expo-router';
import { ErrorText, ListRow, ListSection, Loading, ScreenTitle } from '@/components/ui';
import { PushPage } from '@/components/push/PushPage';
import { usePushSettings } from '@/lib/hooks/usePushSettings';

// The daily summary's hour, from Notificaciones: from 6:00 to 23:00, in the phone's time zone.
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6);

export default function HoraDelResumen() {
  const { settings, error, setHour } = usePushSettings();
  if (!settings) return <Loading />;
  return (
    <PushPage>
      <ScreenTitle subtitle="Si hay decisiones que te esperan, te llega un aviso a esta hora.">Resumen diario</ScreenTitle>
      <ListSection choice="Hora del resumen">
        {HOURS.map((h) => (
          <ListRow
            key={h}
            testID={`push-hour-${h}`}
            title={pushHourName(h)}
            checked={settings.dailyHour === h}
            onPress={async () => {
              // Back only once it is kept: Notificaciones reads it again on coming back.
              if (await setHour(h)) router.back();
            }}
          />
        ))}
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </PushPage>
  );
}
