import { router } from 'expo-router';
import type { NativeStackHeaderBackProps } from 'expo-router/native-stack';
import { HeaderBackButton } from 'expo-router/react-navigation';
import { Platform } from 'react-native';
import { FONTS, type Palette } from './palette';

// On the web the native stack draws React Navigation's JS header, whose back
// button is a 30 px square: its hitSlop does nothing in a browser. There it
// gets a 44 px one, the arrow where it was. Phones keep the system's button.
const BACK_TARGET = { minWidth: 44, minHeight: 44, marginHorizontal: 4, marginVertical: 0, alignItems: 'center', justifyContent: 'center' } as const;

function WebBackButton({ canGoBack, tintColor, label, href }: NativeStackHeaderBackProps) {
  if (!canGoBack) return null;
  return <HeaderBackButton tintColor={tintColor} label={label} accessibilityLabel={label} href={href} onPress={() => router.back()} style={BACK_TARGET} />;
}

const webBack = Platform.OS === 'web' ? { headerLeft: WebBackButton } : {};

// The native stack's header, the same on every stack: no line under it, the
// page's own ground, and its title in Rubik.
export const headerFor = (c: Palette) =>
  ({
    headerShadowVisible: false,
    headerStyle: { backgroundColor: c.surface },
    headerTintColor: c.ink,
    headerTitleStyle: { fontFamily: FONTS.display },
    headerBackTitle: 'Atrás',
    ...webBack,
  }) as const;
