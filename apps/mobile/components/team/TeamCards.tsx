import { type Agent, type ChatThread, type GoalBlock, goalVerdict, type GoalVerdict, type OrgMember } from '@ghostaff/shared';
import { router } from 'expo-router';
import { useId } from 'react';
import { type GestureResponderEvent, Image, Platform, Pressable, Text, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Avatar } from '@/components/chat/Message';
import { BellSlash, Icon, Plus, PushPin } from '@/components/icons';
import { formatNumber } from '@/components/photo/PhotoView';
import { StageTag } from '@/components/team/StageTag';
import { generalLastLine, shortTime } from '@/lib/chat';
import { GHOSTS } from '@/lib/team';
import { agoLabel, goalProgress, type TeamCard } from '@/lib/team/card';
import { departmentLight, tagLabel } from '@/lib/team/status';
import { usePalette } from '@/lib/theme';

// The cards of Equipo (empresa-equipo-decision.md, decision 12):
// General, one wide card per agent and «Contratar». Their test IDs are the
// ones the list had, which the end-to-end flows tap. Holding a chat's card (a
// right click on the web, or the screen reader's action) opens its menu:
// «Fijar», «Silenciar», «Marcar como no leído» (components/team/ChatMenu.tsx).

/** What a chat's card needs to open its menu when held: a long press, a right click on the web. */
function holdProps(onMenu: (() => void) | undefined) {
  if (!onMenu) return {};
  return {
    onLongPress: onMenu,
    // A right click on the web: React Native Web's Pressable passes it on; the native types don't know it.
    ...(Platform.OS === 'web'
      ? {
          onContextMenu: (e: GestureResponderEvent) => {
            e.preventDefault();
            onMenu();
          },
        }
      : {}),
  } as { onLongPress: () => void };
}

/** The menu as the screen reader's action on a chat's card. */
function a11yMenu(onMenu: (() => void) | undefined) {
  return onMenu
    ? {
        accessibilityHint: 'Mantén pulsado para fijar, silenciar o marcar como no leído',
        accessibilityActions: [{ name: 'longpress', label: 'Opciones del chat' }],
        onAccessibilityAction: () => onMenu(),
      }
    : {};
}

/** The small muted bell and pin beside a chat's name. */
function ChatMarks({ pinned, muted }: { pinned?: boolean; muted?: boolean }) {
  const c = usePalette();
  if (!pinned && !muted) return null;
  return (
    <View className="flex-row items-center gap-1" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {muted ? (
        <View testID="chat-muted">
          <Icon icon={BellSlash} size={15} color={c.muted} />
        </View>
      ) : null}
      {pinned ? (
        <View testID="chat-pinned">
          <Icon icon={PushPin} size={15} color={c.muted} />
        </View>
      ) : null}
    </View>
  );
}

/** A draft left in a chat, as a chat list says it in WhatsApp: «Borrador:» in the accent, then its words on one line. */
function DraftLine({ text, lines, className = 'text-footnote' }: { text: string; lines?: number; className?: string }) {
  return (
    <Text testID="card-draft" className={`${className} text-muted`} numberOfLines={lines}>
      <Text className="font-semibold text-accent">Borrador:</Text> {text.replace(/\s+/g, ' ').trim()}
    </Text>
  );
}

/** General: the people's chat, with their faces and the last thing said, or what you left typed there. */
export function GeneralCard({
  thread,
  members,
  draft,
  unread = thread.unread,
  muted,
  onMenu,
}: {
  thread: ChatThread;
  members: OrgMember[];
  draft?: string;
  /** Someone wrote since the person read it, or they marked it «no leído». */
  unread?: boolean;
  muted?: boolean;
  onMenu?: () => void;
}) {
  const line = generalLastLine(thread);
  const faces = members.slice(0, 3);
  return (
    <Pressable
      testID="general"
      accessibilityRole="button"
      accessibilityLabel={`General${muted ? ', silenciado' : ''}${unread ? ', mensajes sin leer' : ''}`}
      {...a11yMenu(onMenu)}
      onPress={() => router.push('/general')}
      {...holdProps(onMenu)}
      className="flex-row items-center rounded-3xl bg-card px-4 py-3.5 active:opacity-80"
    >
      <View className="flex-row">
        {faces.map((m, i) => (
          <View key={m.userId} style={{ marginLeft: i === 0 ? 0 : -12, borderRadius: 22, borderWidth: 3 }} className="border-card">
            <Avatar name={m.displayName} id={m.userId} size={38} />
          </View>
        ))}
      </View>
      <View className="ml-3 flex-1">
        <View className="flex-row items-center gap-1.5">
          <Text className="font-display-medium text-title3 text-ink">General</Text>
          <ChatMarks muted={muted} />
        </View>
        {draft ? (
          <DraftLine text={draft} lines={1} />
        ) : (
          <Text className={`text-footnote ${unread ? 'text-ink' : 'text-muted'}`} numberOfLines={1}>
            {line ?? 'Habla con tu equipo, por audios'}
          </Text>
        )}
      </View>
      {line || unread ? (
        <View className="ml-2 items-end">
          {line ? <Text className="text-caption text-muted">{shortTime(thread.lastMessageAt)}</Text> : null}
          {unread ? (
            <View className="mt-1.5">
              <UnreadDot testID="general-unread" />
            </View>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}

/** The agent's picture, small, in its department's light. */
function GhostBadge({ agent }: { agent: Agent }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [r, g, b] = departmentLight(agent.department);
  return (
    <View className="h-14 w-14 overflow-hidden rounded-2xl bg-surface">
      <Svg width="100%" height="100%" style={{ position: 'absolute' }} pointerEvents="none">
        <Defs>
          <RadialGradient id={`light${id}`} cx="50%" cy="72%" rx="70%" ry="70%" fx="50%" fy="72%">
            <Stop offset="0" stopColor={`rgb(${r},${g},${b})`} stopOpacity={0.32} />
            <Stop offset="1" stopColor={`rgb(${r},${g},${b})`} stopOpacity={0.06} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#light${id})`} />
      </Svg>
      <Image
        source={GHOSTS[agent.ghost].picture}
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={{ width: 56, height: 56 }}
        resizeMode="contain"
      />
    </View>
  );
}

const VERDICTS: Record<GoalVerdict, string> = { ahead: 'Por encima', on: 'En la línea', behind: 'Por debajo' };

/** «2377 de 3000 seguidores»: where the goal is and where it has to get. */
function goalWords(goal: GoalBlock): string {
  const now = goal.points[goal.points.length - 1]?.[1] ?? goal.base;
  return `${formatNumber(now)} de ${formatNumber(goal.target)}${goal.unit ? ` ${goal.unit}` : ''}`;
}

/** The agent's goal: how far it got against where its path says it should be today. */
function GoalLine({ goal }: { goal: GoalBlock }) {
  const c = usePalette();
  const verdict = goalVerdict(goal);
  const colour = verdict === 'ahead' ? c.ok : verdict === 'behind' ? c.waiting : c.ink;
  const { done, due } = goalProgress(goal);
  return (
    <View testID="card-goal">
      <View className="h-1.5 rounded-full bg-sunk">
        <View className="h-full rounded-full" style={{ width: `${done * 100}%`, backgroundColor: colour }} />
        <View style={{ position: 'absolute', left: `${due * 100}%`, top: -3, width: 2, height: 12, marginLeft: -1, backgroundColor: c.ink }} />
      </View>
      <View className="mt-2 flex-row justify-between">
        <Text className="mr-3 flex-1 text-footnote text-muted">
          {goal.title}: {goalWords(goal)}
        </Text>
        {verdict ? (
          <Text className="text-footnote font-medium" style={{ color: verdict === 'on' ? c.muted : colour }}>
            {VERDICTS[verdict]}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Something unread, as in General. */
const UnreadDot = ({ testID }: { testID: string }) => <View testID={testID} className="h-2.5 w-2.5 rounded-full bg-chat-accent" />;

/**
 * One agent (empresa-equipo-decision.md, decision 12): its ghost, its name, the one thing it has for the
 * person, whole, and its goal. While a decision of its waits that is the question; else what the person left
 * typed in its chat, «Borrador: …», as WhatsApp's list says it; else its last news; else that it has none, in
 * the same card as the rest. A tap opens its chat (team-board.md, decision 4); held, its menu (`onMenu`).
 */
export function AgentCard({
  card,
  quiet,
  draft,
  onMenu,
}: {
  card: TeamCard;
  /** What a card with no news says; null until the news are read. */
  quiet: string | null;
  /** What the person left typed in its chat (drafts.ts): said instead of its news. */
  draft?: string;
  onMenu?: () => void;
}) {
  const { agent, tag, unread, question, news, goal, pinned, muted } = card;
  const drafted = !question && !!draft;
  const words = question ?? news?.text ?? quiet;
  const verdict = goal ? goalVerdict(goal) : null;
  const label = [
    agent.name,
    pinned ? 'fijado' : null,
    muted ? 'silenciado' : null,
    tag ? tagLabel(tag) : null,
    unread ? 'mensajes sin leer' : null,
    drafted ? `Borrador: ${draft}` : words,
    !tag && news ? agoLabel(news.at) : null,
    goal ? `${goal.title}: ${goalWords(goal)}${verdict ? `, ${VERDICTS[verdict].toLowerCase()}` : ''}` : null,
  ];
  return (
    <Pressable
      testID={`agent-${agent.ghost}`}
      accessibilityRole="button"
      accessibilityLabel={label.filter(Boolean).join('. ')}
      {...a11yMenu(onMenu)}
      onPress={() => router.push(`/chat/${agent.id}`)}
      {...holdProps(onMenu)}
      className="gap-3 rounded-3xl bg-card p-4 active:opacity-80"
    >
      <View className="flex-row gap-3">
        <GhostBadge agent={agent} />
        <View className="flex-1 justify-center">
          <View className="min-h-6 flex-row items-center gap-2">
            <Text className="shrink font-display-medium text-title3 text-ink" numberOfLines={1}>
              {agent.name}
            </Text>
            <ChatMarks pinned={pinned} muted={muted} />
            <View className="flex-1" />
            {tag ? <StageTag tag={tag} /> : news ? <Text className="text-footnote text-muted">{agoLabel(news.at)}</Text> : null}
            {unread ? <UnreadDot testID={`agent-${agent.ghost}-unread`} /> : null}
          </View>
          {drafted ? (
            <DraftLine text={draft} lines={2} className="mt-1 text-[15px] leading-[21px]" />
          ) : words ? (
            <Text testID="card-words" className={`mt-1 text-[15px] leading-[21px] ${question || (unread && news) ? 'text-ink' : 'text-muted'}`}>
              {words}
            </Text>
          ) : null}
        </View>
      </View>
      {goal ? <GoalLine goal={goal} /> : null}
    </Pressable>
  );
}

/** The last card, for an owner: hire someone. */
export function HireCard() {
  const c = usePalette();
  return (
    <Pressable
      testID="add-agent"
      accessibilityRole="button"
      accessibilityLabel="Contratar un agente"
      onPress={() => router.push('/nuevo-agente')}
      className="min-h-14 flex-row items-center justify-center rounded-3xl border-[1.5px] border-dashed border-line active:opacity-80"
    >
      <Icon icon={Plus} size={18} color={c.ink} weight="bold" />
      <Text className="ml-2 text-base font-semibold text-ink">Contratar</Text>
    </Pressable>
  );
}
