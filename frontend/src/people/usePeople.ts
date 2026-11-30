/**
 * People data: the hub's list, its filters, and the three writes.
 *
 * `peopleSignals.ts` is gone. It was the SECOND hand-written invalidation
 * channel and it had a different shape from the journal's -- a monotonic
 * version counter here, deleted ids there -- so both had to be kept in mind
 * at once. Each mutation below now names the keys it affected and every
 * screen reading those keys reloads itself.
 *
 * Filtering stays on the DEVICE here, and the asymmetry with the journal is
 * deliberate: `GET /api/whitelist/` is not paginated, so the loaded list IS
 * the whole set and filtering it locally is exact as well as instant, which
 * matters for a search box. The journal is paginated, so the same trick there
 * would describe only the loaded rows. If this route ever gains pagination,
 * this filtering has to move to the server for the journal's reason.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ApiError, people as peopleApi } from '../api/client';
import { queryKeys } from '../api/queryClient';
import type { Person, PersonCreate, PersonUpdate, UserRole } from '../api/types';

export interface PeopleFilters {
  /** Matched against name and email, case-insensitively. */
  search: string;
  role: UserRole | null;
  /** Narrow to people whose face is enrolled, or who still need enrolling. */
  enrolment: 'all' | 'enrolled' | 'missing';
}

export const EMPTY_PEOPLE_FILTERS: PeopleFilters = {
  search: '',
  role: null,
  enrolment: 'all',
};

export function countActivePeopleFilters(filters: PeopleFilters): number {
  let active = 0;
  if (filters.search.trim()) active += 1;
  if (filters.role) active += 1;
  if (filters.enrolment !== 'all') active += 1;
  return active;
}

function matches(person: Person, filters: PeopleFilters): boolean {
  if (filters.role && person.role !== filters.role) {
    return false;
  }
  if (filters.enrolment === 'enrolled' && !person.has_embedding) {
    return false;
  }
  if (filters.enrolment === 'missing' && person.has_embedding) {
    return false;
  }
  const needle = filters.search.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return (
    person.name.toLowerCase().includes(needle) ||
    (person.email ?? '').toLowerCase().includes(needle)
  );
}

/**
 * Sorted by name, in the cache rather than in the screen.
 *
 * Declared at module level so its identity is stable: an inline function
 * would be a new reference on every render, which `select` treats as a reason
 * to recompute.
 *
 * Sorting at all is not cosmetic -- the database returns insertion order, so
 * an unsorted list appears to shuffle itself after every edit.
 */
function byName(list: Person[]): Person[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}

export interface PeopleState {
  /** The people that pass the filters, ready to render. */
  visible: Person[];
  /** How many people the hub has in total, regardless of filters. */
  total: number;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  filters: PeopleFilters;
  setFilters: (next: PeopleFilters) => void;
  refresh: () => void;
}

export function usePeopleList() {
  return useQuery({
    queryKey: queryKeys.peopleList,
    queryFn: () => peopleApi.list(),
    select: byName,
  });
}

export function usePeople(): PeopleState {
  const [filters, setFilters] = useState<PeopleFilters>(EMPTY_PEOPLE_FILTERS);
  const query = usePeopleList();

  const all = query.data ?? [];

  return {
    visible: all.filter((person) => matches(person, filters)),
    total: all.length,
    loading: query.isPending,
    refreshing: query.isRefetching,
    error: query.isError
      ? query.error instanceof ApiError
        ? query.error.message
        : 'The people could not be loaded.'
      : null,
    filters,
    setFilters,
    refresh: () => void query.refetch(),
  };
}

/** One person together with their surveillance history. */
export function usePerson(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.person(id ?? ''),
    queryFn: () => peopleApi.get(id as string),
    enabled: Boolean(id),
  });
}

// -- writes -----------------------------------------------------------------
//
// Each mutation declares what its success invalidated. Three keys recur, for
// three distinct reasons:
//
//   queryKeys.people   -- the list and every loaded person detail
//   queryKeys.cameras  -- NOT invalidated by these: a permission referencing
//                         a camera does not change the camera itself. It is
//                         the camera screen that reads the people list, to
//                         show who a camera is granted to, and that read is
//                         refreshed by the people key above.
//   queryKeys.journal  -- only where recorded rows can change meaning.

export function useCreatePerson() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (person: PersonCreate) => peopleApi.create(person),
    // Only after the backend confirmed the write. Invalidating first would
    // make every screen reload to the state it already had, while reporting a
    // change that never happened.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.people });
    },
  });
}

export function useUpdatePerson() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: PersonUpdate }) =>
      peopleApi.update(id, changes),
    onSuccess: (_updated, { id }) => {
      // The list AND this person's own detail entry. The response is not
      // written into the cache directly: the backend derives
      // `has_app_access` from the role and may clear the password hash, so
      // the authoritative state after a role change is a fresh read.
      void queryClient.invalidateQueries({ queryKey: queryKeys.people });
      void queryClient.invalidateQueries({ queryKey: queryKeys.person(id) });
    },
  });
}

export function useDeletePerson() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => peopleApi.remove(id),
    onSuccess: (_result, id) => {
      // Removed rather than invalidated: refetching a deleted person would
      // only produce a 404.
      queryClient.removeQueries({ queryKey: queryKeys.person(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.people });
      // The journal keeps their events -- the audit trail outlives the person
      // by design -- but a camera that was blocked from deletion because this
      // person was granted it may now be deletable, and the camera screen
      // reads the people list to decide that.
    },
  });
}
