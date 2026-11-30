"""Snapshot retention enforcement (decision D5).

Decision D5 allows the photo of an IDENTIFIED person to be kept, so that the
one attack this design admits to -- holding a photograph of an enrolled person
up to the camera, which produces a ``KNOWN`` row because there is no liveness
check (limitation C1) -- leaves evidence rather than being indistinguishable
from the real person walking past.

The retention period is the entire safeguard that makes that acceptable. A
permanent archive of a household's faces would be a far larger liability than
the attack it defends against, so the promise is only worth making if
something actually enforces it. This module is that something.

Transport-agnostic on purpose, like ``DetectionService``: it raises no
``HTTPException``, because the caller that matters is the surveillance loop on
the Raspberry Pi, running in-process, for which an HTTP exception is
meaningless.

Security note -- why the path guard exists
------------------------------------------
``snapshot_path`` is not an internal value. It arrives as a string on
``DetectionRequest``, over HTTP, and is stored verbatim. This module then
deletes the file it names. Without a guard, that chain turns a stored string
into an arbitrary file deletion: a path of ``../../../app/main.py`` would be
accepted at write time and acted on here.

So a path is only deleted when it genuinely resolves inside the configured
snapshot directory. Anything else is reported as refused and left alone, which
makes the condition visible instead of silently skipped -- a sweeper that
quietly ignores rows it cannot handle would hide the fact that photos are
accumulating past their deadline.

The same guard protects the READ side (:func:`resolve_readable_snapshot`),
which is why both live here rather than beside their own callers. The two
risks are mirror images of each other: unguarded, one stored string becomes an
arbitrary file deletion, the other becomes an arbitrary file read. Written in
two places, one of them would eventually be fixed and the other forgotten.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from app.repositories.log_repo import LogRepository


def get_snapshot_root() -> Path:
    """The one directory snapshots may live in.

    Read per call rather than captured at import time, so a test can point it
    at a temporary directory and so the deployment on the Pi can set it
    without the module having been imported in a particular order.
    """
    configured = os.environ.get("SNAPSHOT_DIR")
    if configured:
        return Path(configured).resolve()
    # Beside the database file, under the backend's own data directory.
    return (Path(__file__).resolve().parents[2] / "data" / "snapshots").resolve()


def is_inside_snapshot_root(candidate: str) -> bool:
    """Whether this stored path is one this service is allowed to delete.

    ``resolve()`` is what does the work: it collapses ``..`` segments and
    follows symlinks, so a path that merely LOOKS contained ("snapshots/../..")
    is rejected on its real location rather than on its spelling.
    """
    root = get_snapshot_root()
    try:
        resolved = Path(candidate).resolve()
    except (OSError, ValueError):
        # An unresolvable path (invalid characters, a loop of symlinks) is not
        # a path we are willing to act on.
        return False
    return resolved == root or root in resolved.parents


class SnapshotUnavailable(Exception):
    """A stored snapshot cannot be served, and why.

    Transport-agnostic on purpose, like the rest of this module: the caller
    decides what an HTTP status is. ``code`` is what the caller branches on,
    ``message`` is what a human reads.

    The three codes are genuinely different situations and must not be
    collapsed into one "not found":

    - ``no_photo`` -- the event never had one. Expected, not a problem.
    - ``missing_file`` -- the row names a file that is not on disk. Either the
      retention sweeper deleted the file and died before clearing the column,
      or someone removed it by hand. Worth saying out loud rather than
      rendering as "no photo", because it means the journal and the disk
      disagree.
    - ``outside_root`` -- the stored path does not resolve inside the snapshot
      directory. That is the path-traversal condition, and it is a BUG, not a
      missing file. Reported loudly for the same reason the sweeper counts
      refusals instead of skipping them quietly.
    """

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


# Suffix -> media type, as an allow-list.
#
# Not sniffed from the file's content and not assumed to be JPEG: the path
# arrives over HTTP (see the module note above), so the only reason this
# service will serve a file at all is that its name matches a format the
# client asked for. Combined with the root guard it means a request cannot
# turn this route into a reader for the database file or a log that happens to
# sit under the snapshot directory.
SERVABLE_IMAGE_TYPES: dict[str, str] = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}


def resolve_readable_snapshot(row: dict) -> tuple[Path, str]:
    """The file to serve for this journal row, plus its media type.

    Takes the row rather than a path so that no caller has to handle
    ``snapshot_path`` itself -- the column is the one field the API
    deliberately does not expose, and the fewer places that touch it, the
    fewer places can leak it.

    Raises :class:`SnapshotUnavailable`. It performs NO access check: whether
    this caller may read this event is decided by ``LogService.get_log``, and
    duplicating that rule here would create a second copy of the RBAC policy
    that could drift from the first.
    """
    stored = row.get("snapshot_path")
    if not stored:
        raise SnapshotUnavailable("no_photo", "This event has no photo.")

    path = str(stored)

    if not is_inside_snapshot_root(path):
        # Same guard as the sweeper's, for the mirror-image reason. There it
        # prevents a stored string from deleting an arbitrary file; here it
        # prevents the same string from READING one. A route that served
        # whatever path the column held would be an arbitrary file read
        # reachable from a request body.
        raise SnapshotUnavailable(
            "outside_root",
            "This event's photo path does not resolve inside the snapshot "
            "directory and will not be served.",
        )

    resolved = Path(path).resolve()
    media_type = SERVABLE_IMAGE_TYPES.get(resolved.suffix.lower())
    if media_type is None:
        raise SnapshotUnavailable(
            "outside_root",
            "This event's photo is not stored in a servable image format.",
        )

    if not resolved.is_file():
        raise SnapshotUnavailable(
            "missing_file",
            "The photo file is no longer on the hub's disk, although the "
            "event still references it.",
        )

    return resolved, media_type


class SnapshotRetentionService:
    """Deletes photos whose retention deadline has passed."""

    def __init__(self, log_repo: Optional[LogRepository] = None) -> None:
        self.log_repo = log_repo or LogRepository()

    def purge_expired(self, now: Optional[datetime] = None, limit: int = 500) -> dict:
        """Delete every photo past its deadline; return what happened.

        Returns counts rather than nothing, because this runs unattended: if
        ``refused`` or ``failed`` is non-zero, photos are being kept past the
        period the system promised, and that has to be observable.

        ``now`` is injectable so a test can place a deadline in the past
        without sleeping, and so the Pi can run a catch-up pass with an
        explicit instant after being offline.
        """
        moment = (now or datetime.now(timezone.utc)).isoformat().replace("+00:00", "Z")
        rows = self.log_repo.expired_snapshots(now=moment, limit=limit)

        deleted = 0
        already_gone = 0
        refused = 0
        failed = 0

        for row in rows:
            path = str(row["snapshot_path"])

            if not is_inside_snapshot_root(path):
                # Left in place deliberately. Clearing the column would erase
                # the only evidence that a path outside the snapshot directory
                # was ever written, which is a bug worth finding rather than
                # hiding.
                refused += 1
                continue

            try:
                # The file goes FIRST, the column second. If the process dies
                # between the two, the row still names the file and the next
                # pass finishes the job. In the other order a crash would
                # orphan the file permanently: nothing would remember it
                # existed, so nothing would ever delete it.
                Path(path).unlink(missing_ok=True)
            except OSError:
                # A locked or unwritable file: the column stays, so the next
                # pass retries instead of declaring a deletion that did not
                # happen.
                failed += 1
                continue

            if self.log_repo.clear_snapshot(str(row["id"])):
                deleted += 1
            else:
                # The event was removed by a purge between the two queries.
                # The file is gone either way, which is the outcome that
                # matters.
                already_gone += 1

        return {
            "deleted": deleted,
            "already_gone": already_gone,
            "refused": refused,
            "failed": failed,
            # True when the batch limit was reached, so the caller knows to run
            # again rather than assume the backlog is clear.
            "more_pending": len(rows) >= limit,
        }
