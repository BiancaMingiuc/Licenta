/**
 * One journal event: reading it, and deleting it.
 *
 * Loaded by id from the backend rather than from data handed over by the
 * list, which is what makes the address work on its own -- a reloaded web
 * page or a shared link still shows the event.
 *
 * The deletion is where the shared cache earns its place. It used to announce
 * the deleted id through `journalSignals.ts` so the list could drop exactly
 * that row, because refetching would have discarded every page already
 * scrolled through. Invalidating `queryKeys.journal` refetches the pages the
 * list currently holds, in place, so the row disappears, `total` drops, and
 * the scroll position survives -- with no channel between the two screens.
 *
 * The prefix matters as much as the invalidation: `['journal']` covers every
 * filter combination held in the cache, not just the one on screen. A
 * deletion performed while a filtered view sits behind this screen would
 * otherwise leave that view showing a row that no longer exists.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { logs as logsApi } from '../api/client';
import { queryKeys } from '../api/queryClient';

export function useJournalEntry(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.journalEntry(id ?? ''),
    queryFn: () => logsApi.get(id as string),
    // Without an id there is nothing to ask for; the screen renders its own
    // "not available" state rather than issuing a request for `/api/logs/`.
    enabled: Boolean(id),
  });
}

export function useDeleteJournalEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => logsApi.remove(id),
    onSuccess: (_result, id) => {
      // Dropped rather than invalidated: this entry is gone, so refetching it
      // would only produce the 404 the backend now correctly answers.
      queryClient.removeQueries({ queryKey: queryKeys.journalEntry(id) });
      // The decoded face goes with it, immediately. Left in the cache it
      // would be a biometric image belonging to a record that no longer
      // exists, readable for as long as the cache held it.
      queryClient.removeQueries({ queryKey: queryKeys.journalSnapshot(id) });
      // Every journal list, under every filter. Also reaches the people
      // detail screens, whose history is part of their own query and is
      // refreshed by `queryKeys.people` below.
      void queryClient.invalidateQueries({ queryKey: queryKeys.journal });
      void queryClient.invalidateQueries({ queryKey: queryKeys.people });
    },
  });
}

/**
 * The photo of one event, decoded and ready to render.
 *
 * `enabled` is driven by the event's own `has_snapshot`, so a screen for an
 * event without a photo issues no request at all rather than asking and
 * handling a 404 it could have predicted.
 *
 * Three deliberate deviations from the defaults, all for the same reason --
 * this query holds biometric data rather than a row of text:
 *
 * - `gcTime` is one minute instead of five. The decoded image leaves memory
 *   shortly after the screen does, instead of outliving it four times over.
 * - `refetchOnWindowFocus` is off. The bytes cannot change: the hub never
 *   rewrites a snapshot, it only deletes it. Re-fetching on every return to
 *   the browser tab would re-download an unchanged face for nothing.
 * - `staleTime` is long for the same reason.
 *
 * A 404 is a real outcome here, not only an error: the retention sweeper may
 * have deleted the file between the event loading and this request. The
 * caller distinguishes it, which is why the error is not swallowed.
 */
export function useEventSnapshot(id: string | undefined, hasSnapshot: boolean) {
  return useQuery({
    queryKey: queryKeys.journalSnapshot(id ?? ''),
    queryFn: () => logsApi.snapshot(id as string),
    enabled: Boolean(id) && hasSnapshot,
    staleTime: 5 * 60_000,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
  });
}
