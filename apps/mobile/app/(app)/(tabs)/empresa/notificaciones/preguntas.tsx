import { MAX_QUESTIONS_A_DAY } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { PushPage } from '@/components/push/PushPage';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, ScreenTitle } from '@/components/ui';
import { useQuestionsADay } from '@/lib/hooks/useQuestionsADay';

// How many decisions a day the agents put before this person, from Notificaciones
// (company-runs-between-answers.md, decision 3): laid out as the daily summary's hour is.
const NUMBERS = Array.from({ length: MAX_QUESTIONS_A_DAY }, (_, i) => i + 1);

export default function PreguntasAlDia() {
  const { aDay, error, choose, reload } = useQuestionsADay();
  if (aDay === undefined && error) return <Notice title="No hemos podido leer tu número" body={error} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;
  if (aDay === undefined) return <Loading />;
  if (aDay === null) return <Notice title="Aquí no hay límite de preguntas" body="Te llegan todas en cuanto un agente las hace." />;
  const pick = async (n: number) => {
    // Back only once it is kept: Notificaciones reads it again on coming back.
    if (await choose(n)) router.back();
  };
  return (
    <PushPage>
      <ScreenTitle subtitle="Primero las que liberan más trabajo. Las demás esperan a la mañana siguiente; una con fecha te llega siempre.">Preguntas al día</ScreenTitle>
      <ListSection choice="Preguntas al día">
        {NUMBERS.map((n) => (
          <ListRow
            key={n}
            testID={`questions-a-day-${n}`}
            title={String(n)}
            checked={aDay === n}
            onPress={() => void pick(n)}
          />
        ))}
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </PushPage>
  );
}
