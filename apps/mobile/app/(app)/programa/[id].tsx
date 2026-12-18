import { type Episode, episodeToResume, isHalfHeard, isNewEpisode, type Program } from '@ghostaff/shared';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Icon, Pause, Play } from '@/components/icons';
import { Cover } from '@/components/player/NowPlaying';
import { Button, ErrorText, Field, ListSection, Loading, Notice, Segmented } from '@/components/ui';
import { personColour } from '@/lib/chat';
import { shortDate } from '@/lib/format';
import { useMyLevels } from '@/lib/hooks/useChat';
import { episodeTrack, usePrograms } from '@/lib/hooks/usePrograms';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { player, usePlayer } from '@/lib/player';
import { usePalette } from '@/lib/theme';

// A programme's page (escuchar.md, decision 2; artboards «La página del programa» and «En el ordenador»):
// its cover, name, agent and a line about it, «Seguir» to go on with the one left halfway, the language
// when its episodes come in more than one, and the episodes newest first, each with its day, its summary
// in two lines and whether you've heard it. An episode plays in the app's one player, on top. Who may talk
// to its agent may rename it and delete an episode (decision 6); the agent never deletes one.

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
  return (
    <ProgramPage
      program={program}
      canEdit={levels[program.agentId] === 'talk'}
      desktop={desktop}
      error={error}
      onRename={(name) => rename(program.id, name)}
      onDelete={remove}
    />
  );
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
  const resume = episodeToResume(program);
  const agent = program.agent?.name ?? 'un agente';
  const play = (e: Episode) => player.toggle(episodeTrack(program, e, lang));

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: desktop ? 32 : 8, paddingBottom: 48, maxWidth: 880, width: '100%', alignSelf: 'center' }}>
      <Stack.Screen options={{ title: '' }} />
      <View className={desktop ? 'flex-row items-end gap-7' : 'items-start'}>
        <Cover name={program.name} colour={personColour(program.agentId)} size={desktop ? 180 : 140} />
        <View className={desktop ? 'flex-1' : 'mt-4'}>
          <Text className="text-footnote text-muted">Programa de {agent}</Text>
          <Text accessibilityRole="header" className="mt-1 font-display text-[30px] leading-9 text-ink">
            {program.name}
          </Text>
          {program.description ? <Text className="mt-1.5 text-[15px] leading-[22px] text-muted">{program.description}</Text> : null}
        </View>
      </View>
      <View className="mt-5 flex-row flex-wrap items-center gap-3">
        {resume ? (
          <Button
            testID="program-resume"
            size="small"
            label={`${isHalfHeard(resume) ? 'Seguir' : 'Escuchar'}: ${shortDate(resume.publishedOn)}`}
            onPress={() => void player.play(episodeTrack(program, resume, lang))}
          />
        ) : null}
        {langs.length > 1 ? (
          <Segmented
            label="Idioma"
            value={lang}
            onChange={setLang}
            options={langs.map((l) => ({ value: l, label: l.toUpperCase(), accessibilityLabel: `Escuchar en ${l.toUpperCase()}` }))}
          />
        ) : null}
      </View>
      <ErrorText>{error}</ErrorText>
      <ListSection header="Episodios" footer={canEdit ? 'Mantén pulsado un episodio para borrarlo.' : undefined}>
        {program.episodes.map((e) => (
          <EpisodeRow key={e.id} episode={e} onPlay={() => play(e)} onDelete={canEdit ? () => onDelete(e.id) : undefined} />
        ))}
      </ListSection>
      {canEdit ? <Rename name={program.name} onRename={onRename} /> : null}
    </ScrollView>
  );
}

/** Where the person is in it: from the player while it is the one playing, else as it was kept. */
function useEpisodeState(e: Episode): { playing: boolean; label: string } {
  const mine = usePlayer((s) => !!s.track && s.track.episode?.id === e.id);
  const playing = usePlayer((s) => s.track?.episode?.id === e.id && s.playing);
  const at = usePlayer((s) => (s.track?.episode?.id === e.id ? s.at : 0));
  if (playing) return { playing, label: 'Sonando' };
  if (mine && at > 0) return { playing, label: 'A medias' };
  if (e.progress?.heard) return { playing, label: 'Escuchado' };
  if (isNewEpisode(e)) return { playing, label: 'Nuevo' };
  return { playing, label: 'A medias' };
}

function EpisodeRow({ episode: e, onPlay, onDelete }: { episode: Episode; onPlay: () => void; onDelete?: () => Promise<boolean> }) {
  const c = usePalette();
  const { playing, label } = useEpisodeState(e);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <View className="border-b border-line px-4 py-3.5" testID={`episode-row-${e.publishedOn}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${playing ? 'Pausar' : 'Escuchar'} «${e.title}», ${shortDate(e.publishedOn)}, ${label.toLowerCase()}`}
        accessibilityActions={onDelete ? [{ name: 'delete', label: 'Borrar el episodio' }] : undefined}
        onAccessibilityAction={(ev) => ev.nativeEvent.actionName === 'delete' && setAsking(true)}
        onPress={onPlay}
        onLongPress={onDelete ? () => setAsking(true) : undefined}
        className="flex-row items-center gap-3.5 active:opacity-70"
      >
        <View className="h-11 w-11 items-center justify-center rounded-full bg-sunk">
          <Icon icon={playing ? Pause : Play} size={16} color={c.ink} weight="fill" />
        </View>
        <View className="flex-1">
          <Text className="text-[15px] font-semibold text-ink" numberOfLines={2}>
            {e.title}
          </Text>
          <Text className="mt-0.5 text-footnote text-muted" numberOfLines={2}>
            {e.summary}
          </Text>
        </View>
        <View className="items-end" style={{ minWidth: 72 }}>
          <Text className="text-footnote text-muted">{shortDate(e.publishedOn)}</Text>
          <Text className={`text-footnote ${label === 'Nuevo' || label === 'Sonando' ? 'font-semibold text-ink' : 'text-muted'}`}>{label}</Text>
        </View>
      </Pressable>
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

function Rename({ name, onRename }: { name: string; onRename: (name: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);
  if (!editing)
    return (
      <View className="mt-6 items-center">
        <Button
          label="Cambiar el nombre"
          variant="plain"
          onPress={() => {
            setValue(name);
            setEditing(true);
          }}
        />
      </View>
    );
  const save = async () => {
    setBusy(true);
    const ok = await onRename(value);
    setBusy(false);
    if (ok) setEditing(false);
  };
  return (
    <View className="mt-4">
      <Field label="Nombre del programa" value={value} onChangeText={setValue} maxLength={80} autoFocus onSubmitEditing={() => void save()} returnKeyType="done" />
      <View className="mt-3 flex-row justify-end gap-3">
        <Button label="Cancelar" variant="plain" size="small" onPress={() => setEditing(false)} />
        <Button label="Guardar" size="small" disabled={busy || !value.trim() || value.trim() === name} onPress={() => void save()} />
      </View>
    </View>
  );
}
