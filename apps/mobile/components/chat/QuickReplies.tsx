import { Pressable, Text, View } from 'react-native';
import { Check, Icon } from '@/components/icons';
import { selection } from '@/lib/haptics';
import type { QuickPicks } from '@/lib/hooks/useQuickPicks';
import { usePalette } from '@/lib/theme';

/**
 * Answers under Dirección's question (direccion-goes-after-you.md). A question of one: a tap sends
 * that text as the person's message. A question of several: taps mark them and «Enviar» sends them
 * together, with whatever they write in the box. Either way the box stays to write or record, and
 * the line below says so. Shown only under the chat's newest message, while they can still answer.
 */
export function QuickReplies({ options, multiple = false, controls }: { options: string[]; multiple?: boolean; controls: QuickPicks }) {
  const c = usePalette();
  const { picked, busy } = controls;
  return (
    <View testID="quick-replies" className="mt-2.5">
      <View className="flex-row flex-wrap gap-2" accessibilityRole="toolbar" accessibilityLabel="Respuestas rápidas">
        {options.map((o) => {
          const on = picked.includes(o);
          return (
            <Pressable
              key={o}
              accessibilityRole={multiple ? 'checkbox' : 'button'}
              accessibilityState={multiple ? { checked: on, disabled: busy } : { disabled: busy }}
              disabled={busy}
              accessibilityLabel={multiple ? o : `Contestar «${o}»`}
              onPress={() => {
                selection();
                if (multiple) controls.toggle(o);
                else controls.pick(o);
              }}
              className={`min-h-11 flex-row items-center justify-center gap-1.5 rounded-full border px-4 active:opacity-60 ${on ? 'border-accent bg-accent' : 'border-line bg-surface'} ${busy ? 'opacity-50' : ''}`}
            >
              {on ? <Icon icon={Check} size={16} color={c.onAccent} weight="bold" /> : null}
              <Text className={`text-[15px] ${on ? 'font-semibold text-on-accent' : 'text-ink'}`}>{o}</Text>
            </Pressable>
          );
        })}
        {multiple && picked.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Enviar ${picked.length === 1 ? 'la respuesta marcada' : `las ${picked.length} respuestas marcadas`}`}
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            onPress={() => {
              selection();
              controls.sendPicked();
            }}
            className={`min-h-11 justify-center rounded-full bg-chat-accent px-4 active:opacity-80 ${busy ? 'opacity-50' : ''}`}
          >
            <Text className="text-[15px] font-semibold text-on-chat-accent">Enviar</Text>
          </Pressable>
        ) : null}
      </View>
      <Text className="mt-1.5 text-caption text-muted">
        {multiple ? 'Marca las que sean. Puedes añadir algo escribiendo o con un audio.' : 'O contesta escribiendo o con un audio.'}
      </Text>
    </View>
  );
}
