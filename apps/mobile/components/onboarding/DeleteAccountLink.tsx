import { router } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/components/ui';

// «Borrar mi cuenta» on each step that holds someone before the tabs (leave-and-export.md): «Tu cuenta» is
// inside them, and whoever has an account can delete it. Quieter than anything else on the step.
export function DeleteAccountLink() {
  return (
    <View className="self-center">
      <Button testID="delete-account" label="Borrar mi cuenta" variant="plain" size="small" onPress={() => router.push('/borrar-cuenta')} />
    </View>
  );
}
