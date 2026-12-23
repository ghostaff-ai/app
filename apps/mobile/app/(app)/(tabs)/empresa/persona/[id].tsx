import { PersonPage } from '@/components/PersonPage';
import { useTabStackScreenTop } from '@/lib/tabs';

export default function Persona() {
  return <PersonPage top={useTabStackScreenTop()} />;
}
