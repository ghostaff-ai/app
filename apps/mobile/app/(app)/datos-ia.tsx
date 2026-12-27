import { describeError } from '@ghostaff/shared';
import { useState } from 'react';
import { AiDataRows } from '@/components/AiDataRows';
import { LegalLinks } from '@/components/LegalLinks';
import { DeleteAccountLink } from '@/components/onboarding/DeleteAccountLink';
import { OnboardingStep } from '@/components/onboarding/OnboardingStep';
import { Button, ErrorText } from '@/components/ui';
import { agree } from '@/lib/aiConsent';
import { useAuth } from '@/lib/auth/AuthContext';
import { useConnections } from '@/lib/hooks/useConnections';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// The last step before the tabs, once per person (docs/plans/ongoing/public-release.md): which AI their data goes to,
// and their yes. Someone who joined by invitation meets it too, and so does whoever was here before it existed,
// and whoever took their yes back in «Tu cuenta» (empresa/permiso-ia.tsx). What it says, with AiDataRows, is what
// AI_CONSENT_VERSION stands for: change who gets the data, or what, and raise it.

export default function AiData() {
  const { active } = useActiveOrg();
  const { session, signOut } = useAuth();
  const { items, loaded } = useConnections(active?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      <AiDataRows items={items} loaded={loaded} />
      <LegalLinks />
    </OnboardingStep>
  );
}
