/**
 * Server-state configuration: one cache for the whole application.
 *
 * What this replaces, and why it is not merely tidier: the app previously
 * carried two hand-written invalidation channels of DIFFERENT shapes --
 * `journalSignals.ts` passed deleted ids around because the journal is
 * paginated, `peopleSignals.ts` passed a version counter because the people
 * route is not. Every new screen added another shape to remember. Here a
 * mutation states which keys it affected and every screen reading those keys
 * reloads itself, so a third shape never has to be invented.
 *
 * Two correctness properties come from this file rather than from the screens:
 *
 * 1. **A response cannot land on the wrong filter.** Data is stored under its
 *    query key, so a slow answer for an abandoned filter is written to that
 *    filter's cache entry and is never rendered as the current one. The
 *    journal used to need a request counter for exactly this.
 *
 * 2. **An answered request is never retried.** A 403, 404, 409 or 422 is the
 *    backend's verdict, not a transient failure, and retrying a 401 would
 *    hammer a token that was deliberately revoked.
 */

import { QueryClient } from '@tanstack/react-query';

import { ApiError } from './client';
import type { DetectionReason } from './types';

/** Only unreachable-server failures are worth another attempt. */
const MAX_NETWORK_RETRIES = 2;

function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError) {
    // `status === 0` is this client's marker for "the request never reached a
    // server" -- wrong address, backend not running, phone off the network.
    // That is the one case where trying again can succeed on its own.
    return error.status === 0 && failureCount < MAX_NETWORK_RETRIES;
  }
  return failureCount < MAX_NETWORK_RETRIES;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 4000),
        // Short rather than zero: a screen remounting on navigation reuses
        // what it already has, while a surveillance journal still refreshes
        // often enough to be trusted. The backend is on the same machine or
        // the same LAN, so the request itself is cheap.
        staleTime: 10_000,
        gcTime: 5 * 60_000,
        // Coming back to the browser tab refetches. On a monitoring screen a
        // stale view is the failure mode that matters: the operator believes
        // they are looking at the current state of the hub.
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: {
        // Never automatic. A retried POST would enrol the same person twice,
        // and a retried DELETE would report an error for an entry that was in
        // fact deleted by the first attempt.
        retry: false,
      },
    },
  });
}

// -- cache keys -------------------------------------------------------------
//
// Written out in one registry rather than inline at each call site, because
// invalidation matches by PREFIX: `['journal']` covers every filter
// combination and every single event currently held. A key spelled slightly
// differently in two files would silently stop being invalidated -- the kind
// of defect that shows up as a screen displaying old data, not as an error.

/** The filter part of a journal key. `null` means "not filtered". */
export interface JournalKeyFilters {
  cameraId: string | null;
  status: DetectionReason | null;
  /**
   * The RELATIVE window ('7d'), not the absolute instant it resolves to.
   *
   * This matters: an absolute `since` computed from the clock would differ on
   * every render, so the key would never match itself and the journal would
   * refetch endlessly. The instant is computed inside the request instead.
   */
  datePreset: string;
}

export const queryKeys = {
  /** Everything journal-related: lists, single events, filter options. */
  journal: ['journal'] as const,
  journalList: (filters: JournalKeyFilters) => ['journal', 'list', filters] as const,
  journalEntry: (id: string) => ['journal', 'entry', id] as const,
  /**
   * One event's photo, held as a data URI.
   *
   * Under the 'journal' prefix so deleting an event drops its image with it.
   * The hook that reads this key deliberately overrides `gcTime`: a face is
   * biometric data and must not sit in memory for the default five minutes
   * after the screen showing it has gone.
   */
  journalSnapshot: (id: string) => ['journal', 'snapshot', id] as const,
  journalFilterOptions: ['journal', 'filter-options'] as const,
  /**
   * The latest events of one camera, for that camera's own page.
   *
   * A separate segment rather than a reuse of `journalList`, whose entries
   * belong to the paginated infinite query and have a different shape. It
   * still begins with 'journal', so deleting or purging events invalidates it
   * along with everything else under that prefix.
   */
  journalByCamera: (cameraId: string) => ['journal', 'by-camera', cameraId] as const,
  /**
   * How many entries a pending bulk deletion would destroy.
   *
   * Under the 'journal' prefix on purpose: after a purge the preview must not
   * keep showing the count it had before, or a second confirmation would be
   * offered for rows that are already gone.
   */
  journalPurgePreview: (filters: JournalKeyFilters) =>
    ['journal', 'purge-preview', filters] as const,

  /** Everything about monitored people. */
  people: ['people'] as const,
  peopleList: ['people', 'list'] as const,
  person: (id: string) => ['people', 'detail', id] as const,

  /** Everything about cameras. */
  cameras: ['cameras'] as const,
  camerasList: ['cameras', 'list'] as const,
  camera: (cameraId: string) => ['cameras', 'detail', cameraId] as const,
} as const;
