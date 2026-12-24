import { describeError } from '@ghostaff/shared';
import { type ReactNode, useState } from 'react';
import { Text } from 'react-native';
import { LegalLinks } from '@/components/LegalLinks';
import { ChatCircleDots, Microphone, Sparkle } from '@/components/icons';
import { DeleteAccountLink } from '@/components/onboarding/DeleteAccountLink';
import { OnboardingStep } from '@/components/onboarding/OnboardingStep';
import { Button, ErrorText, ListRow, ListSection, RowIcon } from '@/components/ui';
import { agree, whoGetsIt } from '@/lib/aiConsent';
import { useAuth } from '@/lib/auth/AuthContext';
import { useConnections } from '@/lib/hooks/useConnections';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// The last step before the tabs, once per person (docs/plans/ongoing/public-release.md): which AI their data goes to,
// and their yes. Someone who joined by invitation meets it too, and so does whoever was here before it existed.
// What it says is what AI_CONSENT_VERSION stands for: change who gets the data, or what, and raise it.

export default function AiData() {
  const { active } = useActiveOrg();
  const { session, signOut } = useAuth();
  const { items, loaded } = useConnections(active?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { now, others } = whoGetsIt(items);
  const userId = session?.user.id;

  const yes = async () => {
    if (!userId) return;
    setBusy(true);
    setError(null);
    try {
      await agree(userId);
      // The layout moves on by itself.
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };

  return (
    <OnboardingStep
      ghost="base"
      title="Tus datos y la IA"
      line="Los agentes piensan con la IA de otra empresa. Para contestarte, le mandan datos tuyos."
      topRight={<Button label="Salir" variant="plain" size="small" onPress={() => void signOut()} />}
      action={
        <>
          <Button testID="ai-consent-agree" label="De acuerdo" disabled={!loaded} busy={busy} onPress={() => void yes()} />
          <ErrorText>{error}</ErrorText>
        </>
      }
      link={<DeleteAccountLink />}
    >
      <ListSection flush footer={now.length && others ? `Tu espacio, u otro en el que entres, puede usar también ${others}.` : undefined}>
        <ListRow
          leading={<RowIcon icon={ChatCircleDots} />}
          title="Qué se manda"
          below={<Said>Tu nombre, lo que escribes y las fotos, los documentos y los datos de cuentas conectadas que hagan falta</Said>}
        />
        <ListRow
          testID="ai-consent-who"
          leading={<RowIcon icon={Sparkle} />}
          title="A quién"
          below={loaded ? <Said>{now.length ? now.map((w) => `${w.name}, ${w.where}`).join('. ') : `A la IA que conecte tu espacio: ${others}`}</Said> : null}
        />
        <ListRow leading={<RowIcon icon={Microphone} />} title="Tus notas de voz" below={<Said>Las pasa a texto Google, en la Unión Europea</Said>} />
      </ListSection>
      <LegalLinks />
    </OnboardingStep>
  );
}

/** What a row says, whole however long it is or big the letters are: a row's subtitle is cut at two lines. */
function Said({ children }: { children: ReactNode }) {
  return <Text className="mt-0.5 text-footnote text-muted">{children}</Text>;
}
