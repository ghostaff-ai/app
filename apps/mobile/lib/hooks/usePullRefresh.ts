import { useCallback, useState } from 'react';

/**
 * A list's pull to refresh: its spinner shows while a pull's reload runs, never for the reads a screen makes on its
 * own (cache.ts refreshes what it showed at once underneath, without a spinner over it).
 */
export function usePullRefresh(reload: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void reload().finally(() => setRefreshing(false));
  }, [reload]);
  return { refreshing, onRefresh };
}
