import { describeError } from '@ghostaff/shared';
import { getQuestionsADay, setQuestionsADay } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useActiveOrg } from '../org/ActiveOrgContext';
import { supabase } from '../supabase';

/**
 * How many questions a day the signed-in person's agents may put before them, read again whenever the screen comes
 * back (Dirección changes it too): undefined until read, null when none of their spaces has the limit. A change shows
 * at once and goes back, with the error, if the database refuses it.
 */
export function useQuestionsADay() {
  const { organizations } = useActiveOrg();
  const [aDay, setADay] = useState<number | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // Only the newest read or change may set what the screen shows.
  const latest = useRef(0);
  // One change at a time: a second tap meanwhile does nothing.
  const saving = useRef(false);
  const ids = organizations.map((o) => o.id).join(',');

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const n = await getQuestionsADay(supabase, ids ? ids.split(',') : []);
      if (mine !== latest.current) return;
      setADay(n);
      setError(null);
    } catch (e) {
      if (mine === latest.current) setError(describeError(e).text);
    }
  }, [ids]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  /** Whether it was kept; false too for a tap while another is being saved. */
  const choose = useCallback(
    async (n: number): Promise<boolean> => {
      if (saving.current) return false;
      saving.current = true;
      const before = aDay;
      const mine = ++latest.current;
      setADay(n);
      setError(null);
      try {
        await setQuestionsADay(supabase, n);
        return true;
      } catch (e) {
        if (mine === latest.current) {
          setADay(before);
          setError(describeError(e).text);
        }
        return false;
      } finally {
        saving.current = false;
      }
    },
    [aDay],
  );

  return { aDay, error, choose, reload: load };
}
