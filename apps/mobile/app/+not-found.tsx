import { router } from 'expo-router';
import { Button, Notice } from '@/components/ui';
import { useDeadEnd } from '@/lib/hooks/useErrorLog';

/** An address no screen answers to: an old link, or one written by hand. */
export default function NotFound() {
  useDeadEnd('page not found');
  return <Notice title="Esta página no existe" body="Puede que el enlace sea antiguo o esté mal escrito." action={<Button label="Ir al inicio" onPress={() => router.replace('/')} />} />;
}
