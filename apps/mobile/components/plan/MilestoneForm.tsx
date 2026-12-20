import { PLAN_LIMITS, type PlanMilestonePatch, planMonths } from '@ghostaff/shared';
import { createPlanMilestone, updatePlanMilestone } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { CloseButton } from '@/components/CloseButton';
import { WarningCircle } from '@/components/icons';
import { Button, Chip, ErrorText, Field, Loading, Notice } from '@/components/ui';
import { todayIso } from '@/lib/format';
import { usePlan, usePlanWrite } from '@/lib/hooks/usePlan';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { monthLabel, UNREACHABLE } from '@/lib/plan';
import { useColorVars } from '@/lib/theme';
import { DueCalendar, dueValue, FoldRow } from './fields';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// A milestone (roadmap.md, «Words»): a named goal with a month that groups tasks, the roadmap's step. New, or one
// to change; one already there can also be closed, which takes it off the strip (its tasks stay). A milestone is
// never deleted from the app. The form is the same everywhere: a page over the tab on a phone (plan/hito), a
// dialog over the board on a desktop (plan-tab-v2.md, «Nuevo hito is always there»).

/** The months a milestone can go to: the strip's, this one and the next five, and its own if it is another. */
const monthsFor = (today: string, own: string | null) => {
  const months = planMonths(today);
  return own && !months.includes(own) ? [own, ...months] : months;
};

/** The form. `id` names the milestone to change; none writes a new one. `onDone` once it is saved or closed. */
export function MilestoneForm({ id, onDone, onCancel, dialog }: { id: string | null; onDone: () => void; onCancel?: () => void; dialog?: boolean }) {
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const today = todayIso();
  const { plan, ready } = usePlan(orgId);
  const write = usePlanWrite(orgId);
  const existing = id ? (plan.milestones.find((m) => m.id === id) ?? null) : null;
  const [title, setTitle] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [due, setDue] = useState<string | null | undefined>(undefined);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [dueOpen, setDueOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (id && !existing && !ready) return <Loading />;
  if (write.unreachable) return <Notice icon={WarningCircle} title={UNREACHABLE.title} body={UNREACHABLE.body} />;
  if (id && !existing) return <Notice icon={WarningCircle} title="Este hito ya no está en el plan" action={<Button label="Volver al plan" variant="secondary" onPress={onCancel ?? (() => router.navigate('/plan'))} />} />;

  // What the boxes show: what the person typed, else what the milestone says.
  const shownTitle = title ?? existing?.title ?? '';
  const shownMonth = month ?? existing?.month ?? today.slice(0, 7);
  const shownDue = due === undefined ? (existing?.due ?? null) : due;
  const shownExplanation = explanation ?? existing?.explanation ?? '';
  // Only what changed goes to the engine, which refuses an empty change: an unchanged milestone has nothing to save.
  const patch: PlanMilestonePatch | null = existing
    ? {
        ...(shownTitle.trim() !== existing.title ? { title: shownTitle.trim() } : {}),
        ...(shownMonth !== existing.month ? { month: shownMonth } : {}),
        ...(shownDue !== existing.due ? { due: shownDue } : {}),
        ...(shownExplanation.trim() !== (existing.explanation ?? '') ? { explanation: shownExplanation.trim() || null } : {}),
      }
    : null;
  const canSave = shownTitle.trim().length > 0 && (patch === null || Object.keys(patch).length > 0);

  const save = async () => {
    const made =
      existing && patch
        ? await write.run((engine, org) => updatePlanMilestone(engine, org, existing.id, patch))
        : await write.run((engine, org) => createPlanMilestone(engine, org, { title: shownTitle.trim(), month: shownMonth, due: shownDue, explanation: shownExplanation.trim() || null }));
    if (made) onDone();
  };
  const close = async () => {
    if (existing && (await write.run((engine, org) => updatePlanMilestone(engine, org, existing.id, { closed: true })))) onDone();
  };

  return (
    // In a dialog it is as tall as what it holds, up to the window: it scrolls past that.
    <KeyboardScroll className={`bg-surface ${dialog ? 'shrink grow-0' : 'flex-1'}`} contentContainerClassName={dialog ? 'px-5 pb-5' : 'px-5 pb-16'} keyboardShouldPersistTaps="handled">
      <Field testID="plan-milestone-title" label="Qué queréis conseguir" value={shownTitle} onChangeText={setTitle} maxLength={PLAN_LIMITS.milestoneTitle} placeholder="Android en la tienda" autoFocus={!existing} />
      <Text className="mt-5 text-footnote font-medium text-ink">Para qué mes</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Para qué mes" className="mt-2 flex-row flex-wrap gap-2">
        {monthsFor(today, existing?.month ?? null).map((m) => (
          <Chip key={m} testID={`plan-month-${m}`} label={monthLabel(m, today)} on={m === shownMonth} onPress={() => setMonth(m)} />
        ))}
      </View>
      <View className="mt-5 overflow-hidden rounded-[14px] border border-line bg-card">
        <FoldRow testID="plan-milestone-due" first label="Antes del día" value={dueValue(shownDue)} open={dueOpen} onToggle={() => setDueOpen(!dueOpen)}>
          <DueCalendar
            value={shownDue}
            today={today}
            onChange={(d) => {
              setDue(d);
              setDueOpen(false);
            }}
          />
        </FoldRow>
      </View>
      <Field
        label="Para qué (opcional)"
        hint="Lo leen tus agentes: les dice por qué importa."
        value={shownExplanation}
        onChangeText={setExplanation}
        maxLength={PLAN_LIMITS.explanation}
        multiline
        placeholder="Que quien tenga Android pueda usar la app desde Google Play."
      />
      <ErrorText>{write.error}</ErrorText>
      <View className="mt-6 gap-2">
        <Button testID="plan-milestone-save" label={existing ? 'Guardar cambios' : 'Crear hito'} onPress={() => void save()} disabled={!canSave} busy={write.busy} />
        {existing && !existing.closed ? (
          confirming ? (
            <>
              <Text className="mt-2 text-center text-footnote text-muted">Sale de la tira de meses. Sus tareas siguen en el plan.</Text>
              <Button testID="plan-milestone-close-confirm" label="Sí, cerrar el hito" variant="secondary" onPress={() => void close()} busy={write.busy} />
              <Button label="Cancelar" variant="plain" onPress={() => setConfirming(false)} />
            </>
          ) : (
            <Button testID="plan-milestone-close" label="Cerrar el hito" variant="plain" onPress={() => setConfirming(true)} />
          )
        ) : onCancel ? (
          <Button label="Cancelar" variant="plain" onPress={onCancel} />
        ) : null}
      </View>
    </KeyboardScroll>
  );
}

/** On a desktop: the form as a dialog over the board, for a new milestone (`{ id: null }`) or one to change. */
export function MilestoneDialog({ open, onClose }: { open: { id: string | null } | null; onClose: () => void }) {
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  return (
    <Modal visible={open !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={themed} className="flex-1 items-center justify-center px-6 py-10">
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onClose} className="absolute inset-0 bg-black/40" />
        <View testID="plan-milestone-dialog" accessibilityViewIsModal className="overflow-hidden rounded-[20px] bg-surface" style={{ width: '100%', maxWidth: 480, maxHeight: '100%' }}>
          <View className="flex-row items-center justify-between px-5 pb-1 pt-5">
            <Text accessibilityRole="header" className="font-display text-title2 text-ink">
              {open?.id ? 'Editar hito' : 'Nuevo hito'}
            </Text>
            <CloseButton onPress={onClose} />
          </View>
          {open ? <MilestoneForm id={open.id} onDone={onClose} onCancel={onClose} dialog /> : null}
        </View>
      </View>
    </Modal>
  );
}
