import { type Plan, type PlanMilestone, planProposals, type PlanTask, stripMilestones } from '@ghostaff/shared';
import { answerPlanProposals } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Icon, SealCheck, WarningCircle } from '@/components/icons';
import { OwnerFace } from '@/components/plan/OwnerFace';
import { DueCalendar, dueValue, MilestoneChoices, OwnerPicker } from '@/components/plan/fields';
import { Announced, Button, ErrorText, Loading, Notice } from '@/components/ui';
import { todayIso } from '@/lib/format';
import { selection } from '@/lib/haptics';
import { usePlan, usePlanPeople, usePlanWrite } from '@/lib/hooks/usePlan';
import { DESKTOP_PAGE } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import {
  initialTicks,
  monthLabel,
  type OwnerChoice,
  ownerKey,
  type OwnerLook,
  ownerLook,
  type ProposalEdit,
  proposalAnswer,
  proposalAnswerParts,
  proposalGroups,
  proposalKey,
  proposalMilestone,
  saveLabel,
  UNREACHABLE,
} from '@/lib/plan';
import { usePalette } from '@/lib/theme';

// «Revisar» (roadmap.md, design 3 and decision 4): what Dirección (or a Trello import) proposes, grouped by what
// it came from, each ticked unless it came with a doubt, which it says. A task's owner, milestone and day can be
// changed before saving. One button saves it all at once: what is ticked goes into the plan, what isn't is
// discarded, and the screen says so above the button.

export default function Proposals() {
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const today = todayIso();
  const insets = useSafeAreaInsets();
  const { plan, ready, error: loadError, reload } = usePlan(orgId);
  const people = usePlanPeople(orgId);
  const write = usePlanWrite(orgId);
  const groups = useMemo(() => proposalGroups(plan, today), [plan, today]);
  // What the person ticked or unticked, over what each proposal comes with.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, ProposalEdit>>({});
  const ticks = useMemo(() => {
    const out = initialTicks(plan);
    // Only what is still proposed: one accepted or discarded elsewhere meanwhile is gone from here too.
    const { tasks, milestones } = planProposals(plan);
    const there = new Set([...tasks.map((t) => proposalKey('task', t.id)), ...milestones.map((m) => proposalKey('milestone', m.id))]);
    for (const [k, on] of Object.entries(toggled)) {
      if (!there.has(k)) continue;
      if (on) out.add(k);
      else out.delete(k);
    }
    return out;
  }, [plan, toggled]);

  if (!ready && !groups.length) return <Loading />;
  if (write.unreachable) return <Notice icon={WarningCircle} title={UNREACHABLE.title} body={UNREACHABLE.body} />;
  if (!groups.length)
    return (
      <Notice
        icon={loadError ? WarningCircle : SealCheck}
        title={loadError ? 'No hemos podido cargar las propuestas' : 'No hay nada que revisar'}
        body={loadError ?? 'Cuando Dirección proponga tareas, o traigas un tablero de Trello, las verás aquí.'}
        action={loadError ? <Button label="Reintentar" variant="secondary" onPress={() => void reload()} /> : <Button label="Volver al plan" variant="secondary" onPress={() => router.navigate('/plan')} />}
      />
    );

  const total = groups.reduce((n, g) => n + g.tasks.length + g.milestones.length, 0);
  const ticked = ticks.size;
  const toggle = (key: string) => setToggled((t) => ({ ...t, [key]: !ticks.has(key) }));
  const edit = (id: string, e: ProposalEdit) => setEdits((all) => ({ ...all, [id]: { ...all[id], ...e } }));
  const save = async () => {
    const parts = proposalAnswerParts(proposalAnswer(plan, ticks, edits));
    const made = await write.run(async (engine, org) => {
      for (const part of parts) await answerPlanProposals(engine, org, part);
    });
    if (made) router.back();
  };

  return (
    <View className="flex-1 bg-surface">
      <ScrollView className="flex-1" contentContainerClassName="gap-4 px-5 pb-8 pt-2" contentContainerStyle={DESKTOP_PAGE}>
        {groups.map((g) => (
          <View key={g.key} testID={`plan-group-${g.key}`} className="gap-2.5">
            {g.line ? <Text className="px-1 text-footnote font-medium text-muted">{g.line}</Text> : null}
            {g.milestones.map((m) => (
              <MilestoneProposal key={m.id} milestone={m} on={ticks.has(proposalKey('milestone', m.id))} onToggle={() => toggle(proposalKey('milestone', m.id))} today={today} />
            ))}
            {g.tasks.map((t) => (
              <TaskProposal
                key={t.id}
                plan={plan}
                task={t}
                on={ticks.has(proposalKey('task', t.id))}
                onToggle={() => toggle(proposalKey('task', t.id))}
                edit={edits[t.id]}
                onEdit={(e) => edit(t.id, e)}
                ticks={ticks}
                choices={people.choices}
                look={ownerLook(t.owner, people.agents, people.members)}
                talkable={(agentId) => !people.ready || people.levels[agentId] === 'talk'}
                today={today}
              />
            ))}
          </View>
        ))}
      </ScrollView>
      <View className="border-t border-line bg-surface px-5 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
        <View style={DESKTOP_PAGE}>
          <Text testID="plan-review-footnote" className="mb-2 text-center text-footnote text-muted">
            {ticked === total ? 'Se guardan todas.' : ticked === 0 ? 'No has marcado ninguna: se descartan todas.' : total - ticked === 1 ? 'La que no está marcada se descarta.' : `Las ${total - ticked} sin marcar se descartan.`}
          </Text>
          <ErrorText>{write.error}</ErrorText>
          <Button testID="plan-review-save" label={saveLabel(ticked)} onPress={() => void save()} busy={write.busy} variant={ticked === 0 ? 'secondary' : 'primary'} />
        </View>
      </View>
    </View>
  );
}

/** The round tick of a proposal: filled when it goes in. 26 points to see, 44 to touch (the web has no hitSlop). */
function Tick({ on, label, onPress, testID }: { on: boolean; label: string; onPress: () => void; testID: string }) {
  const c = usePalette();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => {
        selection();
        onPress();
      }}
      className="-m-[9px] h-11 w-11 items-center justify-center"
    >
      <View className={`h-[26px] w-[26px] items-center justify-center rounded-full border-2 ${on ? 'border-accent bg-accent' : 'border-line bg-card'}`}>
        {on ? <Icon icon={Check} size={14} color={c.onAccent} weight="bold" /> : null}
      </View>
    </Pressable>
  );
}

function MilestoneProposal({ milestone: m, on, onToggle, today }: { milestone: PlanMilestone; on: boolean; onToggle: () => void; today: string }) {
  return (
    <View testID={`plan-proposal-milestone-${m.id}`} className={`flex-row gap-3 rounded-2xl bg-card p-3.5 ${on ? '' : 'opacity-75'}`}>
      <Tick on={on} label={`Hito: ${m.title}`} onPress={onToggle} testID={`plan-tick-milestone-${m.id}`} />
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-caption font-semibold text-muted">{`Hito · ${monthLabel(m.month, today)}`}</Text>
        <Text className="text-[15px] font-semibold leading-5 text-ink">{m.title}</Text>
        {m.doubt ? <Text className="text-footnote text-muted">{m.doubt}</Text> : null}
      </View>
    </View>
  );
}

/** A pill on a proposal that opens what it changes: 30 points to see, 44 to touch. */
function Pill({ what, label, face, open, onPress, testID }: { what: string; label: string; face?: OwnerLook | null; open: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${what}: ${label}`} accessibilityState={{ expanded: open }} onPress={onPress} className="-my-[7px] h-11 justify-center active:opacity-70">
      <View className={`h-[30px] flex-row items-center gap-1.5 rounded-full border ${face ? 'pl-1 pr-2.5' : 'px-2.5'} ${open ? 'border-ink' : 'border-line'} bg-card`}>
        {face ? (
          <View className="h-[22px] w-[22px] items-center justify-center overflow-hidden rounded-full bg-sunk">
            <OwnerFace look={face} size={22} />
          </View>
        ) : null}
        <Text className="text-footnote text-ink" numberOfLines={1}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

function TaskProposal({
  plan,
  task: t,
  on,
  onToggle,
  edit,
  onEdit,
  ticks,
  choices,
  look,
  talkable,
  today,
}: {
  plan: Plan;
  task: PlanTask;
  on: boolean;
  onToggle: () => void;
  edit: ProposalEdit | undefined;
  onEdit: (e: ProposalEdit) => void;
  ticks: ReadonlySet<string>;
  choices: readonly OwnerChoice[];
  look: OwnerLook | null;
  talkable: (agentId: string) => boolean;
  today: string;
}) {
  const [open, setOpen] = useState<'owner' | 'milestone' | 'due' | null>(null);
  const toggle = (what: 'owner' | 'milestone' | 'due') => setOpen(open === what ? null : what);
  const ownerChosen = edit && 'owner' in edit;
  const ownerNow: OwnerLook | null = ownerChosen ? (choices.find((c) => c.key === ownerKey(edit.owner ?? null))?.look ?? null) : look;
  const ownerValue = ownerChosen ? ownerKey(edit.owner ?? null) : ownerKey(t.owner);
  const milestoneId = proposalMilestone(plan, t, edit, ticks);
  const milestone = milestoneId ? plan.milestones.find((m) => m.id === milestoneId) : undefined;
  const due = edit && 'due' in edit ? (edit.due ?? null) : t.due;
  // Milestones on the strip, and those proposed with it that are ticked: a task can go to one accepted now.
  const milestones = [...stripMilestones(plan.milestones), ...plan.milestones.filter((m) => m.proposal && ticks.has(proposalKey('milestone', m.id)))];
  const blocked = on && !ownerChosen && t.owner?.kind === 'agent' && t.owner.agentId && !talkable(t.owner.agentId);
  return (
    <View testID={`plan-proposal-task-${t.id}`} className={`flex-row gap-3 rounded-2xl bg-card p-3.5 ${on ? '' : 'opacity-75'}`}>
      <Tick on={on} label={t.title} onPress={onToggle} testID={`plan-tick-task-${t.id}`} />
      <View className="min-w-0 flex-1 gap-2">
        <Text className="text-[15px] font-semibold leading-5 text-ink">{t.title}</Text>
        {t.doubt ? <Text className="text-footnote text-muted">{t.doubt}</Text> : null}
        <View className="flex-row flex-wrap gap-1.5">
          <Pill testID={`plan-proposal-owner-${t.id}`} what="Quién la hace" label={ownerNow?.name ?? 'Sin asignar'} face={ownerNow} open={open === 'owner'} onPress={() => toggle('owner')} />
          <Pill testID={`plan-proposal-milestone-${t.id}`} what="Hito" label={milestone?.title ?? 'Sin hito'} open={open === 'milestone'} onPress={() => toggle('milestone')} />
          <Pill testID={`plan-proposal-due-${t.id}`} what="Para cuándo" label={dueValue(due)} open={open === 'due'} onPress={() => toggle('due')} />
        </View>
        {blocked ? <Announced className="text-footnote text-no">{`No puedes hablar con ${look?.name ?? 'ese agente'}: dásela a otra persona o agente, o desmárcala.`}</Announced> : null}
        {open === 'owner' ? (
          <OwnerPicker
            testID={`plan-proposal-owner-${t.id}`}
            choices={choices}
            value={ownerValue}
            onChange={(o) => {
              onEdit({ owner: o?.input ?? null });
              setOpen(null);
            }}
          />
        ) : null}
        {open === 'milestone' ? (
          <MilestoneChoices
            milestones={milestones}
            value={milestoneId}
            today={today}
            onChange={(m) => {
              onEdit({ milestone: m });
              setOpen(null);
            }}
          />
        ) : null}
        {open === 'due' ? (
          <DueCalendar
            value={due}
            today={today}
            onChange={(d) => {
              onEdit({ due: d });
              setOpen(null);
            }}
          />
        ) : null}
      </View>
    </View>
  );
}
