import { recordFolder } from '@ghostaff/shared';
import { useLocalSearchParams } from 'expo-router';
import { RecordFolderView } from '@/components/memory/RecordFolderView';

// A folder of the whole record (agent-memory.md decision 10).
export default function CarpetaDelRegistro() {
  const { path } = useLocalSearchParams<{ path: string | string[] }>();
  return <RecordFolderView folder={recordFolder(Array.isArray(path) ? path.join('/') : (path ?? ''))} />;
}
