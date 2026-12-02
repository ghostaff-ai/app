import { CHECK_INS, type CheckIn, describeWhen, type Routine } from '@ghostaff/shared';

/** One of Dirección's questions as «Preguntas de Dirección» shows it: the person's routine for it, if any. */
export interface CheckInRow {
  check: CheckIn;
  routine: Routine | null;
  on: boolean;
  /** «De lunes a viernes, 21:00», its own hour once it was turned on, else the catalogue's. */
  when: string;
}

/** The catalogue in its order, each with the person's own routine for it (paused counts as off). */
export function checkInRows(routines: readonly Routine[], me: string | undefined): CheckInRow[] {
  return CHECK_INS.map((check) => {
    const routine = routines.find((r) => r.checkIn === check.key && r.createdBy === me) ?? null;
    return { check, routine, on: !!routine && !routine.paused, when: describeWhen(routine ?? check.when) };
  });
}
