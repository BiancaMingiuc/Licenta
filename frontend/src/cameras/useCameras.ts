/**
 * The hub's cameras: reading them, and the four writes.
 *
 * A camera is a real entity, not free text. The backend validates every
 * `camera_id` in `allowed_cameras` against this registry, so offering a
 * free-text field anywhere would let a typo create a permission that never
 * matches -- the person would keep raising alerts in a zone they were meant
 * to be expected in, with no error reported anywhere. Every screen that needs
 * a camera id therefore selects from this list.
 *
 * Reading requires only a signed-in user (`require_app_access`), because the
 * journal needs camera NAMES to be readable: "Front Entrance" instead of
 * `cam_entrance`. Writing requires ADMIN -- registering a camera extends the
 * monitored perimeter.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiError, cameras as camerasApi } from '../api/client';
import { queryKeys } from '../api/queryClient';
import type { Camera, CameraCreate, CameraUpdate } from '../api/types';

export interface CamerasState {
  cameras: Camera[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  reload: () => void;
}

/**
 * Sorted with the disabled cameras last, then by name.
 *
 * Module-level so its identity is stable across renders, which is what
 * `select` compares.
 *
 * The ordering carries information: a disabled camera is a zone that is
 * knowingly unwatched, and grouping those together makes "what is currently
 * not being monitored" readable at a glance instead of scattered through an
 * alphabetical list.
 */
function byStatusThenName(list: Camera[]): Camera[] {
  return [...list].sort((a, b) => {
    if (a.enabled !== b.enabled) {
      return a.enabled ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

export function useCamerasQuery() {
  return useQuery({
    queryKey: queryKeys.camerasList,
    queryFn: () => camerasApi.list(),
    select: byStatusThenName,
  });
}

/** Kept as the shape the people screens already consume. */
export function useCameras(): CamerasState {
  const query = useCamerasQuery();

  return {
    cameras: query.data ?? [],
    loading: query.isPending,
    refreshing: query.isRefetching,
    error: query.isError
      ? query.error instanceof ApiError
        ? query.error.message
        : 'The cameras could not be loaded.'
      : null,
    reload: () => void query.refetch(),
  };
}

export function useCamera(cameraId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.camera(cameraId ?? ''),
    queryFn: () => camerasApi.get(cameraId as string),
    enabled: Boolean(cameraId),
  });
}

// -- writes -----------------------------------------------------------------

export function useCreateCamera() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (camera: CameraCreate) => camerasApi.create(camera),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.cameras });
      // The people screens offer allowed zones chosen from this registry, so
      // a newly registered camera has to become selectable there without the
      // administrator reloading the application.
      void queryClient.invalidateQueries({ queryKey: queryKeys.people });
    },
  });
}

export function useUpdateCamera() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ cameraId, changes }: { cameraId: string; changes: CameraUpdate }) =>
      camerasApi.update(cameraId, changes),
    onSuccess: (_updated, { cameraId }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.cameras });
      void queryClient.invalidateQueries({ queryKey: queryKeys.camera(cameraId) });
    },
  });
}

export function useDeleteCamera() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (cameraId: string) => camerasApi.remove(cameraId),
    onSuccess: (_result, cameraId) => {
      queryClient.removeQueries({ queryKey: queryKeys.camera(cameraId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.cameras });
      void queryClient.invalidateQueries({ queryKey: queryKeys.people });
    },
  });
}

/**
 * Human label for a camera id.
 *
 * Falls back to the raw id rather than to "Unknown camera": an id that is no
 * longer in the registry still identifies where an event happened, and hiding
 * it would make a journal entry unreadable precisely when a camera has been
 * removed.
 */
export function cameraLabel(cameras: Camera[], cameraId: string): string {
  const match = cameras.find((camera) => camera.camera_id === cameraId);
  return match ? match.name : cameraId;
}
