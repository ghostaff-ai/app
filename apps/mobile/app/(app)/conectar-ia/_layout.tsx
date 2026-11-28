import { Stack } from 'expo-router';
import { StepDots } from '@/components/onboarding/OnboardingStep';
import { headerFor } from '@/lib/header';
import { stepsFor } from '@/lib/onboarding';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';

// The step before the tabs for an owner whose organisation has no AI account
// its agents can run on: the choice, then that account's page, in one stack.
// Once one is connected the layout's guard opens the tabs by itself. On the
// way in (the person's only space) the account's page is still the last step:
// its header carries the same dots as the choice (welcome-and-spaces.md).

export default function ConnectAiLayout() {
  const header = headerFor(usePalette());
  const { organizations, active } = useActiveOrg();
  const steps = organizations.length === 1 ? stepsFor(active?.kind ?? 'company') : null;
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="[provider]" options={{ title: '', ...(steps ? { headerTitle: () => <StepDots step={steps} of={steps} /> } : {}) }} />
    </Stack>
  );
}
