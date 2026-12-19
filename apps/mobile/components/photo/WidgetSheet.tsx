import { type Block, blockTitle, describeError } from '@ghostaff/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, View } from 'react-native';
import { ModalTouch } from '@/components/ModalTouch';
import { Archive, Icon, type IconComponent, PencilSimple, SquaresFour } from '@/components/icons';
import { Button, ErrorText, Field } from '@/components/ui';
import { useColorVars } from '@/lib/theme';

// What a held widget offers (agent-photo.md, PR 5), as a held message does (MessageMenu): edit how it looks
// (widget-look.md), ask its agent for a change in your own words, or put it away. And «+»: a new one, also in
// your own words.

export type WidgetSheetFor = { kind: 'menu' | 'change'; block: Block } | { kind: 'create' };

export function WidgetSheet({
  open,
  agentName,
  onAsk,
  onArchive,
  onChange,
  onEdit,
  onClose,
}: {
  open: WidgetSheetFor | null;
  agentName: string;
  /** Sends it to the agent's chat. `title` null asks for a new one. */
  onAsk: (title: string | null, words: string) => Promise<void>;
  onArchive: (block: Block) => Promise<void>;
  onChange: (next: WidgetSheetFor) => void;
  /** Opens its look to edit, by hand (WidgetEditSheet). */
  onEdit?: (block: Block) => void;
  onClose: () => void;
}) {
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) return;
    setWords('');
    setError(null);
  }, [open]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onClose();
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (!busy) onClose();
  };

  let body: ReactNode = null;
  if (open?.kind === 'menu') {
    body = (
      <>
        <Text className="px-1 pb-1 text-footnote text-muted" numberOfLines={2}>
          {blockTitle(open.block)}
        </Text>
        {onEdit ? (
          <Row
            testID="widget-edit"
            icon={SquaresFour}
            label="Editar widget"
            disabled={busy}
            onPress={() => {
              onClose();
              onEdit(open.block);
            }}
          />
        ) : null}
        <Row testID="widget-change" icon={PencilSimple} label="Pedir un cambio" disabled={busy} onPress={() => onChange({ kind: 'change', block: open.block })} />
        <Row testID="widget-archive" icon={Archive} label={busy ? 'Archivando…' : 'Archivar'} disabled={busy} onPress={() => void run(() => onArchive(open.block))} />
      </>
    );
  } else if (open) {
    const title = open.kind === 'change' ? blockTitle(open.block) : null;
    body = (
      <>
        <Text accessibilityRole="header" className="font-display text-title3 text-ink">
          {title === null ? 'Nuevo widget' : 'Pedir un cambio'}
        </Text>
        <Field
          testID="widget-words"
          label={title ?? `¿Qué quieres que te enseñe ${agentName}?`}
          placeholder={title === null ? 'Por ejemplo: cuánta gente nueva llega cada semana' : 'Por ejemplo: por semanas en vez de por meses'}
          value={words}
          onChangeText={setWords}
          maxLength={1000}
          multiline
          autoFocus
          editable={!busy}
        />
        <View className="mt-4">
          <Button testID="widget-send" label={title === null ? 'Crear' : 'Pedir cambio'} busy={busy} disabled={!words.trim()} onPress={() => void run(() => onAsk(title, words))} />
        </View>
      </>
    );
  }

  return (
    <Modal visible={open !== null} transparent animationType="fade" onRequestClose={close}>
      <ModalTouch>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[{ flex: 1 }, themed]}>
          <View className="flex-1 justify-center px-6">
            {/* Behind the sheet, not around it: a screen reader hides what is inside a button. */}
            <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" onPress={close} className="absolute inset-0 bg-black/50" />
            <View testID="widget-sheet" accessibilityViewIsModal className="self-center rounded-2xl bg-surface p-4" style={{ width: '100%', maxWidth: 400 }}>
              {body}
              <ErrorText>{error}</ErrorText>
            </View>
          </View>
        </KeyboardAvoidingView>
      </ModalTouch>
    </Modal>
  );
}

function Row({ testID, icon, label, disabled, onPress }: { testID: string; icon: IconComponent; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" disabled={disabled} onPress={onPress} className="min-h-12 flex-row items-center px-1 active:opacity-60">
      <Icon icon={icon} size={20} />
      <Text className="ml-3 text-base text-ink">{label}</Text>
    </Pressable>
  );
}
