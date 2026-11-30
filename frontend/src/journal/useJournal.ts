/**
 * Journal data: filters, paging and loading state.
 *
 * The screen's contract is unchanged; what changed is who keeps the data. It
 * now lives in the shared query cache, which removes two pieces of
 * hand-written machinery and one whole file:
 *
 * - **The request counter is gone.** Toggling filters quickly issues
 *   overlapping requests that do not come back in order. Previously a
 *   sequence number discarded late answers, because a slow response for an
 *   abandoned filter would otherwise overwrite the current one. Now each
 *   filter combination is its OWN cache entry, so a late answer is written
 *   where it belongs and simply is not the entry being rendered.
 *
 * - **`journalSignals.ts` is gone.** Deleting an event from the detail screen
 *   used to announce the deleted id so the list could remove that row without
 *   refetching. The infinite query refetches every page it already holds, in
 *   place, so the scrolled position survives invalidation and the deletion
 *   needs no channel of its own.
 *
 * What did NOT change, because it is correctness rather than plumbing:
 * filters are applied by the DATABASE. The list is paginated, so filtering
 * loaded rows would describe only those rows while `total` still counted the
 * whole journal -- the screen would report "3 events" out of hundreds, which
 * on an audit journal is worse than having no filter at all.
 */

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';

import { ApiError, logs as logsApi } from '../api/client';
import { queryKeys } from '../api/queryClient';
import type { DetectionReason, LogEntry } from '../api/types';

export const PAGE_SIZE = 25;

/** Relative time windows, which is how a person actually thinks about a log. */
export type DatePreset = 'all' | 'today' | '7d' | '30d';

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  all: 'All time',
  today: 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};

export interface JournalFilters {
  cameraId: string | null;
  status: DetectionReason | null;
  datePreset: DatePreset;
}

export const EMPTY_FILTERS: JournalFilters = {
  cameraId: null,
  status: null,
  datePreset: 'all',
};

export function countActiveFilters(filters: JournalFilters): number {
  let active = 0;
  if (filters.cameraId) active += 1;
  if (filters.status) active += 1;
  if (filters.datePreset !== 'all') active += 1;
  return active;
}

/**
 * Turn a preset into the `since` bound the backend expects.
 *
 * Resolved here, at request time, rather than stored in the cache key:
 * "the last 7 days" is a window that moves with the clock, and freezing it
 * into the key would make the key differ on every render.
 *
 * Sent as an absolute UTC instant so the server never has to guess which
 * clock the window refers to.
 */
function sinceFromPreset(preset: DatePreset): string | undefined {
  if (preset === 'all') {
    return undefined;
  }
  const days = preset === 'today' ? 1 : preset === '7d' ? 7 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function messageFor(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export interface JournalState {
  entries: LogEntry[];
  total: number;
  /** First load, or a reload after the filters changed. */
  loading: boolean;
  /** Pull-to-refresh, which keeps the current rows on screen. */
  refreshing: boolean;
  /** Fetching the next page. */
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  filters: JournalFilters;
  cameraOptions: string[];
  setFilters: (next: JournalFilters) => void;
  refresh: () => void;
  loadMore: () => void;
}

export function useJournal(): JournalState {
  const [filters, setFilters] = useState<JournalFilters>(EMPTY_FILTERS);

  const page = useInfiniteQuery({
    queryKey: queryKeys.journalList({
      cameraId: filters.cameraId,
      status: filters.status,
      datePreset: filters.datePreset,
    }),
    queryFn: ({ pageParam }) =>
      logsApi.list({
        camera_id: filters.cameraId ?? undefined,
        status: filters.status ?? undefined,
        since: sinceFromPreset(filters.datePreset),
        limit: PAGE_SIZE,
        offset: pageParam,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((count, loadedPage) => count + loadedPage.items.length, 0);
      // `undefined` means "no further pages", which is what drives `hasMore`.
      // Compared against the server's own total rather than against a full
      // page, so a page shortened by a concurrent deletion does not read as
      // the end of the journal.
      return loaded < lastPage.total ? loaded : undefined;
    },
  });

  // Camera options come from the journal, not from the camera registry: a
  // camera that was deleted but still has recorded events must stay reachable
  // by filter, or the journal would hide evidence instead of selecting it.
  const options = useQuery({
    queryKey: queryKeys.journalFilterOptions,
    queryFn: () => logsApi.filterOptions(),
    // A filter control that cannot be populated must not break the journal
    // itself: the list is the screen's purpose, the filter is an aid.
    retry: false,
  });

  const entries = useMemo(() => {
    const seen = new Set<string>();
    const merged: LogEntry[] = [];
    for (const loadedPage of page.data?.pages ?? []) {
      for (const entry of loadedPage.items) {
        // Deduplicated by id: an event written between two page requests
        // shifts every row by one, which would otherwise make the last row of
        // the previous page reappear as the first of this one.
        if (!seen.has(entry.id)) {
          seen.add(entry.id);
          merged.push(entry);
        }
      }
    }
    return merged;
  }, [page.data]);

  // The freshest total is the one from the most recently fetched page: rows
  // may have been added or deleted since the first page was read.
  const pages = page.data?.pages ?? [];
  const total = pages.length > 0 ? pages[pages.length - 1].total : 0;

  const refresh = useCallback(() => {
    void options.refetch();
    // Refetches every page currently held, in place, so the user keeps their
    // scroll position instead of being returned to the top.
    void page.refetch();
  }, [options, page]);

  const loadMore = useCallback(() => {
    if (page.hasNextPage && !page.isFetchingNextPage) {
      void page.fetchNextPage();
    }
  }, [page]);

  return {
    entries,
    total,
    loading: page.isPending,
    refreshing: page.isRefetching && !page.isFetchingNextPage,
    loadingMore: page.isFetchingNextPage,
    error: page.isError ? messageFor(page.error, 'The journal could not be loaded.') : null,
    hasMore: Boolean(page.hasNextPage),
    filters,
    cameraOptions: options.data?.cameras ?? [],
    setFilters,
    refresh,
    loadMore,
  };
}
