import { Text, View } from 'react-native';
import { LEGAL } from '@/lib/env';
import { openLink } from '@/lib/openLink';

// The privacy policy and the terms (docs/plans/ongoing/public-release.md, item 3). Nothing at all where the
// environment has no site serving them yet (LEGAL_SITE in app.config.ts): never a link that leads nowhere.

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
    <Text accessibilityRole="link" onPress={() => openLink(url)} className="px-3 py-3 text-footnote text-muted underline">
      {label}
    </Text>
  );
}
