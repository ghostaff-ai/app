import { type Episode, heardFraction, isHalfHeard, isNewEpisode, numberedTitle, type Program } from '@ghostaff/shared';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChatMenu } from '@/components/chat/ChatMenu';
import { Icon, Pause, PencilSimple, Play, Trash } from '@/components/icons';
import { Cover, openFullPlayer } from '@/components/player/NowPlaying';
import { Button, ErrorText, Field, ListSection, Loading, Notice, Segmented } from '@/components/ui';
import { personColour } from '@/lib/chat';
import { shortDate } from '@/lib/format';
import { useMyLevels } from '@/lib/hooks/useChat';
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
// raises it. Each episode: its number and title, under it a dot while new, a line of how far you got while halfway or «Escuchado»
// once heard, and its day at the far right. An episode plays in the app's one player, on top. Who may talk
// to its agent may rename it and delete an episode (decision 6), from the three dots at the top; the agent
// never deletes one.

export default function ProgramScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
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
          headerRight: canEdit
            ? () => (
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
              )
            : undefined,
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
      <ErrorText>{error}</ErrorText>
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
          <EpisodeRow key={e.id} episode={e} onPlay={() => play(e)} onDelete={canEdit && deleting ? () => onDelete(e.id) : undefined} />
        ))}
      </ListSection>
    </KeyboardScroll>
  );
}

/** Where the person is in it: from the player while it is the one playing, else as it was kept. */
function useEpisodeState(e: Episode): {
  playing: boolean;
  state: 'playing' | 'half' | 'heard' | 'new' | 'none';
  fraction: number | null;
} {
  const mine = usePlayer((s) => s.track?.episode?.id === e.id);
  const playing = usePlayer((s) => s.track?.episode?.id === e.id && s.playing);
  const fraction = usePlayer((s) => (s.track?.episode?.id === e.id && s.duration > 0 ? Math.min(1, s.at / s.duration) : null));
  if (playing) return { playing, state: 'playing', fraction };
  if (mine && fraction) return { playing, state: 'half', fraction };
  if (e.progress?.heard) return { playing, state: 'heard', fraction: null };
  if (isNewEpisode(e)) return { playing, state: 'new', fraction: null };
  // Left halfway before: the line from its kept length; a place kept before lengths were, «A medias» in words.
  if (isHalfHeard(e)) return { playing, state: 'half', fraction: heardFraction(e) };
  return { playing, state: 'none', fraction: null };
}

const SPOKEN = {
  playing: 'sonando',
  half: 'a medias',
  heard: 'escuchado',
  new: 'nuevo',
  none: '',
} as const;

function EpisodeRow({ episode: e, onPlay, onDelete }: { episode: Episode; onPlay: () => void; onDelete?: () => Promise<boolean> }) {
  const c = usePalette();
  const { playing, state, fraction } = useEpisodeState(e);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const spoken = SPOKEN[state];
  return (
    <View className="border-b border-line px-4 py-3.5" testID={`episode-row-${e.publishedOn}`}>
      <View className="flex-row items-center gap-1">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${playing ? 'Abrir' : 'Escuchar'} «${numberedTitle(e)}», ${shortDate(e.publishedOn)}${spoken ? `, ${spoken}` : ''}`}
          onPress={playing ? openFullPlayer : onPlay}
          className="flex-1 flex-row items-center gap-3.5 active:opacity-70"
        >
          <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: playing ? c.ink : c.sunk }}>
            <Icon icon={playing ? Pause : Play} size={16} color={playing ? c.surface : c.ink} weight="fill" />
          </View>
          <View className="flex-1">
            <Text className={`text-[15px] font-semibold ${state === 'heard' ? 'text-muted' : 'text-ink'}`} numberOfLines={2}>
              {numberedTitle(e)}
            </Text>
            {/* Where you are in it, on the left under its title; nothing while untouched. */}
            {state === 'new' || state === 'heard' || state === 'half' || (state === 'playing' && fraction !== null) ? (
              <View className="mt-1.5 flex-row items-center gap-2">
                {state === 'new' ? (
                  <View
                    testID="episode-new"
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: c.accent,
                    }}
                  />
                ) : null}
                {state === 'heard' ? <Text className="text-footnote text-muted">Escuchado</Text> : null}
                {state === 'half' && fraction === null ? <Text className="text-footnote text-muted">A medias</Text> : null}
                {(state === 'half' || state === 'playing') && fraction !== null ? (
                  <View testID="episode-progress" className="h-1 flex-1 overflow-hidden rounded-full bg-sunk" style={{ maxWidth: 140 }}>
                    <View
                      testID="episode-progress-fill"
                      className="h-1 rounded-full bg-ink"
                      style={{
                        width: `${Math.max(4, Math.round(fraction * 100))}%`,
                      }}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
          <Text testID="episode-date" className="text-footnote text-muted">
            {shortDate(e.publishedOn)}
          </Text>
        </Pressable>
        {onDelete ? (
          <Pressable
            testID={`episode-delete-${e.publishedOn}`}
            accessibilityRole="button"
            accessibilityLabel={`Borrar «${numberedTitle(e)}»`}
            onPress={() => setAsking(true)}
            hitSlop={6}
            className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
          >
            <Icon icon={Trash} size={20} color={c.no} />
          </Pressable>
        ) : null}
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
