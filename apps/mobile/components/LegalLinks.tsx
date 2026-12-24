import { Platform, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { LEGAL } from '@/lib/env';

// The privacy policy and the terms (docs/plans/ongoing/public-release.md, item 3). Nothing at all where the
// environment has no site serving them yet (LEGAL_SITE in app.config.ts): never a link that leads nowhere.

/** Opens over the app on a phone, in another tab on the web. */
export const openLegal = (url: string) => (Platform.OS === 'web' ? void window.open(url, '_blank', 'noopener') : void WebBrowser.openBrowserAsync(url));

/** Both, on one quiet line. */
export function LegalLinks() {
  if (!LEGAL) return null;
  return (
    <View testID="legal-links" className="mt-4 flex-row flex-wrap items-center justify-center">
      <LegalLink label="Privacidad" url={LEGAL.privacy} />
      <Text className="text-footnote text-muted" accessible={false}>·</Text>
      <LegalLink label="Términos" url={LEGAL.terms} />
    </View>
  );
}

function LegalLink({ label, url }: { label: string; url: string }) {
  return (
    <Text accessibilityRole="link" onPress={() => openLegal(url)} className="px-3 py-3 text-footnote text-muted underline">
      {label}
    </Text>
  );
}
