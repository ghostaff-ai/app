import { router } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { close, CloseButton } from '@/components/CloseButton';
import { SpacesList } from '@/components/SpacesList';

// «Tus espacios», the switcher, as a sheet opened from the desktop sidebar
// (components/SpacesList.tsx). On a phone it is the menu under the space's logo (SpacesMenu.tsx).

// iOS presents a screen from a sheet only once the sheet is gone, so a link
// here closes the sheet first and then opens where it points.
function go(path: '/crear-empresa' | '/unirme' | `/espacio-cerrado?id=${string}`) {
  router.back();
  router.push(path);
}

export default function Spaces() {
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pt-6 pb-12">
      <View className="flex-row items-center justify-between px-1">
        <Text accessibilityRole="header" className="font-display text-title2 text-ink">
          Tus espacios
        </Text>
        <CloseButton />
      </View>
      <SpacesList onDone={close} onLeave={go} />
    </ScrollView>
  );
}
