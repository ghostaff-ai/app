import { describeError } from '@ghostaff/shared';
import { useState } from 'react';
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
          subtitle="Tu nombre, lo que escribes, y las fotos, los documentos y las cuentas conectadas que hagan falta"
        />
        <ListRow
          testID="ai-consent-who"
          leading={<RowIcon icon={Sparkle} />}
          title="A quién"
          subtitle={!loaded ? null : now.length ? now.map((w) => `${w.name}, ${w.where}`).join('. ') : `A la IA que conecte tu espacio: ${others}`}
        />
        <ListRow leading={<RowIcon icon={Microphone} />} title="Tus notas de voz" subtitle="Las pasa a texto Google, en la Unión Europea" />
      </ListSection>
      <LegalLinks />
    </OnboardingStep>
  );
}
