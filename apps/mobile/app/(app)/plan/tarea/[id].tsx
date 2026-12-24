import { PLAN_LIMITS, type PlanState, stripMilestones } from '@ghostaff/shared';
import { deletePlanTask, updatePlanTask } from '@ghostaff/shared/services';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { ChatCircleDots, WarningCircle } from '@/components/icons';
import { OwnerFace } from '@/components/plan/OwnerFace';
import { DueCalendar, dueValue, FoldRow, MilestoneChoices, OwnerPicker } from '@/components/plan/fields';
import { Signal } from '@/components/plan/TaskCard';
import { TaskHistory } from '@/components/plan/TaskHistory';
import { Button, ErrorText, Field, Loading, Notice, Segmented } from '@/components/ui';
import { decisionHref } from '@/lib/deck';
import { shortDate, todayIso } from '@/lib/format';
import { useAgentsNow, usePlan, usePlanPeople, usePlanWrite, useTaskChanges } from '@/lib/hooks/usePlan';
import { DESKTOP_PAGE } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { type AgentsNow, ownerKey, ownerLook, originLine, pickedOwner, planSourceLine, STATE_ONE, takenUpBy, taskSignal, UNREACHABLE } from '@/lib/plan';
import { applyMove, moveLock, stateLock, type TaskChange } from '@/lib/planBoard';
import { usePalette } from '@/lib/theme';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// A task, open (roadmap.md, design 7): its state, who does it, its milestone, its day and its notes, each
// changed where it is shown; where it came from; for an agent's task, the decisions it waits on for you, in
// place, and its chat, where it works. Every change goes through the engine and the plan is read again after
// it; a task that went meanwhile says so. Its state, owner, milestone and day show the moment they are tapped
// (useTaskChanges), and go back, saying why, when the engine refuses; its text is saved with a button. A task
// that mirrors a plan of the code names its repo and plan; its title is the plan's, it neither changes state nor
// is deleted by hand, and «Historia» says what its code did.

/** What is said of an agent whose task the plan doesn't have yet: nothing. */
const NOT_YET: AgentsNow = { working: new Set(), waiting: {} };

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = usePalette();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const today = todayIso();
  const { plan, ready, error: loadError, reload } = usePlan(orgId);
  const people = usePlanPeople(orgId);
  const write = usePlanWrite(orgId);
  const now = useAgentsNow(orgId);
  const sent = useTaskChanges(orgId, id, write.setError);
  const read = plan.tasks.find((t) => t.id === id) ?? null;
  const task = read && sent.changes.reduce((t, change) => applyMove(t, change, today), read);
  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [open, setOpen] = useState<'owner' | 'milestone' | 'due' | null>(null);
  const [confirming, setConfirming] = useState(false);

  // What was saved (here, or by someone else meanwhile) is what the boxes start from again.
  useEffect(() => {
    setTitle(task?.title ?? '');
    setNotes(task?.notes ?? '');
  }, [task?.title, task?.notes]);

  if (!read && !ready) return <Loading />;
  if (write.unreachable) return <Notice icon={WarningCircle} title={UNREACHABLE.title} body={UNREACHABLE.body} />;
  if (!read || !task)
    return (
      <Notice
        icon={WarningCircle}
        title={loadError ? 'No hemos podido cargar el plan' : 'Esta tarea ya no está en el plan'}
        body={loadError ?? 'Puede que alguien la haya borrado.'}
        action={loadError ? <Button label="Reintentar" variant="secondary" onPress={() => void reload()} /> : <Button label="Volver al plan" variant="secondary" onPress={() => router.navigate('/plan')} />}
      />
    );

  const owner = ownerLook(task.owner, people.agents, people.members);
  const agentId = task.owner?.kind === 'agent' ? task.owner.agentId : null;
  const milestones = stripMilestones(plan.milestones);
  const milestone = task.milestone ? plan.milestones.find((m) => m.id === task.milestone) : undefined;
  // The agent that has it, once the plan says so too: giving it or starting it here doesn't mean it has begun.
  const askedBy = takenUpBy(task) === takenUpBy(read) ? takenUpBy(task) : null;
  const signal = taskSignal(task, askedBy ? now : NOT_YET, today);
  // What its agent asks you, on a task it has taken up (as «Te espera» on the board), the most pressing first
  // (the inbox's order): the first in place, the rest in Decisiones.
  const asks = askedBy ? now.decisions.filter((d) => !d.answer && d.agent?.id === askedBy) : [];
  const ask = asks[0] ?? null;
  const from = originLine(task.origin, today);
  const codeLock = stateLock(task);
  const written = [task.created ? `Apuntada el ${shortDate(task.created)}` : null, task.due ? `para el ${shortDate(task.due)}` : null].filter(Boolean).join(' · ');
  // A mirrored task's title is its plan's: never edited here, never sent.
  const renamed = !task.source && title.trim() !== task.title;
  const edited = renamed || notes.trim() !== (task.notes ?? '');
  const change = (what: TaskChange) => {
    if (what.state !== undefined && codeLock) return;
    // What the engine would refuse for sure is said now, never shown first. Until the person's levels are read, it
    // is the only judge.
    const lock = people.ready ? moveLock(task, people.agents, people.levels) : null;
    if (lock) write.setError(lock);
    else void sent.make(what);
  };
  const saveText = () => {
    const patch = { ...(renamed ? { title: title.trim() } : {}), ...(notes.trim() !== (task.notes ?? '') ? { notes: notes.trim() || null } : {}) };
    return write.run((engine, org) => sent.inOrder(() => updatePlanTask(engine, org, task.id, patch)));
  };
  const remove = async () => {
    if (await write.run((engine, org) => sent.inOrder(() => deletePlanTask(engine, org, task.id)))) router.back();
  };

  return (
    <KeyboardScroll className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16 pt-2" contentContainerStyle={DESKTOP_PAGE} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: '' }} />
      {milestone ? <Text className="text-footnote text-muted">{milestone.title}</Text> : null}
      <TextInput
        testID="plan-task-title"
        accessibilityLabel="Título de la tarea"
        value={title}
        editable={!task.source}
        onChangeText={setTitle}
        maxLength={PLAN_LIMITS.taskTitle}
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        onSubmitEditing={() => {
          if (edited && title.trim() && !write.busy) void saveText();
        }}
        className="font-display text-title2 text-ink"
        style={{ padding: 0 }}
      />
      {task.source ? <Text className="mt-1 text-footnote text-muted">El título es el del plan: cámbialo en el repo.</Text> : null}

      {task.proposal ? (
        <View className="mt-4 gap-3 rounded-2xl bg-card p-4">
          <Text className="text-[15px] text-ink">Aún es una propuesta: se queda fuera del plan hasta que la aceptes.</Text>
          <Button label="Revisar las propuestas" onPress={() => router.push('/plan/propuestas')} />
        </View>
      ) : null}

      <View className="mt-5 flex-row items-center gap-3">
        {owner ? <OwnerFace look={owner} size={48} /> : null}
        <View className="min-w-0 flex-1">
          <Text className="text-[15px] font-semibold text-ink">{owner?.name ?? 'Sin asignar'}</Text>
          {written ? <Text className="text-caption text-muted">{written}</Text> : null}
        </View>
        {signal && signal.kind !== 'day' ? <Signal signal={signal} large /> : null}
      </View>

      {ask ? (
        <Pressable
          testID={`plan-task-ask-${ask.id}`}
          accessibilityRole="link"
          onPress={() => router.push(decisionHref(ask))}
          style={{ borderColor: c.waiting, borderWidth: 1.5 }}
          className="mt-4 gap-1.5 rounded-2xl bg-card p-4 active:opacity-80"
        >
          <Text className="text-caption font-semibold text-waiting">{`${owner?.name ?? 'El agente'} te pregunta`}</Text>
          <Text className="font-display-medium text-title3 text-ink">{ask.question}</Text>
          <Text className="text-footnote font-semibold text-ink">{asks.length > 1 ? `Responder · ${asks.length - 1} más en Decisiones` : 'Responder'}</Text>
        </Pressable>
      ) : null}

      {task.proposal ? null : (
        <>
          <View className="mt-6">
            <Segmented
              stretch
              label="Estado"
              value={task.state}
              disabled={codeLock !== null}
              onChange={(state: PlanState) => change({ state })}
              options={(['todo', 'doing', 'done'] as const).map((s) => ({ value: s, label: STATE_ONE[s], testID: `plan-task-state-${s}` }))}
            />
            {codeLock ? <Text className="mt-2 text-footnote text-muted">{codeLock}</Text> : null}
          </View>
          <View className="mt-4 overflow-hidden rounded-[14px] border border-line bg-card">
            <FoldRow testID="plan-task-owner" first label="Quién la hace" value={owner?.name ?? 'Sin asignar'} open={open === 'owner'} onToggle={() => setOpen(open === 'owner' ? null : 'owner')}>
              <OwnerPicker
                choices={people.choices}
                value={ownerKey(task.owner)}
                onChange={(o) => {
                  setOpen(null);
                  change({ owner: pickedOwner(o) });
                }}
              />
            </FoldRow>
            <FoldRow testID="plan-task-milestone" label="Hito" value={milestone?.title ?? 'Sin hito'} open={open === 'milestone'} onToggle={() => setOpen(open === 'milestone' ? null : 'milestone')}>
              <MilestoneChoices
                milestones={milestones}
                value={task.milestone}
                today={today}
                onChange={(m) => {
                  setOpen(null);
                  if (m !== task.milestone) change({ milestone: m });
                }}
              />
            </FoldRow>
            <FoldRow testID="plan-task-due" label="Para cuándo" value={dueValue(task.due)} open={open === 'due'} onToggle={() => setOpen(open === 'due' ? null : 'due')}>
              <DueCalendar
                value={task.due}
                today={today}
                onChange={(day) => {
                  setOpen(null);
                  if (day !== task.due) change({ due: day });
                }}
              />
            </FoldRow>
          </View>
        </>
      )}

      <Field testID="plan-task-notes" label="Notas" value={notes} onChangeText={setNotes} maxLength={PLAN_LIMITS.notes} multiline placeholder="Lo que hay que saber para hacerla" />
      {edited ? (
        <View className="mt-3">
          <Button testID="plan-task-save" label="Guardar cambios" onPress={() => void saveText()} disabled={!title.trim()} busy={write.busy} />
        </View>
      ) : null}
      <ErrorText>{write.error}</ErrorText>

      {from ? <Text className="mt-5 text-footnote text-muted">{`Viene de: ${from}`}</Text> : null}
      {task.source ? (
        <>
          <Text className="mt-5 text-footnote text-muted">{planSourceLine(task.source)}</Text>
          <TaskHistory orgId={orgId} task={task} source={task.source} agent={agentId && owner ? owner.name : null} today={today} />
        </>
      ) : null}

      {agentId && owner ? (
        <View className="mt-6">
          <Button testID="plan-task-chat" label={`Abrir el chat con ${owner.name}`} icon={ChatCircleDots} variant="secondary" onPress={() => router.push(`/chat/${agentId}`)} />
        </View>
      ) : null}

      {task.source ? null : (
        <View className="mt-6 items-start">
          {confirming ? (
            <View className="w-full gap-2">
              <Button testID="plan-task-delete-confirm" label="Sí, borrar la tarea" variant="danger" onPress={() => void remove()} busy={write.busy} />
              <Button label="Cancelar" variant="plain" onPress={() => setConfirming(false)} />
            </View>
          ) : (
            <Button testID="plan-task-delete" label="Borrar la tarea" variant="plain" size="small" onPress={() => setConfirming(true)} />
          )}
        </View>
      )}
    </KeyboardScroll>
  );
}
