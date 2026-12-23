import { DeleteAccount } from '@/components/DeleteAccount';
import { useTabStackScreenTop } from '@/lib/tabs';

export default function BorrarCuenta() {
  return <DeleteAccount top={useTabStackScreenTop()} />;
}
