import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Bubble, Stamp } from '@/components/chat/Bubble';
import { DayPill } from '@/components/chat/FloatingDay';
import { WallpaperPicture } from '@/components/chat/Wallpaper';
import { ArrowCounterClockwise, Check, Icon, ImageSquare } from '@/components/icons';
import { Announced, ListRow, ListSection, RowIcon, Segmented } from '@/components/ui';
import { selection } from '@/lib/haptics';
import { DESKTOP_CONTENT_MAX_WIDTH } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette, useScheme } from '@/lib/theme';
import { COLOURS, DIMS, DRAWINGS, tonesOf, type Wallpaper } from '@/lib/wallpapers';
import { pickWallpaperPhoto } from '@/lib/wallpaperPhoto';
import { EVERY_CHAT, generalChat, setWallpaper, setWallpaperPhoto, useWallpaper } from '@/lib/wallpaperStore';

// A chat's background (docs/decisions/chat-wallpapers.md): the one for every chat, from «Tu cuenta», or with
// `?chat=general` or `?chat=<agent>` that chat's own, from its info. A preview, then what it can be; a tap applies
// at once, and nothing leaves the device.

export default function Fondo() {
  const { chat } = useLocalSearchParams<{ chat?: string }>();
  const { active } = useActiveOrg();
  const slot = !chat ? EVERY_CHAT : chat === 'general' ? generalChat(active?.id ?? '') : chat;
  const { wallpaper, own } = useWallpaper(slot);
  const scheme = useScheme();
  const c = usePalette();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { photo } = wallpaper;

  const keep = async (work: () => Promise<void>, problem: string) => {
    setError(null);
    try {
      await work();
    } catch {
      setError(problem);
    }
  };
  const apply = (next: Wallpaper | null) => void keep(() => setWallpaper(slot, next), 'No se ha podido guardar en este dispositivo. Sigue el fondo de antes.');
  const draw = (next: Partial<Wallpaper>) => {
    selection();
    apply({ drawing: wallpaper.drawing, colour: wallpaper.colour, ...next });
  };
  const choosePhoto = async () => {
    if (busy) return;
    setBusy(true);
    await keep(async () => {
      const picked = await pickWallpaperPhoto();
      if (picked) await setWallpaperPhoto(slot, picked);
    }, 'No se ha podido guardar la foto. Sigue el fondo de antes.');
    setBusy(false);
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 48, width: '100%', maxWidth: DESKTOP_CONTENT_MAX_WIDTH, alignSelf: 'center' }}>
      <Stack.Screen options={{ title: chat ? 'Fondo de este chat' : 'Fondo de los chats' }} />
      <Preview wallpaper={wallpaper} />

      <Header title="Dibujo" chosen={photo ? null : DRAWINGS.find((d) => d.id === wallpaper.drawing)?.name} />
      <View accessibilityRole="radiogroup" accessibilityLabel="Dibujo" className="flex-row gap-2">
        {DRAWINGS.map((d) => {
          const on = !photo && d.id === wallpaper.drawing;
          return (
            <Pressable key={d.id} testID={`drawing-${d.id}`} accessibilityRole="radio" accessibilityLabel={d.name} accessibilityState={{ checked: on }} onPress={() => draw({ drawing: d.id })} className="flex-1 active:opacity-70">
              <View className={`w-full rounded-xl border-2 p-0.5 ${on ? 'border-accent' : 'border-transparent'}`}>
                <View className="overflow-hidden rounded-lg border border-line" style={{ height: 76 }}>
                  <WallpaperPicture wallpaper={{ drawing: d.id, colour: wallpaper.colour }} scale={0.6} />
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>

      <Header title="Color" chosen={photo ? null : COLOURS.find((o) => o.id === wallpaper.colour)?.name} />
      <View accessibilityRole="radiogroup" accessibilityLabel="Color" className="flex-row flex-wrap gap-3">
        {COLOURS.map((colour) => {
          const on = !photo && colour.id === wallpaper.colour;
          return (
            <Pressable key={colour.id} testID={`colour-${colour.id}`} accessibilityRole="radio" accessibilityLabel={colour.name} accessibilityState={{ checked: on }} onPress={() => draw({ colour: colour.id })} className={`h-12 w-12 rounded-full border-2 p-0.5 active:opacity-70 ${on ? 'border-accent' : 'border-transparent'}`}>
              <View className="flex-1 items-center justify-center rounded-full border border-line" style={{ backgroundColor: tonesOf(colour.id, scheme).stroke }}>
                {on ? <Icon icon={Check} size={18} color={c.ink} weight="bold" /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      <ListSection footer="Solo lo ves tú, y solo en este dispositivo.">
        <ListRow testID="wallpaper-photo-pick" leading={<RowIcon icon={ImageSquare} />} title={photo ? 'Cambiar la foto' : 'Elegir una foto'} subtitle={busy ? 'Preparando la foto…' : null} chevron onPress={() => void choosePhoto()} />
        {chat && own ? <ListRow testID="wallpaper-use-general" leading={<RowIcon icon={ArrowCounterClockwise} />} title="Usar el fondo general" onPress={() => apply(null)} /> : null}
      </ListSection>
      {error ? <Announced className="mt-3 px-4 text-footnote text-no">{error}</Announced> : null}

      {photo ? (
        <>
          <Header title="Oscurecer la foto" />
          <Segmented
            stretch
            label="Oscurecer la foto"
            options={DIMS.map((d, i) => ({ value: String(i), label: d.name, testID: `dim-${i}` }))}
            value={String(photo.dim)}
            onChange={(v) => apply({ ...wallpaper, photo: { ...photo, dim: Number(v) } })}
          />
        </>
      ) : null}
    </ScrollView>
  );
}

/** Over a group of options, with the name of the one chosen. */
function Header({ title, chosen }: { title: string; chosen?: string | null }) {
  return (
    <Text accessibilityRole="header" className="mb-2 mt-6 px-4 text-footnote font-medium text-muted">
      {title}
      {chosen ? <Text className="text-ink">{`  ${chosen}`}</Text> : null}
    </Text>
  );
}

/** The chosen one with a chat's own bubbles on top. */
function Preview({ wallpaper }: { wallpaper: Wallpaper }) {
  return (
    <View testID="wallpaper-preview" accessible accessibilityRole="image" accessibilityLabel="Así se ve un chat con este fondo" pointerEvents="none" className="overflow-hidden rounded-2xl border border-line py-3">
      <WallpaperPicture wallpaper={wallpaper} />
      <View className="items-center">
        <DayPill label="Hoy" />
      </View>
      <Bubble mine={false} tail stamp={<Stamp time="10:02" mine={false} />}>
        <Text className="text-base leading-[22px] text-ink">¿Te preparo el resumen de la semana?</Text>
      </Bubble>
      <Bubble mine tail stamp={<Stamp time="10:04" mine ticks="read" />}>
        <Text className="text-base leading-[22px] text-ink">Sí, y dime qué queda pendiente</Text>
      </Bubble>
      <Bubble mine={false} tail stamp={<Stamp time="10:04" mine={false} />}>
        <Text className="text-base leading-[22px] text-ink">Hecho. Quedan dos cosas para el lunes.</Text>
      </Bubble>
    </View>
  );
}
