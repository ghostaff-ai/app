import { PLAN_LIMITS, stripMilestones } from '@ghostaff/shared';
import { createPlanTask } from '@ghostaff/shared/services';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { DueCalendar, dueValue, FoldRow, MilestoneChoices, OwnerPicker } from '@/components/plan/fields';
import { WarningCircle } from '@/components/icons';
import { Button, ErrorText, Field, Loading, Notice } from '@/components/ui';
import { todayIso } from '@/lib/format';
import { usePlan, usePlanPeople, usePlanWrite } from '@/lib/hooks/usePlan';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { type OwnerChoice, UNREACHABLE } from '@/lib/plan';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// A new task (roadmap.md, design 6): what, who (people and the agents you may talk to, in one list), its
// milestone and its day. You by default; given to an agent, the button says so («Dársela a Marketing») and the
// agent is told once it is saved (roadmap.md, PR 3). Opened from the board, it goes to the milestone the board
// is filtered by.

export default function NewTask() {
  const { hito } = useLocalSearchParams<{ hito?: string }>();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const today = todayIso();
  const { plan } = usePlan(orgId);
  const people = usePlanPeople(orgId);
  const write = usePlanWrite(orgId);
  const milestones = stripMilestones(plan.milestones);
  const [title, setTitle] = useState('');
  // Undefined until the person picks: you, once you are known.
  const [picked, setPicked] = useState<OwnerChoice | null | undefined>(undefined);
  const [milestone, setMilestone] = useState<string | null>(hito ?? null);
  const [due, setDue] = useState<string | null>(null);
  const [open, setOpen] = useState<'milestone' | 'due' | null>(null);

  // «Yo» is the owner it starts with: wait for the whole list, or a quick save stores it unassigned.
  if (!people.ready) return <Loading />;
  if (write.unreachable) return <Notice icon={WarningCircle} title={UNREACHABLE.title} body={UNREACHABLE.body} />;

  const owner = picked === undefined ? (people.choices.find((c) => c.key === `person:${people.me}`) ?? null) : picked;
  const agent = owner?.look.kind === 'agent' ? owner.look.name : null;
  const chosenMilestone = milestones.find((m) => m.id === milestone) ?? null;
  const ready = title.trim().length > 0;

  const save = async () => {
    const made = await write.run((engine, org) => createPlanTask(engine, org, { title: title.trim(), owner: owner?.input ?? null, milestone: chosenMilestone?.id ?? null, due }));
    if (made) router.back();
  };

  return (
    <KeyboardScroll className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16" keyboardShouldPersistTaps="handled">
      <Field
        testID="plan-new-title"
        label="Qué hay que hacer"
        value={title}
        onChangeText={setTitle}
        maxLength={PLAN_LIMITS.taskTitle}
        placeholder="Preparar la demo para la primera pyme"
        multiline
        // A title is one line (the engine keeps it so): wrapped to be read whole, and Intro saves.
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        onSubmitEditing={() => {
          if (ready && !write.busy) void save();
        }}
        autoFocus
      />
      <Text className="mt-5 text-footnote font-medium text-ink">Quién la hace</Text>
      <View className="mt-2">
        <OwnerPicker choices={people.choices} value={owner?.key ?? null} onChange={setPicked} />
      </View>
      {agent || !owner ? (
        <Text testID="plan-new-hint" className="mt-2 text-footnote text-muted">
          {agent ? `${agent} se pone con ella en cuanto la guardes, y te cuenta en su chat.` : 'Sin asignar: queda para quien la coja.'}
        </Text>
      ) : null}
      <View className="mt-5 overflow-hidden rounded-[14px] border border-line bg-card">
        <FoldRow testID="plan-new-milestone" first label="Hito" value={chosenMilestone?.title ?? 'Sin hito'} open={open === 'milestone'} onToggle={() => setOpen(open === 'milestone' ? null : 'milestone')}>
          <MilestoneChoices
            milestones={milestones}
            value={chosenMilestone?.id ?? null}
            today={today}
            onChange={(id) => {
              setMilestone(id);
              setOpen(null);
            }}
          />
        </FoldRow>
        <FoldRow testID="plan-new-due" label="Para cuándo" value={dueValue(due)} open={open === 'due'} onToggle={() => setOpen(open === 'due' ? null : 'due')}>
          <DueCalendar
            value={due}
            today={today}
            onChange={(day) => {
              setDue(day);
              setOpen(null);
            }}
          />
        </FoldRow>
      </View>
      <ErrorText>{write.error}</ErrorText>
      <View className="mt-6">
        <Button testID="plan-new-save" label={agent ? `Dársela a ${agent}` : 'Guardar tarea'} onPress={() => void save()} disabled={!ready} busy={write.busy} />
      </View>
    </KeyboardScroll>
  );
}
