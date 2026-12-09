import type { ReactNode } from 'react';
import { ScrollView, Switch } from 'react-native';
import { ListRow } from '@/components/ui';
import { selection } from '@/lib/haptics';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useTabStackScreenTop } from '@/lib/tabs';

/** A page of «Notificaciones» under Tu cuenta: laid out as Tu cuenta is, in Empresa's stack. */
export function PushPage({ children }: { children: ReactNode }) {
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 64,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      contentInsetAdjustmentBehavior="automatic"
    >
      {children}
    </ScrollView>
  );
}

/** One push switch as a row: the title says what, the switch whether. */
export function PushSwitchRow({
  title,
  subtitle,
  on,
  onChange,
  testID,
}: {
  title: string;
  subtitle?: string;
  on: boolean;
  onChange: (on: boolean) => void;
  testID: string;
}) {
  return (
    <ListRow
      title={title}
      subtitle={subtitle}
      trailing={
        <Switch
          testID={testID}
          accessibilityLabel={title}
          value={on}
          onValueChange={(next) => {
            selection();
            onChange(next);
          }}
        />
      }
    />
  );
}
