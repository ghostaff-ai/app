import { router, Stack, useLocalSearchParams } from 'expo-router';
import { MilestoneForm } from '@/components/plan/MilestoneForm';

// A milestone as a page over the tab (plan/hito, `?id=` to change one): on a phone, and wherever the board isn't
// there to open it as a dialog. The form itself is components/plan/MilestoneForm.tsx.

export default function Milestone() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <>
      <Stack.Screen options={{ title: id ? 'Editar hito' : 'Nuevo hito' }} />
      <MilestoneForm id={id ?? null} onDone={() => router.back()} />
    </>
  );
}
