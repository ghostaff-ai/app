import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import { CloudSlash, Icon, WifiSlash } from '@/components/icons';
import { UnderTopBar } from '@/components/UnderTopBar';
import { useAuth } from '@/lib/auth/AuthContext';
import { type Trouble, useFollowConnection, useTrouble } from '@/lib/connection';

// The one place that says the app can't reach the service (lib/connection.ts): a quiet line on top of every screen,
// on a phone and across a computer's window, over what plays. It says only what is true of everything: what is on
// screen may be old. What happens to something being sent is said beside it.

const SAYS: Record<Trouble, string> = { offline: 'Sin conexión.', down: 'Ghostaff no responde.' };
const BACK: Record<Trouble, string> = { offline: 'Ya hay conexión.', down: 'Ghostaff vuelve a responder.' };
const MAY_BE_OLD = 'Esto puede no estar al día.';

const HIDDEN = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } as const;

export function ConnectionLine({ children }: { children: ReactNode }) {
  useFollowConnection();
  const trouble = useTrouble();
  // Signed out there is nothing on screen that could be old.
  const signedIn = !!useAuth().session;
  const line = trouble && (signedIn ? `${SAYS[trouble]} ${MAY_BE_OLD}` : SAYS[trouble]);

  // Said once to a screen reader, when it has finished what it was saying; and that it is over.
  const [said, setSaid] = useState('');
  const last = useRef<Trouble | null>(null);
  useEffect(() => {
    const words = line ?? (last.current && BACK[last.current]);
    last.current = trouble;
    if (!words) return;
    if (Platform.OS === 'web') setSaid(words);
    else AccessibilityInfo.announceForAccessibilityWithOptions(words, { queue: true });
  }, [line, trouble]);

  return (
    <>
      <UnderTopBar
        className="bg-sunk"
        bar={
          trouble ? (
            <View testID="connection-line" className="flex-row items-center justify-center gap-1.5 px-4 py-1.5">
              <Icon icon={trouble === 'offline' ? WifiSlash : CloudSlash} size={15} weight="regular" />
              <Text className="shrink text-footnote text-ink">{line}</Text>
            </View>
          ) : null
        }
      >
        {children}
      </UnderTopBar>
      {/* A browser reads out only what changes inside a region that was already there. */}
      {Platform.OS === 'web' ? (
        <View role="status" aria-live="polite" style={HIDDEN}>
          <Text>{said}</Text>
        </View>
      ) : null}
    </>
  );
}
