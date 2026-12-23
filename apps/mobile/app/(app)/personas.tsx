import { router } from 'expo-router';
import { ScrollView } from 'react-native';
import { PeopleList } from '@/components/PeopleList';
import { ErrorText, Loading, ScreenTitle } from '@/components/ui';
import { useMembers } from '@/lib/hooks/useChat';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// A company's people for an owner held before the tabs (its AI isn't connected): to delete their account
// they first make another of them an owner (components/DeleteAccount.tsx).
export default function PersonasAntesDeEntrar() {
  const { active } = useActiveOrg();
  const { members, loading, error } = useMembers(active?.id ?? null);
  const desktop = useIsDesktop();
  if (!active) return null;
  if (loading && !members.length) return <Loading />;
  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ paddingHorizontal: desktop ? 40 : 20, paddingBottom: 64, paddingTop: desktop ? 40 : 12, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center', gap: 20 }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <ScreenTitle>{active.name}</ScreenTitle>
      <PeopleList space={active} members={members} onOpen={(id) => router.push(`/persona/${id}`)} />
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
