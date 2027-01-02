import { programBellOn, pushSwitchOn } from '@ghostaff/shared';
import { useState } from 'react';
import { usePush } from '../push/PushProvider';
import { usePushSettings } from './usePushSettings';

/** Why nothing reaches the person with a programme's bell on: this phone doesn't let us, or their own wider switch. */
export type BellBlock = 'phone' | 'phone-not-asked' | 'paused' | 'space';

/**
 * A programme's bell (escuchar.md, decision 9): whether its new episodes reach the signed-in person, and what stands
 * in the way. Turned on where the phone was never asked, its own dialog comes up. `on` is null until it is read.
 */
export function useProgramBell(programId: string, orgId: string) {
  const { settings, error, setBell } = usePushSettings();
  const { permission, ask } = usePush();
  const [refused, setRefused] = useState(false);
  const on = settings ? programBellOn(settings, programId) : null;

  const allow = async () => setRefused((await ask()) === 'undetermined');
  const toggle = () => {
    if (on === null) return;
    void setBell(programId, !on);
    if (!on && permission === 'undetermined') void allow();
  };

  let block: BellBlock | null = null;
  if (settings && on) {
    if (settings.paused) block = 'paused';
    else if (!pushSwitchOn(settings, orgId, null, 'all')) block = 'space';
    else if (permission === 'denied') block = 'phone';
    else if (permission === 'undetermined' && refused) block = 'phone-not-asked';
  }
  return { on, error, block, toggle, allow };
}
