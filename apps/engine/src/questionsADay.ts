// At most a few questions a day per person (company-runs-between-answers.md, slice 3). The database orders and holds
// them (supabase/migrations/20261223300000_questions_a_day.sql); here, the tick that applies it and what agents are told.

import type { SupabaseClient } from '@supabase/supabase-js';

/** What an agent of an organisation with the limit is told, beside how to ask for a decision. */
export const ASKS_LINE =
  'A cada persona le llegan pocas preguntas al día, primero las que liberan más trabajo; las demás esperan a la mañana siguiente. ' +
  'Una que no puede esperar lleva `vence` con el último día en que la respuesta sirve, y esa llega siempre; no le pongas fecha a la que puede esperar. ' +
  'Si varias cosas dependen de lo mismo, pregunta una vez por todas.';

/** Puts before each person what fits in their day and holds the rest; how many wait. */
export async function holdQuestions(admin: SupabaseClient): Promise<number> {
  const { data, error } = await admin.rpc('hold_questions');
  if (error) throw error;
  return (data as number | null) ?? 0;
}
