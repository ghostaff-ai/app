import { memoryPath } from '@ghostaff/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { MemoryNoteView } from '@/components/memory/MemoryNoteView';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// One file of the organisation's memory (business-brain.md): what a reply links to when it says
// where it filed something or where a fact comes from, and what «Notas de la empresa» and Cerebro open.
// Owners correct and forget it here.

export default function Recuerdo() {
  const { path: raw } = useLocalSearchParams<{ path: string | string[] }>();
  const path = memoryPath(Array.isArray(raw) ? raw.join('/') : (raw ?? ''));
  const { active } = useActiveOrg();
  return (
    <MemoryNoteView
      source={active ? { orgId: active.id } : null}
      path={path}
      back={{ label: 'Ver las notas', onPress: () => router.replace('/cerebro/notas') }}
      canEdit={active?.role === 'owner'}
    />
  );
}
