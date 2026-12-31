import { MAX_LINK } from '@ghostaff/shared';
import type { Handoff } from '@ghostaff/shared/services';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, PanResponder, PixelRatio, Pressable, Text, TextInput, type TextInputInstance, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { close } from '@/components/CloseButton';
import { Icon, Keyboard, LinkSimple } from '@/components/icons';
import { PageControl } from '@/components/navegador/PageControl';
import { Button, ErrorText, Loading, Notice } from '@/components/ui';
import { useHandoff } from '@/lib/hooks/useHandoff';
import { useMinutesLeft } from '@/lib/hooks/useMinutesLeft';
import { KeyboardColumn } from '@/lib/keyboard';
import { fingerTracker } from '@/lib/navegador/gestures';
import { type Keystroke, typing } from '@/lib/navegador/typing';
import { usePalette } from '@/lib/theme';

// The agent's browser tab, live, for the person it asked (browser-live-view.md, «The phone's screen»): the page fills
// the screen under one bar with why, the time left, «Listo» and a quieter «No puedo». Touches on the page go to the
// runner as they happen (lib/navegador/gestures.ts); when the page focuses a field, a hidden input raises the phone's keyboard
// and what is typed goes straight to the runner, only what each key changed (lib/navegador/typing.ts). JavaScript
// only: it ships over the air. A window the page opens takes the page's place, with a way to close it; a `<select>` or
// a date field is answered in the phone's own control, over the page. The keyboard takes its room from the page, which is
// sized again to what is left. A link mailed to the person is pasted in the bar and opens there, not in the phone's browser.

/** Back where the card was: the chat, or the agent's chat when there is nothing to go back to. */
function toChat(agentId: string) {
  if (router.canGoBack()) router.back();
  else router.replace(`/chat/${agentId}`);
}

export default function NavegadorScreen() {
  const { handoff: id } = useLocalSearchParams<{ handoff: string }>();
  const h = useHandoff(id);

  switch (h.state.kind) {
    case 'opening':
      return <Loading />;
    case 'notYours':
      return (
        <Notice
          title="Este navegador no es para ti"
          body="Solo puede abrirlo la persona a la que el agente se lo ha pedido."
          action={<Button label="Volver" variant="secondary" onPress={close} />}
        />
      );
    case 'failed':
      return <Notice title="No se ha podido abrir el navegador" body="Comprueba tu conexión e inténtalo otra vez." action={<Button label="Reintentar" onPress={h.retry} />} />;
    case 'over': {
      const { agentId } = h.state.handoff;
      return <Notice title="Ya ha terminado" action={<Button label="Volver al chat" onPress={() => toChat(agentId)} />} />;
    }
    case 'live':
      return <LiveView handoff={h.state.handoff} h={h} />;
  }
}

function LiveView({ handoff, h }: { handoff: Handoff; h: ReturnType<typeof useHandoff> }) {
  const insets = useSafeAreaInsets();
  const c = usePalette();
  const minutes = useMinutesLeft(handoff.controlUntil ?? handoff.openBy, true);
  const input = useRef<TextInputInstance>(null);
  // The keyboard raised by its button stays up whatever the page's focus says, until the person closes it.
  const keyboardWanted = useRef(false);
  const [keyboardUp, setKeyboardUp] = useState(false);
  // The hidden input keeps what is typed while the keyboard is up; closing it replaces the input by an empty one.
  const [typed, setTyped] = useState(() => ({ input: 0, typing: typing() }));
  const play = (strokes: Keystroke[]) => {
    for (const stroke of strokes) {
      if (stroke.kind === 'text') h.type(stroke.text);
      else h.key(stroke.key);
    }
  };
  // «No puedo» asks why in one line before it ends; null while not asking.
  const [why, setWhy] = useState<string | null>(null);
  // «Pegar enlace» asks for it in the same place; null while it does not.
  const [pasted, setPasted] = useState<string | null>(null);
  const asking = why !== null || pasted !== null;
  const [ending, setEnding] = useState(false);
  const [endFailed, setEndFailed] = useState(false);

  const { focus, control } = h;
  const popup = h.frame?.popup === true;
  useEffect(() => {
    if (h.link === 'opened') setPasted(null);
  }, [h.link]);
  useEffect(() => {
    if (!focus || asking) return;
    if (focus.editable) input.current?.focus();
    else if (!keyboardWanted.current) input.current?.blur();
  }, [focus, asking]);
  // The phone's own control takes the page's place, and its keyboard's.
  useEffect(() => {
    if (control) input.current?.blur();
  }, [control]);
  const password = !!focus?.editable && focus.password;

  // A finger on the page: where it went down (in the page's CSS pixels) and how it moved, until it lifts.
  const touchRef = useRef(h.touch);
  touchRef.current = h.touch;
  const pan = useMemo(() => {
    let start = { x: 0, y: 0 };
    const finger = fingerTracker((input) => touchRef.current(input));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        start = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
        finger.down(start.x, start.y);
      },
      onPanResponderMove: (_e, g) => finger.move(start.x + g.dx, start.y + g.dy),
      onPanResponderRelease: () => finger.up(),
      onPanResponderTerminate: () => finger.cancel(),
    });
  }, []);

  const end = async (o: { done: boolean; reason?: string }) => {
    setEnding(true);
    setEndFailed(false);
    try {
      await h.finish(o);
      toChat(handoff.agentId);
    } catch {
      setEndFailed(true);
      setEnding(false);
    }
  };

  const toggleKeyboard = () => {
    if (keyboardUp) {
      keyboardWanted.current = false;
      input.current?.blur();
    } else {
      keyboardWanted.current = true;
      input.current?.focus();
    }
  };

  const reason = why?.trim();
  const url = pasted?.trim();
  const openPasted = () => {
    if (url && h.link !== 'sending') h.openLink(url);
  };

  return (
    <KeyboardColumn padsSafeArea>
      <View className="flex-1 bg-surface" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View className="border-b border-line px-4 py-2">
          <View className="flex-row items-center">
            <View className="flex-1 pr-2">
              <Text numberOfLines={2} className="text-footnote font-semibold text-ink">
                {handoff.motivo}
              </Text>
              <Text accessibilityLiveRegion="polite" className="mt-0.5 text-caption text-muted">
                {h.reconnecting ? 'Reconectando…' : popup ? `Ventana nueva · ${minutes} min` : `Te queda ${minutes} min`}
              </Text>
            </View>
            {asking ? null : (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={keyboardUp ? 'Cerrar el teclado' : 'Abrir el teclado'}
                  onPress={toggleKeyboard}
                  className="h-11 w-11 items-center justify-center rounded-full active:opacity-60"
                >
                  <Icon icon={Keyboard} size={22} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pegar enlace"
                  onPress={() => {
                    h.forgetLink();
                    setPasted('');
                  }}
                  className="h-11 w-11 items-center justify-center rounded-full active:opacity-60"
                >
                  <Icon icon={LinkSimple} size={22} />
                </Pressable>
                {/* In place of «No puedo», never beside the page: the page's height is the one it was sized to. */}
                {popup ? (
                  <Button label="Cerrar" variant="plain" size="small" onPress={h.closeWindow} />
                ) : (
                  <Button label="No puedo" variant="plain" size="small" disabled={ending} onPress={() => setWhy('')} />
                )}
                <Button label="Listo" size="small" busy={ending} onPress={() => void end({ done: true })} />
              </>
            )}
          </View>
          {why !== null ? (
            <View className="mt-2 flex-row items-center">
              <TextInput
                accessibilityLabel="Por qué no puedes (opcional)"
                placeholder="Por qué no puedes (opcional)"
                placeholderTextColor={c.muted}
                value={why}
                onChangeText={setWhy}
                maxLength={200}
                autoFocus
                submitBehavior="blurAndSubmit"
                onSubmitEditing={() => void end(reason ? { done: false, reason } : { done: false })}
                className="mr-1 h-11 flex-1 rounded-xl bg-sunk px-3 text-base text-ink"
              />
              <Button label="Seguir" variant="plain" size="small" disabled={ending} onPress={() => setWhy(null)} />
              <Button label="Devolver" size="small" busy={ending} onPress={() => void end(reason ? { done: false, reason } : { done: false })} />
            </View>
          ) : null}
          {pasted !== null ? (
            <>
              <View className="mt-2 flex-row items-center">
                <TextInput
                  accessibilityLabel="Enlace que te ha llegado"
                  placeholder="Pega el enlace del correo"
                  placeholderTextColor={c.muted}
                  value={pasted}
                  onChangeText={setPasted}
                  maxLength={MAX_LINK}
                  autoFocus
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  submitBehavior="submit"
                  onSubmitEditing={openPasted}
                  className="mr-1 h-11 flex-1 rounded-xl bg-sunk px-3 text-base text-ink"
                />
                <Button label="Cancelar" variant="plain" size="small" onPress={() => setPasted(null)} />
                <Button label="Abrir" size="small" disabled={!url} busy={h.link === 'sending'} onPress={openPasted} />
              </View>
              {h.link === 'refused' ? <ErrorText>Ese enlace no es de la web que tienes abierta.</ErrorText> : null}
              {h.link === 'lost' ? <ErrorText>No se ha podido abrir. Inténtalo otra vez.</ErrorText> : null}
            </>
          ) : null}
          {endFailed ? <ErrorText>No se ha podido terminar. Inténtalo otra vez.</ErrorText> : null}
        </View>

        <View className="flex-1">
          <View
            testID="navegador-pagina"
            accessibilityLabel="La página del agente"
            className="flex-1 overflow-hidden bg-sunk"
            onLayout={(e) => {
              const { width, height } = e.nativeEvent.layout;
              h.setScreen({ width: Math.floor(width), height: Math.floor(height), dpr: PixelRatio.get() });
            }}
            {...pan.panHandlers}
          >
            {h.frame && h.screen ? (
              <Image
                testID="navegador-frame"
                source={{ uri: h.frame.uri }}
                style={{ width: h.screen.width, height: (h.screen.width * h.frame.height) / h.frame.width }}
                resizeMode="stretch"
                fadeDuration={0}
              />
            ) : (
              <View className="flex-1 items-center justify-center">
                <ActivityIndicator />
              </View>
            )}
          </View>
          {control ? (
            <PageControl
              key={control.id}
              control={control}
              onChoose={(options) => h.answerControl({ options })}
              onFill={(value) => h.answerControl({ value })}
              onCancel={() => h.answerControl(null)}
            />
          ) : null}
        </View>

        {/* The phone's keyboard for the page: never drawn, what each key changes sent as it comes. */}
        <TextInput
          key={typed.input}
          ref={input}
          accessibilityLabel="Escribir en la página"
          style={{ position: 'absolute', left: 0, bottom: 0, width: 1, height: 1, opacity: 0 }}
          caretHidden
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          secureTextEntry={password}
          autoComplete={password ? 'current-password' : 'off'}
          submitBehavior="submit"
          onChangeText={(text) => play(typed.typing.changed(text))}
          onKeyPress={(e) => {
            const k = e.nativeEvent.key;
            if (k === 'Backspace') play(typed.typing.backspace());
            if (k !== 'Tab') return;
            e.preventDefault();
            h.key(k);
          }}
          onSubmitEditing={() => h.key('Enter')}
          onFocus={() => setKeyboardUp(true)}
          onBlur={() => {
            keyboardWanted.current = false;
            setKeyboardUp(false);
            setTyped((t) => ({ input: t.input + 1, typing: typing() }));
          }}
        />
      </View>
    </KeyboardColumn>
  );
}
