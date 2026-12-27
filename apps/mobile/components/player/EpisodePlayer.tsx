import { type CommentThread, commentCount, commentThreads, type EpisodeComment, momentIn, sectionAt, wholeMinutes } from '@ghostaff/shared';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, type LayoutChangeEvent, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Avatar } from '@/components/chat/Avatar';
import { ChatMenu, type ChatMenuItem } from '@/components/chat/ChatMenu';
import { clock } from '@/components/chat/RecordingBar';
import { FocusTheme } from '@/components/FocusTheme';
import { CaretDown, ChatCircleDots, FileText, Icon, ListBullets } from '@/components/icons';
import { ModalTouch } from '@/components/ModalTouch';
import { type Answering, CommentBox, Comments } from '@/components/player/Comments';
import { Cover, EpisodeAsks, LangPill, PlayPause, Scrubber, SectionedLine, Skip, Speed, useCoverUrl, useSections } from '@/components/player/controls';
import { useRise } from '@/components/player/useRise';
import { useAuth } from '@/lib/auth/AuthContext';
import { shortDate } from '@/lib/format';
import { useAgents } from '@/lib/hooks/useAgents';
import { useChatMembers, useMembers, useMyLevels } from '@/lib/hooks/useChat';
import { useEpisodeComments } from '@/lib/hooks/useEpisodeComments';
import { KeyboardColumn } from '@/lib/keyboard';
import { useReducedMotion } from '@/lib/motion';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { DARK } from '@/lib/palette';
import { type EpisodeTrack, player, type Track, usePlayer } from '@/lib/player';
import { lookOf } from '@/lib/team';

// An episode in the full player: the whole screen, as Spotify's (escuchar.md, decisions 3 and 8; Álvaro, 2026-12-23,
// drawn as F0 to F3 in https://claude.ai/artifact/2DzGabqCojna7Hh8AEAsoW). Its cover at the top centre over its own
// colour, the title, the line with the faces of who commented where, the controls; then, in the same scroll, its
// sections and its comments. Scrolled past the controls, they shrink to a strip at the top that pauses it.

const P = DARK;
/** Secondary words over the cover's colour: lighter than the palette's, which is for flat surfaces. */
const SOFT = '#B9BBC8';
const CARD = 'rgba(255,255,255,0.07)';
const BAR = 56;
const MAX_WIDTH = 560;

/** The cover, blurred over the whole screen and darkened towards the bottom, so the words on it read whatever its colours. */
function Backdrop({ path, colour }: { path?: string | null; colour: string }) {
  const url = useCoverUrl(path);
  const { width, height } = useWindowDimensions();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width, height, backgroundColor: colour, overflow: 'hidden' }}>
      {url ? <Image source={{ uri: url }} blurRadius={60} resizeMode="cover" style={{ position: 'absolute', top: -40, left: -40, width: width + 80, height: height + 80 }} accessibilityIgnoresInvertColors /> : null}
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="player-dim" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={P.surface} stopOpacity={0.6} />
            <Stop offset="0.55" stopColor={P.surface} stopOpacity={0.86} />
            <Stop offset="1" stopColor={P.surface} stopOpacity={0.94} />
          </LinearGradient>
        </Defs>
        <Rect width={width} height={height} fill="url(#player-dim)" />
      </Svg>
    </View>
  );
}

/** Faded out, a browser's Tab must not reach it either (a phone goes by aria-hidden alone, and fades). */
const outOfReach = (hidden: boolean) => (Platform.OS === 'web' ? ({ display: hidden ? 'none' : 'flex' } as const) : null);

/** The strip's line under the title: «Episodio 7 · quedan 6 min». */
function Left({ number }: { number: number }) {
  const left = usePlayer((s) => (s.duration > 0 ? wholeMinutes(Math.max(0, s.duration - s.at) * 1000) : null));
  return (
    <Text numberOfLines={1} style={{ color: SOFT, fontSize: 13, lineHeight: 18 }}>
      {`Episodio ${number}${left === null ? '' : left === 1 ? ' · queda 1 min' : ` · quedan ${left} min`}`}
    </Text>
  );
}

function StripLine() {
  const sections = useSections();
  const at = usePlayer((s) => s.at);
  const duration = usePlayer((s) => s.duration);
  return <SectionedLine sections={sections} duration={duration} shown={at} />;
}

/** The faces of who commented, over the line where each comment is. */
function Marks({ comments }: { comments: { id: string; seconds: number; author: { id: string; name: string } }[] }) {
  const duration = usePlayer((s) => s.duration);
  if (duration <= 0) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {comments.map((c) => (
        <View key={c.id} testID="comment-mark" style={{ position: 'absolute', left: `${Math.min(1, c.seconds / duration) * 100}%`, marginLeft: -9, top: -10, borderRadius: 9 }}>
          <Avatar name={c.author.name} id={c.author.id} size={18} />
        </View>
      ))}
    </View>
  );
}

/** The episode's sections, as Spotify's chapters: its name, what it is about, when it starts; the one playing stands out. */
function SectionsCard() {
  const sections = useSections();
  const current = usePlayer((s) => sectionAt(sections, s.at));
  if (!sections.length) return null;
  return (
    <View testID="sections" className="rounded-2xl p-4" style={{ backgroundColor: CARD }}>
      <Text accessibilityRole="header" className="font-display" style={{ color: P.ink, fontSize: 17, lineHeight: 22, marginBottom: 6 }}>
        Secciones
      </Text>
      {sections.map((s, i) => {
        const starts = clock(Math.floor(s.startMs / 1000));
        const on = i === current;
        return (
          <Pressable
            key={s.startMs}
            accessibilityRole="button"
            accessibilityLabel={`Ir a ${s.name}${s.topic ? `, ${s.topic}` : ''}, ${starts}`}
            accessibilityState={{ selected: on }}
            onPress={() => player.jump(s.startMs / 1000)}
            className="min-h-[52px] flex-row items-center gap-3 active:opacity-70"
          >
            <View className="flex-1">
              <Text numberOfLines={1} style={{ color: i < current ? SOFT : P.ink, fontSize: 15, lineHeight: 20, fontWeight: on ? '700' : '500' }}>
                {s.name}
              </Text>
              {s.topic ? (
                <Text numberOfLines={1} style={{ color: SOFT, fontSize: 13, lineHeight: 18 }}>
                  {s.topic}
                </Text>
              ) : null}
            </View>
            <Text style={{ color: on ? P.ink : SOFT, fontSize: 13, fontWeight: on ? '700' : '500', fontVariant: ['tabular-nums'] }}>{starts}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function EpisodePlayer({ open, track, episode: ep, comment, onClose }: { open: boolean; track: Track; episode: EpisodeTrack; comment: string | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  // The clock is light on the player, dark whatever the phone's setting. Android's modal is a window of its own that
  // copies the app's clock as it comes up and never again (react-native-keyboard-controller's StatusBarManager leaves
  // it out), so there it waits for the app's to change.
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (!open) return setLit(false);
    const t = setTimeout(() => setLit(true), 50);
    return () => clearTimeout(t);
  }, [open]);
  const up = open && (lit || Platform.OS !== 'android');
  const { y, dismiss, drag } = useRise(up, onClose);

  const { session } = useAuth();
  const orgId = useActiveOrg().active?.id ?? null;
  const me = session?.user.id ?? null;
  const { items: agents } = useAgents(orgId);
  const { members } = useMembers(orgId);
  const { members: hearers } = useChatMembers(ep.agentId);
  const { levels } = useMyLevels(orgId);
  const myName = members.find((m) => m.userId === me)?.displayName ?? '';
  const author = useMemo(() => (me ? { id: me, name: myName } : null), [me, myName]);
  const { comments, sending, loading, error, reload, add, resend, remove } = useEpisodeComments(ep.id, open, author);

  // A comment's moment in the language playing: each audio has its own times.
  const { audios, lang } = ep;
  const momentOf = useCallback(
    (c: EpisodeComment): number | null => {
      if (c.atMs === null) return null;
      const from = audios.find((a) => a.lang === c.lang);
      return from ? momentIn(from, audios.find((a) => a.lang === lang)!, c.atMs) : c.atMs;
    },
    [audios, lang],
  );
  const threads = useMemo(() => commentThreads(comments, momentOf), [comments, momentOf]);
  const count = commentCount(comments);
  const marks = threads.flatMap(({ comment: c }) => {
    const ms = momentOf(c);
    return ms === null || !c.authorId ? [] : [{ id: c.id, seconds: ms / 1000, author: { id: c.authorId, name: c.authorName } }];
  });

  // The controls shrink to the strip once they are out of sight.
  const top = insets.top + BAR;
  const controlsEnd = useRef(Infinity);
  const [past, setPast] = useState(false);
  const strip = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(strip, { toValue: past ? 1 : 0, duration: still ? 0 : 160, useNativeDriver: true }).start();
  }, [past, still, strip]);

  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const commentsAt = useRef(0);
  const placed = useRef(new Map<string, number>()).current;
  const toComments = (within = 0) => scroll.current?.scrollTo({ y: Math.max(0, commentsAt.current + within - 12), animated: !still });
  // Opened from a push: at its comment, once it is drawn.
  const shown = useRef<string | null>(null);
  const root = comment ? (comments.find((c) => c.id === comment)?.parentId ?? comment) : null;
  const toShown = () => {
    if (!open || !root || !placed.has(root) || shown.current === comment) return;
    shown.current = comment;
    // After this frame, when the scroll knows how tall it is.
    setTimeout(() => toComments(placed.get(root)), 60);
  };
  // One just written goes where its minute puts it, which may be out of sight: the scroll goes to it, once.
  const written = useRef<string | null>(null);
  const place = (id: string, at: number) => {
    placed.set(id, at);
    toShown();
    if (id !== written.current) return;
    written.current = null;
    setTimeout(() => toComments(placed.get(id)), 60);
  };
  // Its push tapped with the comment drawn already, nothing is placed again.
  useEffect(toShown, [open, comment, root]);
  // Down, what it drew is gone: it opens again at the top.
  useEffect(() => {
    if (open) return;
    placed.clear();
    shown.current = null;
    setPast(false);
    setAnswering(null);
  }, [open, placed]);

  const [answering, setAnswering] = useState<Answering | null>(null);
  const write = (thread?: CommentThread, to?: EpisodeComment) => {
    const { at } = nowPlaying.current;
    setAnswering(to && thread ? { parentId: thread.comment.id, to: to.authorName, atMs: null } : { parentId: null, to: null, atMs: Math.floor(at) * 1000 });
  };
  const send = (a: Answering, body: string) => {
    setAnswering(null);
    const id = add({ body, atMs: a.atMs, lang: a.atMs === null ? null : ep.lang, parentId: a.parentId });
    if (!a.parentId) written.current = id;
  };
  const at = usePlayer((s) => Math.floor(s.at));
  const nowPlaying = useRef({ at });
  nowPlaying.current = { at };

  // Who can be tagged: the agents the person may talk to, and who else hears the episode.
  const tags = useMemo(
    () => [
      ...hearers.filter((m) => m.userId !== me).map((m) => ({ id: m.userId, name: m.displayName, ghost: null })),
      ...agents.filter((a) => levels[a.id] === 'talk').map((a) => ({ id: a.id, name: a.name, ...lookOf(a) })),
    ],
    [hearers, agents, levels, me],
  );
  const names = useMemo(() => [...agents.map((a) => a.name), ...members.map((m) => m.displayName)], [agents, members]);
  const ghosts = useMemo(() => Object.fromEntries(agents.map((a) => [a.id, lookOf(a)])), [agents]);

  // Going somewhere else: the player goes at once, under the screen that opens.
  const go = (route: string) => {
    onClose();
    router.push(route as never);
  };
  const menu: ChatMenuItem[] = [
    ...(ep.scriptPath ? [{ key: 'script', title: 'Guion', icon: FileText, onPress: () => go(`/cerebro/archivo/${ep.scriptPath}`) }] : []),
    { key: 'episodes', title: 'Todos los episodios', icon: ListBullets, onPress: () => go(`/programa/${ep.programId}`) },
  ];
  const cover = Math.round(Math.min(width - 64, height * 0.42, 420));

  return (
    <>
      {open ? <StatusBar style="light" /> : null}
      <Modal visible={up} transparent animationType="none" onRequestClose={answering ? () => setAnswering(null) : dismiss} statusBarTranslucent navigationBarTranslucent>
        <ModalTouch>
          <Animated.View accessibilityViewIsModal testID="full-player" style={{ flex: 1, transform: [{ translateY: y }] }}>
            <FocusTheme>
              <Backdrop path={track.coverPath} colour={track.coverColour} />
              <KeyboardColumn padsSafeArea>
                <View style={{ flex: 1 }}>
                  <ScrollView
                    ref={scroll}
                    testID="full-player-scroll"
                    style={{ marginTop: top }}
                    keyboardShouldPersistTaps="handled"
                    // Over 16, Android drops what comes too soon after the last one, where the page stops too: the keyboard,
                    // going down, left the strip over the controls.
                    scrollEventThrottle={16}
                    onScroll={(e) => setPast(e.nativeEvent.contentOffset.y > controlsEnd.current)}
                    contentContainerStyle={{ width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: insets.bottom + 24, gap: 14 }}
                  >
                    <View testID="player-controls" onLayout={(e: LayoutChangeEvent) => (controlsEnd.current = e.nativeEvent.layout.height - 40)}>
                      <View style={{ alignSelf: 'center', marginTop: 8, borderRadius: Math.round(cover * 0.06), boxShadow: '0 12px 40px rgba(0,0,0,0.45)' }}>
                        <Cover path={track.coverPath} colour={track.coverColour} size={cover} />
                      </View>
                      <View className="mt-6 flex-row items-center gap-3">
                        <View className="flex-1">
                          <Text accessibilityRole="header" numberOfLines={2} className="font-display" style={{ color: P.ink, fontSize: 22, lineHeight: 27 }}>
                            {ep.title}
                          </Text>
                          <Text numberOfLines={1} style={{ color: SOFT, fontSize: 15, lineHeight: 20, marginTop: 3 }}>
                            {`Episodio ${ep.number} · ${shortDate(ep.publishedOn)}`}
                          </Text>
                        </View>
                        <Pressable
                          testID="to-comments"
                          accessibilityRole="button"
                          accessibilityLabel={count === 0 ? 'Ir a los comentarios' : count === 1 ? 'Ir a los comentarios, hay 1' : `Ir a los comentarios, hay ${count}`}
                          onPress={() => toComments()}
                          className="min-h-11 min-w-11 flex-row items-center justify-end gap-1.5 active:opacity-70"
                        >
                          <Icon icon={ChatCircleDots} size={24} color={P.ink} />
                          {count ? <Text style={{ color: P.ink, fontSize: 14, fontWeight: '600' }}>{count}</Text> : null}
                        </Pressable>
                      </View>
                      <View className="mt-5">
                        <Scrubber left over={<Marks comments={marks} />} />
                      </View>
                      <View className="mt-1 flex-row items-center justify-between">
                        <Speed />
                        <Skip delta={-15} />
                        <PlayPause size={68} track={track} />
                        <Skip delta={30} />
                        {ep.audios.length > 1 ? <LangPill track={track} plain /> : <View style={{ minWidth: 44 }} />}
                      </View>
                    </View>
                    <SectionsCard />
                    {ep.decisionRecordId ? <EpisodeAsks recordId={ep.decisionRecordId} onOpen={onClose} /> : null}
                    <View onLayout={(e: LayoutChangeEvent) => (commentsAt.current = e.nativeEvent.layout.y)}>
                      <Comments
                        threads={threads}
                        count={count}
                        loading={loading}
                        error={error}
                        onRetry={() => void reload()}
                        me={me}
                        names={names}
                        ghosts={ghosts}
                        marked={comment}
                        momentOf={momentOf}
                        sending={sending}
                        onResend={resend}
                        at={at}
                        onWrite={() => write()}
                        onAnswer={write}
                        onDelete={(id) => void remove(id)}
                        onPlaced={place}
                      />
                    </View>
                  </ScrollView>
                  {/* Fixed at the top: how to go back down, or the strip. Dragged down, the player goes. */}
                  <View {...drag} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: top, overflow: 'hidden' }}>
                    <Animated.View
                      pointerEvents={past ? 'none' : 'auto'}
                      aria-hidden={past}
                      style={{ ...outOfReach(past), position: 'absolute', left: 0, right: 0, bottom: 0, height: BAR, opacity: strip.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }}
                      className="flex-row items-center justify-between px-3"
                    >
                      <Pressable testID="full-player-handle" accessibilityRole="button" accessibilityLabel="Bajar el reproductor" onPress={dismiss} className="h-11 w-11 items-center justify-center active:opacity-70">
                        <Icon icon={CaretDown} size={24} color={P.ink} weight="bold" />
                      </Pressable>
                      <Text numberOfLines={1} className="flex-1 text-center" style={{ color: P.ink, fontSize: 13, fontWeight: '600' }}>
                        {ep.programName}
                      </Text>
                      <ChatMenu items={menu} />
                    </Animated.View>
                    <Animated.View
                      testID="player-strip"
                      pointerEvents={past ? 'auto' : 'none'}
                      aria-hidden={!past}
                      style={{ ...outOfReach(!past), position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, paddingTop: insets.top, opacity: strip }}
                    >
                      <Backdrop path={track.coverPath} colour={track.coverColour} />
                      <View style={{ flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 20 }}>
                        <View className="flex-1 flex-row items-center gap-3">
                          <Pressable accessibilityRole="button" accessibilityLabel="Volver arriba" onPress={() => scroll.current?.scrollTo({ y: 0, animated: !still })} className="min-h-11 flex-1 flex-row items-center gap-3 active:opacity-80">
                            <Cover path={track.coverPath} colour={track.coverColour} size={40} />
                            <View className="flex-1">
                              <Text numberOfLines={1} style={{ color: P.ink, fontSize: 15, lineHeight: 20, fontWeight: '700' }}>
                                {ep.title}
                              </Text>
                              <Left number={ep.number} />
                            </View>
                          </Pressable>
                          <PlayPause size={40} track={track} />
                        </View>
                        {past ? <StripLine /> : null}
                      </View>
                    </Animated.View>
                  </View>
                </View>
                {answering ? (
                  <CommentBox
                    answering={answering}
                    tags={tags}
                    onClose={() => setAnswering(null)}
                    onDropMoment={() => setAnswering({ ...answering, atMs: null })}
                    onSend={(body) => send(answering, body)}
                  />
                ) : null}
              </KeyboardColumn>
            </FocusTheme>
          </Animated.View>
        </ModalTouch>
      </Modal>
    </>
  );
}
