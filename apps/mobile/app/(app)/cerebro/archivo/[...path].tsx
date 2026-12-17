import { recordFilePath } from '@ghostaff/shared';
import { useLocalSearchParams } from 'expo-router';
import { RecordFileView } from '@/components/memory/RecordFileView';

// One file of the whole record, read-only (agent-memory.md decisions 10 and 13).
export default function ArchivoDelRegistro() {
  const { path } = useLocalSearchParams<{ path: string | string[] }>();
  return <RecordFileView path={recordFilePath(Array.isArray(path) ? path.join('/') : (path ?? ''))} />;
}
