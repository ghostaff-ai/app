import { DeleteAccount } from '@/components/DeleteAccount';

// For whoever a step of the way in holds before the tabs, where «Tu cuenta» is: opened from each of those steps
// (DeleteAccountLink).
export default function BorrarCuentaAntesDeEntrar() {
  return <DeleteAccount people="/personas" />;
}
