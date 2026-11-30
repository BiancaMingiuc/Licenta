/**
 * Types mirroring the backend contract.
 *
 * These are NOT design choices: every type here is dictated by a Pydantic
 * schema in `backend/app/schemas`. They are written out by hand so the app
 * fails at compile time when the backend contract changes, instead of
 * failing at runtime on the demonstration machine.
 *
 * When a backend schema changes, this file is the single place to update.
 */

// -- roles and vocabulary ---------------------------------------------------

/** From `user_schema.UserRole`. */
export type UserRole = 'ADMIN' | 'APP_USER' | 'MONITORED';

/**
 * From `access_schema.DetectionReason`: the precise reason recorded in the
 * journal. Seven values, deliberately finer-grained than the action.
 */
export type DetectionReason =
  | 'KNOWN'
  | 'INTRUDER'
  | 'UNEXPECTED_ZONE'
  | 'EMPTY_WHITELIST'
  | 'CAMERA_UNKNOWN'
  | 'CAMERA_DISABLED'
  | 'DEGRADED';

/**
 * From `access_schema.DetectionOutcome`: what the system must DO.
 *
 * The UI reacts to this level, not to the reason. Keeping ALERT and FAULT
 * apart is a requirement, not a detail: a security alert and a broken camera
 * must not look the same, or the user learns to ignore both.
 */
export type DetectionOutcome = 'KNOWN' | 'ALERT' | 'FAULT';

/** From `camera_schema.CameraKind`. */
export type CameraKind = 'USB' | 'CSI' | 'RTSP';

// -- authentication ---------------------------------------------------------

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: 'bearer';
  role: UserRole;
  expires_in: number;
}

/** From `GET /api/auth/me`. Never contains the password hash or embedding. */
export interface CurrentUser {
  id: string;
  hub_id: string;
  name: string;
  role: UserRole;
  email: string | null;
}

// -- monitored people -------------------------------------------------------

/**
 * A person as returned by the API.
 *
 * `embedding` is absent by design: the biometric vector never leaves the
 * backend. The client only learns WHETHER a face is enrolled.
 */
export interface Person {
  id: string;
  hub_id: string;
  name: string;
  role: UserRole;
  has_app_access: boolean;
  email: string | null;
  allowed_cameras: string[];
  has_embedding: boolean;
}

export interface PersonCreate {
  name: string;
  role: UserRole;
  email?: string | null;
  /** Required for ADMIN and APP_USER; rejected for MONITORED. */
  password?: string;
  allowed_cameras?: string[];
  embedding?: number[];
}

export type PersonUpdate = Partial<Omit<PersonCreate, 'embedding'>> & {
  /**
   * Sent as `null` to delete the enrolled face while keeping the person and
   * their history.
   *
   * The backend uses `model_dump(exclude_unset=True)`, so it distinguishes
   * "field not sent" from "sent as null". That distinction is what makes
   * biometric erasure possible without deleting the audit trail: the face
   * vector goes, the recorded events stay.
   */
  embedding?: number[] | null;
};

/**
 * One person together with their surveillance history, from
 * `GET /api/whitelist/{id}` (`user_schema.UserDetail`).
 *
 * Kept as a separate type rather than an optional field on `Person`, because
 * the listing route genuinely does not return logs. A screen that needs the
 * history has to load the detail route, and the compiler says so instead of
 * the array silently being empty.
 */
export interface PersonDetail extends Person {
  logs: LogEntry[];
}

// -- cameras ----------------------------------------------------------------

export interface Camera {
  hub_id: string;
  camera_id: string;
  name: string;
  kind: CameraKind;
  source: string | null;
  enabled: boolean;
  created_at: string | null;
}

export interface CameraCreate {
  /** Lowercase ASCII, digits and underscores only, 2-40 characters. */
  camera_id: string;
  name: string;
  kind?: CameraKind;
  source?: string | null;
  /**
   * Whether the camera takes part in surveillance.
   *
   * Defaults to `true` server-side. A disabled camera does not merely stop
   * being listed: a detection arriving from it is recorded as
   * `CAMERA_DISABLED`, which is a FAULT, so the zone is knowingly unwatched
   * rather than quietly ignored.
   */
  enabled?: boolean;
}

/**
 * Partial update of a camera.
 *
 * `camera_id` is absent on purpose, mirroring the backend: it is written into
 * `allowed_cameras` and into every journal row, so renaming it would
 * invalidate permissions and orphan recorded events. The display name is what
 * changes instead.
 */
export type CameraUpdate = Partial<Omit<CameraCreate, 'camera_id'>>;

// -- journal ----------------------------------------------------------------

/**
 * One surveillance event.
 *
 * `snapshot_path` is deliberately absent from the API: it names a location on
 * the hub's disk. The image itself is served by
 * `GET /api/logs/{id}/snapshot`, under the same access rule as the event —
 * which since decision D6 means any signed-in account of a hub can read any
 * photo of that hub, enrolled people included.
 */
export interface LogEntry {
  id: string;
  hub_id: string;
  camera_id: string;
  user_id: string | null;
  user_name: string | null;
  status: DetectionReason;
  timestamp: string | null;
  has_snapshot: boolean;
  /**
   * When the photo must be deleted, or `null`.
   *
   * `null` means two DIFFERENT things and the pair with `has_snapshot` is
   * what tells them apart:
   *
   * - `has_snapshot: false` -- there is no photo, so no deadline.
   * - `has_snapshot: true` -- the photo has NO automatic expiry. That is an
   *   unidentified person's image, kept until an administrator removes it.
   *
   * Read as "no photo", the second case would hide exactly the images that
   * are the only record of who was present.
   *
   * It comes from the backend rather than being derived here from `status`:
   * the stored value is the promise made at CAPTURE time, so a photo taken
   * under a 24-hour policy still shows 24 hours after the policy is relaxed.
   */
  snapshot_expires_at: string | null;
}

export interface LogPage {
  items: LogEntry[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Query of `GET /api/logs/`.
 *
 * Every field here is applied by the DATABASE, not by the client over an
 * already-loaded page. That distinction is the reason these exist at all: the
 * list is paginated, so filtering the loaded rows would describe only those
 * rows while `total` still counted the rest -- the screen would claim "3
 * events" out of hundreds.
 *
 * `since` is inclusive, `before` is exclusive, so two adjacent ranges neither
 * overlap nor leave a gap.
 */
export interface LogQuery {
  camera_id?: string;
  status?: DetectionReason;
  /** A date (2026-10-20) or an ISO-8601 timestamp. Inclusive. */
  since?: string;
  /** A date (2026-10-20) or an ISO-8601 timestamp. Exclusive. */
  before?: string;
  limit?: number;
  offset?: number;
}

/**
 * From `GET /api/logs/filter-options`.
 *
 * `cameras` comes from the journal rather than the camera registry, so a
 * camera that was deleted but still has recorded events stays reachable by
 * filter.
 */
export interface JournalFilterOptions {
  cameras: string[];
  statuses: DetectionReason[];
}

/** Filters of `DELETE /api/logs/`. `confirm` is mandatory server-side. */
export interface PurgeQuery {
  confirm: true;
  camera_id?: string;
  status?: DetectionReason;
  /** A date (2026-10-20) or an ISO-8601 timestamp. */
  before?: string;
}

export interface PurgeResult {
  deleted: number;
  /** How many deleted entries referenced a snapshot file still on disk. */
  with_snapshot: number;
  filters: {
    camera_id: string | null;
    status: string | null;
    before: string | null;
  };
}

// -- detection --------------------------------------------------------------

export interface DetectionResult {
  outcome: DetectionOutcome;
  reason: DetectionReason;
  camera_id: string;
  user_id: string | null;
  user_name: string | null;
  score: number | null;
  threshold: number;
  log_id: string | null;
  candidates_compared: number;
}

// -- presentation helpers ---------------------------------------------------

/**
 * Which action level a journal status implies.
 *
 * Mirrors `access_schema.OUTCOME_BY_REASON`. The journal stores the reason,
 * so the UI needs this to decide how to present a row. Kept as a lookup
 * rather than an if-chain so a new reason cannot silently fall through
 * without a classification.
 */
export const OUTCOME_BY_REASON: Record<DetectionReason, DetectionOutcome> = {
  KNOWN: 'KNOWN',
  INTRUDER: 'ALERT',
  UNEXPECTED_ZONE: 'ALERT',
  EMPTY_WHITELIST: 'ALERT',
  CAMERA_UNKNOWN: 'FAULT',
  CAMERA_DISABLED: 'FAULT',
  DEGRADED: 'FAULT',
};
