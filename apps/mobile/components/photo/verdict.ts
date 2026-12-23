import type { GoalVerdict } from '@ghostaff/shared';
import type { Palette } from '@/lib/theme';

/** A goal's verdict in colour: its line or bar, and its words, which need more contrast (lib/palette.ts). */
export function verdictTones(c: Palette, verdict: GoalVerdict | null): { mark: string; text: string } {
  if (verdict === 'ahead') return { mark: c.ok, text: c.okText };
  if (verdict === 'behind') return { mark: c.waiting, text: c.waitingText };
  return { mark: c.ink, text: c.muted };
}
