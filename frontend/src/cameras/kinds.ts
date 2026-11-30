/**
 * How the three camera kinds are presented, and what `source` means for each.
 *
 * `source` is free text in the backend on purpose: the only real validation
 * is trying to open the stream, which happens in phase 3 on the hub. That
 * makes this file important rather than decorative -- without per-kind
 * guidance the field accepts "0" for an RTSP camera and a URL for a USB one,
 * and the mistake is only discovered on the Raspberry Pi, where the camera
 * simply never opens and the zone is silently unwatched.
 *
 * So the form teaches the format instead of validating it after the fact.
 */

import type { CameraKind } from '../api/types';

export interface CameraKindPresentation {
  label: string;
  /** Material icon name. Meaning must survive without colour. */
  icon: string;
  /** One line stating what this kind of camera is. */
  summary: string;
  /** What goes into `source` for this kind. */
  sourceLabel: string;
  sourcePlaceholder: string;
  sourceHelp: string;
  /**
   * Whether a missing `source` makes the camera unusable on the hub.
   *
   * A USB or CSI camera has a sane default to fall back on (the first device,
   * the ribbon port). An RTSP camera has nothing to guess: without a URL
   * there is no stream at all. The form WARNS in that case rather than
   * refusing, because the backend accepts it and an administrator may
   * legitimately register the camera before the installer gives them the URL.
   */
  sourceEssential: boolean;
}

/** Order shown in the form: cheapest and most common first. */
export const CAMERA_KIND_ORDER: readonly CameraKind[] = ['USB', 'CSI', 'RTSP'];

export const CAMERA_KINDS: Record<CameraKind, CameraKindPresentation> = {
  USB: {
    label: 'USB camera',
    icon: 'usb',
    summary: 'A webcam plugged into the hub.',
    sourceLabel: 'Device index',
    sourcePlaceholder: '0',
    sourceHelp:
      'The device number OpenCV opens. The first camera is 0, the second 1. Leave empty to ' +
      'use the first available device.',
    sourceEssential: false,
  },
  CSI: {
    label: 'CSI ribbon camera',
    icon: 'card-bulleted-outline',
    summary: 'The official camera module, on the ribbon connector.',
    sourceLabel: 'Port',
    sourcePlaceholder: '0',
    sourceHelp:
      'The CSI port the ribbon is connected to. A Raspberry Pi 4 has one, so this is ' +
      'normally 0 or left empty.',
    sourceEssential: false,
  },
  RTSP: {
    label: 'IP camera (RTSP)',
    icon: 'lan-connect',
    summary: 'A network camera reached over the local network.',
    sourceLabel: 'Stream URL',
    sourcePlaceholder: 'rtsp://192.168.1.50:554/stream1',
    sourceHelp:
      'The full RTSP address of the stream. Prefer a camera on the local network: a stream ' +
      'that leaves the house turns a local system into a remote one.',
    sourceEssential: true,
  },
};

export function cameraKindLabel(kind: CameraKind): string {
  return CAMERA_KINDS[kind]?.label ?? kind;
}

/**
 * Derive a valid `camera_id` from a display name.
 *
 * Exists to prevent a 422 the administrator cannot predict: the backend
 * requires `^[a-z0-9_]{2,40}$`, so "Front Entrance" is refused while
 * `front_entrance` is accepted. Suggesting the identifier means the rule is
 * followed by default and only has to be understood when it is overridden.
 *
 * Diacritics are stripped rather than transliterated: "Intrare Față" becomes
 * `intrare_fata`. An identifier is compared as text in permissions and in
 * journal rows, and "ț" written two different ways (precomposed versus
 * combining) are different strings that look identical on screen.
 */
export function suggestCameraId(name: string): string {
  return name
    .normalize('NFD')
    // Strip combining marks, which is what NFD separated out.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/** The backend's own rule, mirrored so the form can explain it before sending. */
export const CAMERA_ID_PATTERN = /^[a-z0-9_]{2,40}$/;

/** `null` when the id is acceptable, otherwise the reason it is not. */
export function validateCameraId(cameraId: string): string | null {
  if (cameraId.trim() === '') {
    return 'An identifier is required.';
  }
  if (!CAMERA_ID_PATTERN.test(cameraId)) {
    return (
      'Only lowercase letters, digits and underscores, 2 to 40 characters. ' +
      'For example: cam_entrance'
    );
  }
  return null;
}
