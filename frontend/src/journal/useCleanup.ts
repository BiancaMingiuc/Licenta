/**
 * Journal retention: previewing a bulk deletion, then performing it.
 *
 * The preview is the whole point of this file. `DELETE /api/logs/` is
 * irreversible and, with no filter, deletes the hub's entire audit journal.
 * The backend's own documentation states the property this exploits: the
 * deletion filters are interpreted by the same code the LISTING uses, so
 * listing with those filters describes exactly the set that will be
 * destroyed.
 *
 * So the preview is not a guess or a separate implementation that could
 * drift. It asks `GET /api/logs/` with the identical filters and reads
 * `total`, which is the server's own count of the doomed set.
 *
 * What this does NOT do, and the screen says so plainly: it is a manual
 * action, not an automatic retention policy. Nothing calls it on a schedule
 * yet. That belongs with phase 3, when real photographs start accumulating.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { logs as logsApi } from '../api/client';
import { queryKeys } from '../api/queryClient';
import type { DetectionReason, PurgeQuery } from '../api/types';

/** How many of the doomed entries to show as a sample. */
export const PREVIEW_SAMPLE = 3;

/** Retention windows, as a person actually thinks about keeping records. */
export type RetentionPreset = 'all' | '7d' | '30d' | '90d' | '180d' | '365d';

export const RETENTION_PRESET_LABELS: Record<RetentionPreset, string> = {
  all: 'No age limit — every entry',
  '7d': 'Older than 7 days',
  '30d': 'Older than 30 days',
  '90d': 'Older than 90 days',
  '180d': 'Older than 6 months',
  '365d': 'Older than a year',
};

const PRESET_DAYS: Record<Exclude<RetentionPreset, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '180d': 180,
  '365d': 365,
};

export interface CleanupFilters {
  /** Keep entries newer than this window; delete the rest. */
  retention: RetentionPreset;
  cameraId: string | null;
  status: DetectionReason | null;
}

export const EMPTY_CLEANUP_FILTERS: CleanupFilters = {
  retention: '30d',
  cameraId: null,
  status: null,
};

/**
 * True when the filters select the WHOLE journal.
 *
 * Singled out because this is the one combination that destroys the entire
 * audit trail of the hub, and the screen demands a separate acknowledgement
 * for it. Treating it as just another filter combination would make the most
 * destructive action the easiest one to reach by accident.
 */
export function deletesEverything(filters: CleanupFilters): boolean {
  return filters.retention === 'all' && filters.cameraId === null && filters.status === null;
}

/**
 * Resolve the retention window into the absolute instant the backend expects.
 *
 * Computed at request time rather than stored in the cache key: "older than
 * 30 days" moves with the clock, so freezing it into the key would make the
 * key differ on every render and the preview would refetch endlessly.
 */
function beforeFromRetention(retention: RetentionPreset): string | undefined {
  if (retention === 'all') {
    return undefined;
  }
  const days = PRESET_DAYS[retention];
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export function useCleanupPreview(filters: CleanupFilters) {
  return useQuery({
    queryKey: queryKeys.journalPurgePreview({
      cameraId: filters.cameraId,
      status: filters.status,
      datePreset: filters.retention,
    }),
    queryFn: () =>
      logsApi.list({
        camera_id: filters.cameraId ?? undefined,
        status: filters.status ?? undefined,
        // `before` on the listing is EXCLUSIVE and `before` on the deletion
        // means "older than", so the same value selects the same rows. That
        // equivalence is what makes this a preview rather than an estimate.
        before: beforeFromRetention(filters.retention),
        limit: PREVIEW_SAMPLE,
        offset: 0,
      }),
    // Short, because the preview feeds an irreversible confirmation: a count
    // served from a stale cache could understate what is about to be deleted.
    staleTime: 0,
  });
}

/** The journal's total size, for the "x of y" the preview reports. */
export function useJournalSize() {
  return useQuery({
    queryKey: queryKeys.journalPurgePreview({
      cameraId: null,
      status: null,
      datePreset: 'total',
    }),
    queryFn: () => logsApi.list({ limit: 1, offset: 0 }),
    staleTime: 0,
  });
}

export function usePurgeJournal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (filters: CleanupFilters) => {
      const query: PurgeQuery = { confirm: true };
      if (filters.cameraId) {
        query.camera_id = filters.cameraId;
      }
      if (filters.status) {
        query.status = filters.status;
      }
      const before = beforeFromRetention(filters.retention);
      if (before) {
        query.before = before;
      }
      return logsApi.purge(query);
    },
    onSuccess: () => {
      // The whole prefix: every journal list under every filter, the filter
      // options (a camera may have lost its last event and should stop being
      // offered), the per-camera activity, and this preview itself.
      void queryClient.invalidateQueries({ queryKey: queryKeys.journal });
      // People detail screens carry their own surveillance history.
      void queryClient.invalidateQueries({ queryKey: queryKeys.people });
    },
  });
}

/** Local filter state for the screen. */
export function useCleanupFilters() {
  return useState<CleanupFilters>(EMPTY_CLEANUP_FILTERS);
}
