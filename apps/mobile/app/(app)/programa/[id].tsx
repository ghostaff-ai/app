import { type Episode, episodeLength, heardFraction, isHalfHeard, isNewEpisode, numberedTitle, type Program, wholeMinutes } from '@ghostaff/shared';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { ChatMenu } from '@/components/chat/ChatMenu';
import { Bell, Check, Icon, Pause, PencilSimple, Play, Trash } from '@/components/icons';
import { Cover } from '@/components/player/controls';
import { openFullPlayer } from '@/components/player/NowPlaying';
import { Button, ErrorText, Field, ListSection, Loading, Notice, Segmented } from '@/components/ui';
import { personColour } from '@/lib/chat';
import { shortDate } from '@/lib/format';
import { selection } from '@/lib/haptics';
import { useMyLevels } from '@/lib/hooks/useChat';
import { type BellBlock, useProgramBell } from '@/lib/hooks/useProgramBell';
import { episodeTrack, usePrograms } from '@/lib/hooks/usePrograms';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { player, usePlayer } from '@/lib/player';
import { usePalette } from '@/lib/theme';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// A programme's page (escuchar.md, decision 2; drawn closer to Spotify's show page, Álvaro 2026-12-18):
// its cover with its name and description beside it (Álvaro, 2026-12-19), and the episodes newest first,
// with the language as a filter beside «Episodios» when they come in more than one (Álvaro, 2026-12-19).
// An episode tapped starts playing and raises the full player from the bottom; the one already playing just
// raises it. Each episode (Álvaro, 2026-12-22): its number and day, its title, what it is about, and at the foot
// where you are in it, with a small play at the right. An episode plays in the app's one player, on top. Who may talk
// to its agent may rename it and delete an episode (decision 6), from the three dots at the top; the agent
// never deletes one. The bell beside the dots, filled while on, tells the person of each new episode (decision 9).

export default function ProgramScreen() {
  const { id, episodio, comentario } = useLocalSearchParams<{ id: string; episodio?: string; comentario?: string }>();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const { programs, loading, error, reload, rename, remove } = usePrograms(orgId);
  const { levels } = useMyLevels(orgId);
  const desktop = useIsDesktop();
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const program = programs.find((p) => p.id === id) ?? null;
  // A push about a comment: its episode in the full player, without a sound, at the comment. Once: the link is spent.
  const linked = program?.episodes.find((e) => e.id === episodio);
  useEffect(() => {
    if (!program || !linked) return;
    player.cue(episodeTrack(program, linked, linked.progress?.lang ?? null));
    openFullPlayer(comentario);
    router.setParams({ episodio: undefined, comentario: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked?.id, comentario]);
  const close = () => (router.canGoBack() ? router.back() : router.navigate('/decisiones'));

  if (!program) {
    if (loading) return <Loading />;
    return (
      <Notice
        title={error ? 'No hemos podido abrir el programa' : 'Este programa ya no está'}
        body={error ?? 'Puede que se haya borrado su último episodio.'}
        action={<Button label="Volver" variant="secondary" onPress={close} />}
      />
    );
  }
  return <ProgramPage program={program} canEdit={levels[program.agentId] === 'talk'} desktop={desktop} error={error} onRename={(name) => rename(program.id, name)} onDelete={remove} />;
}

function ProgramPage({
  program,
  canEdit,
  desktop,
  error,
  onRename,
  onDelete,
}: {
  program: Program;
  canEdit: boolean;
  desktop: boolean;
  error: string | null;
  onRename: (name: string) => Promise<boolean>;
  onDelete: (episodeId: string) => Promise<boolean>;
}) {
  const langs = useMemo(() => [...new Set(program.episodes.flatMap((e) => e.audios.map((a) => a.lang)))], [program]);
  // The language last heard in it, else its newest episode's first.
  const [lang, setLang] = useState<string>(() => program.episodes.find((e) => e.progress?.lang)?.progress?.lang ?? program.episodes[0]!.audios[0]!.lang);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const bell = useProgramBell(program.id, program.orgId);
  // The same episode again goes on from where it is (player.play).
  const play = (e: Episode) => {
    void player.play(episodeTrack(program, e, lang));
    openFullPlayer();
  };

  return (
    <KeyboardScroll
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingTop: desktop ? 32 : 8,
        paddingBottom: 48,
        maxWidth: 880,
        width: '100%',
        alignSelf: 'center',
      }}
    >
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <View className="flex-row items-center">
              <BellButton name={program.name} on={bell.on} onPress={bell.toggle} />
              {canEdit ? (
                <ChatMenu
                  items={[
                    {
                      key: 'rename',
                      title: 'Cambiar el nombre',
                      icon: PencilSimple,
                      onPress: () => setRenaming(true),
                    },
                    {
                      key: 'delete',
                      title: 'Borrar episodios',
                      icon: Trash,
                      onPress: () => setDeleting(true),
                    },
                  ]}
                />
              ) : null}
            </View>
          ),
        }}
      />
      {/* The cover with its name and description beside it, as Spotify's show page, so the episodes start higher (Álvaro, 2026-12-18 and 12-19). */}
      <View className={`flex-row items-center ${desktop ? 'gap-7' : 'gap-4'}`}>
        <Cover path={program.cover} colour={personColour(program.agentId)} size={desktop ? 180 : 112} />
        <View className="flex-1">
          <Text accessibilityRole="header" numberOfLines={3} className={`font-display text-ink ${desktop ? 'text-[30px] leading-9' : 'text-[24px] leading-7'}`}>
            {program.name}
          </Text>
          {program.description ? (
            <Text testID="program-description" numberOfLines={4} className={`mt-2 text-muted ${desktop ? 'text-[15px] leading-5' : 'text-footnote'}`}>
              {program.description}
            </Text>
          ) : null}
        </View>
      </View>
      {renaming ? <Rename name={program.name} onRename={onRename} onDone={() => setRenaming(false)} /> : null}
      <ErrorText>{error ?? bell.error}</ErrorText>
      {bell.block ? <BellBlocked why={bell.block} onAllow={bell.allow} /> : null}
      <ListSection
        header={
          <View className="mb-3 flex-row items-center justify-between gap-3 px-1">
            <Text accessibilityRole="header" className="font-display text-title3 text-ink">
              Episodios
            </Text>
            {deleting ? (
              <Button testID="episodes-done" label="Hecho" variant="plain" size="small" onPress={() => setDeleting(false)} />
            ) : langs.length > 1 ? (
              <Segmented
                label="Idioma"
                value={lang}
                onChange={setLang}
                options={langs.map((l) => ({
                  value: l,
                  label: l.toUpperCase(),
                  accessibilityLabel: `Escuchar en ${l.toUpperCase()}`,
                }))}
              />
            ) : null}
          </View>
        }
      >
        {program.episodes.map((e) => (
          <EpisodeRow key={e.id} episode={e} lang={lang} onPlay={() => play(e)} onDelete={canEdit && deleting ? () => onDelete(e.id) : undefined} />
        ))}
      </ListSection>
    </KeyboardScroll>
  );
}

function BellButton({ name, on, onPress }: { name: string; on: boolean | null; onPress: () => void }) {
  const c = usePalette();
  // Not read yet: its place is kept, so the dots beside it don't move.
  if (on === null) return <View className="h-11 w-11" />;
  return (
    <Pressable
      testID="program-bell"
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`Avisarme de los episodios nuevos de ${name}`}
      onPress={() => {
        selection();
        onPress();
      }}
      hitSlop={6}
      className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
    >
      <Icon icon={Bell} size={22} color={c.ink} weight={on ? 'fill' : 'light'} />
    </Pressable>
  );
}

const BLOCKED: Record<BellBlock, { text: string; action: string }> = {
  phone: { text: 'Este móvil no deja que Ghostaff te avise.', action: 'Abrir ajustes' },
  'phone-not-asked': { text: 'Este móvil aún no deja que Ghostaff te avise.', action: 'Permitir' },
  paused: { text: 'Tienes todos los avisos apagados.', action: 'Cambiarlo' },
  space: { text: 'Tienes apagados los avisos de este espacio.', action: 'Cambiarlo' },
};

/** The bell is on, and nothing would come: why, and the way to fix it. */
function BellBlocked({ why, onAllow }: { why: BellBlock; onAllow: () => Promise<void> }) {
  const { text, action } = BLOCKED[why];
  const fix = () => {
    if (why === 'phone') void Linking.openSettings();
    else if (why === 'phone-not-asked') void onAllow();
    else router.push('/empresa/notificaciones');
  };
  return (
    <View testID="bell-blocked" className="mt-4 flex-row items-center gap-3">
      <Text className="flex-1 text-footnote text-muted">{text}</Text>
      <Button label={action} variant="plain" size="small" onPress={fix} />
    </View>
  );
}

/** Where the person is in it: from the player while it is the one playing, else as it was kept. */
function useEpisodeState(e: Episode, lang: string): {
  playing: boolean;
  state: 'playing' | 'half' | 'heard' | 'new';
  fraction: number | null;
  /** What is written of its length: all of it while new, what is left while halfway. */
  time: string | null;
} {
  const mine = usePlayer((s) => s.track?.episode?.id === e.id);
  const playing = usePlayer((s) => s.track?.episode?.id === e.id && s.playing);
  const live = usePlayer((s) => (s.track?.episode?.id === e.id && s.duration > 0 ? Math.min(1, s.at / s.duration) : null));
  const liveLeft = usePlayer((s) => (s.track?.episode?.id === e.id && s.duration > 0 ? wholeMinutes(Math.max(0, s.duration - s.at) * 1000) : null));
  const left = (n: number | null) => (n === null ? null : n === 1 ? 'Queda 1 min' : `Quedan ${n} min`);
  if (playing || (mine && live)) return { playing, state: playing ? 'playing' : 'half', fraction: live, time: left(liveLeft) };
  if (e.progress?.heard) return { playing, state: 'heard', fraction: null, time: null };
  const length = episodeLength(e, lang);
  if (isHalfHeard(e)) {
    const fraction = heardFraction(e);
    const whole = e.progress!.durationMs ?? episodeLength(e, e.progress!.lang);
    return { playing, state: 'half', fraction, time: whole ? left(wholeMinutes(Math.max(0, whole - e.progress!.positionMs))) : null };
  }
  return { playing, state: 'new', fraction: null, time: length ? `${wholeMinutes(length)} min` : null };
}

const SPOKEN = {
  playing: 'sonando',
  half: 'a medias',
  heard: 'escuchado',
  new: 'nuevo',
} as const;

function EpisodeRow({ episode: e, lang, onPlay, onDelete }: { episode: Episode; lang: string; onPlay: () => void; onDelete?: () => Promise<boolean> }) {
  const c = usePalette();
  const { playing, state, fraction, time } = useEpisodeState(e, lang);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const spoken = [SPOKEN[state], time?.toLowerCase()].filter(Boolean).join(', ');
  return (
    <View className="border-b border-line p-4" testID={`episode-row-${e.publishedOn}`}>
      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${playing ? 'Abrir' : 'Escuchar'} «${numberedTitle(e)}», ${shortDate(e.publishedOn)}, ${spoken}`}
          accessibilityHint={e.summary}
          onPress={playing ? () => openFullPlayer() : onPlay}
          className="active:opacity-70"
        >
          <Text testID="episode-number" className="text-footnote text-muted">
            {`Episodio ${e.number} · ${shortDate(e.publishedOn)}`}
          </Text>
          <Text className={`mt-0.5 font-display text-[17px] leading-[22px] ${state === 'heard' ? 'text-muted' : 'text-ink'}`} numberOfLines={2}>
            {e.title}
          </Text>
          <Text testID="episode-summary" className="mt-0.5 text-[14px] leading-[19px] text-muted" numberOfLines={3}>
            {e.summary}
          </Text>
          {/* Where you are in it; the play at its right is drawn over this line's end. */}
          <View className="mt-1.5 min-h-8 flex-row items-center gap-2 pr-12">
            {state === 'new' ? <View testID="episode-new" style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} /> : null}
            {state === 'heard' ? <Icon icon={Check} size={14} color={c.muted} weight="bold" /> : null}
            {fraction !== null ? (
              <View testID="episode-progress" className="h-1 overflow-hidden rounded-full bg-sunk" style={{ width: 72 }}>
                <View testID="episode-progress-fill" className="h-1 rounded-full bg-ink" style={{ width: `${Math.max(4, Math.round(fraction * 100))}%` }} />
              </View>
            ) : null}
            <Text testID="episode-time" className="text-footnote text-muted">
              {state === 'heard' ? 'Escuchado' : (time ?? (state === 'half' ? 'A medias' : state === 'new' ? 'Nuevo' : 'Sonando'))}
            </Text>
          </View>
        </Pressable>
        {onDelete ? (
          <Pressable
            testID={`episode-delete-${e.publishedOn}`}
            accessibilityRole="button"
            accessibilityLabel={`Borrar «${numberedTitle(e)}»`}
            onPress={() => setAsking(true)}
            className="absolute -bottom-1.5 -right-1.5 h-11 w-11 items-center justify-center active:opacity-60"
          >
            <Icon icon={Trash} size={20} color={c.no} />
          </Pressable>
        ) : playing ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pausar"
            onPress={player.pause}
            className="absolute -bottom-1.5 -right-1.5 h-11 w-11 items-center justify-center active:opacity-60"
          >
            <PlayMark icon={Pause} fill={c.ink} colour={c.surface} />
          </Pressable>
        ) : (
          // Only drawn: the whole row plays it, so a tap here goes through to it.
          <View pointerEvents="none" className="absolute bottom-0 right-0">
            <PlayMark icon={Play} fill={c.sunk} colour={c.ink} />
          </View>
        )}
      </View>
      {asking && onDelete ? (
        <View className="mt-3 flex-row flex-wrap items-center gap-3">
          <Text className="flex-1 text-footnote text-ink">¿Borrar este episodio? Desaparece para todos.</Text>
          <Button label="Cancelar" variant="plain" size="small" onPress={() => setAsking(false)} />
          <Button
            label="Borrar"
            variant="danger"
            size="small"
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              await onDelete();
              setBusy(false);
              setAsking(false);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

function PlayMark({ icon, fill, colour }: { icon: typeof Play; fill: string; colour: string }) {
  return (
    <View className="h-8 w-8 items-center justify-center rounded-full" style={{ backgroundColor: fill }}>
      <Icon icon={icon} size={12} color={colour} weight="fill" />
    </View>
  );
}

function Rename({ name, onRename, onDone }: { name: string; onRename: (name: string) => Promise<boolean>; onDone: () => void }) {
  const [value, setValue] = useState(name);
  // The new name shows at once (usePrograms); refused, the old one comes back with why.
  const save = () => {
    if (!value.trim() || value.trim() === name) return;
    onDone();
    void onRename(value);
  };
  return (
    <View className="mt-5">
      <Field label="Nombre del programa" value={value} onChangeText={setValue} maxLength={80} autoFocus onSubmitEditing={save} returnKeyType="done" />
      <View className="mt-3 flex-row justify-end gap-3">
        <Button label="Cancelar" variant="plain" size="small" onPress={onDone} />
        <Button label="Guardar" size="small" disabled={!value.trim() || value.trim() === name} onPress={save} />
      </View>
    </View>
  );
}
