"""Detection contract schemas (decision D3).

Vocabulary
----------
Before decision D3 the system granted physical access, so the contract spoke
in terms of ``GRANTED``/``DENIED``. D3 removed the lock: the camera now
observes and alerts. A result is therefore no longer a permission but a
classification of what was detected.

There are two deliberately separate levels:

- ``DetectionReason`` -- the precise, fine-grained reason. This is what gets
  written to the journal and what the thesis evaluation chapter counts ("how
  many alerts were unknown persons rather than known persons in a zone they
  are not expected in").
- ``DetectionOutcome`` -- what the system must DO: nothing, raise a security
  alert, or raise a fault alert. The mobile app and the buzzer react to this
  level, not to the reason.

The split matters because an intruder alert and a fault alert have different
recipients: the first is a security signal, the second is maintenance. If they
were merged, a broken camera would produce notifications that look like
break-in attempts, and the user would learn to ignore them -- exactly the
behaviour that makes an alerting system useless.
"""

import os
from datetime import datetime, timedelta
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field

DetectionReason = Literal[
    # Expected person, in a zone where they are expected.
    "KNOWN",
    # Face not recognised. Together with EMPTY_WHITELIST, the only case in
    # which decision D2 allows the snapshot to be retained.
    "INTRUDER",
    # Person IDENTIFIED, but seen on a camera where they are not expected.
    # This stays a valid surveillance signal rather than an error:
    # `allowed_cameras` describes a person's normal zones, and a deviation is
    # worth reporting.
    "UNEXPECTED_ZONE",
    # Nobody enrolled in this hub. Any detected face is unknown by definition,
    # so the result is an ALERT, not a fault -- see the note on
    # OUTCOME_BY_REASON.
    "EMPTY_WHITELIST",
    # Frame received from an unregistered camera: a configuration error.
    "CAMERA_UNKNOWN",
    # Camera is registered but was disabled by an administrator.
    "CAMERA_DISABLED",
    # The system could not evaluate (database unavailable, model down, invalid
    # vector). A fault alert: staying silent would be the dangerous option.
    "DEGRADED",
]

DetectionOutcome = Literal["KNOWN", "ALERT", "FAULT"]

# Reason -> action mapping, kept in a single place so the service does not
# duplicate it.
#
# EMPTY_WHITELIST is classified as ALERT rather than FAULT, and that is a
# deliberate fail-loud choice: a fresh install guarding an empty house must
# alert on ANYONE who shows up, not stay silent because nobody has been
# enrolled yet. Silence would be the dangerous behaviour.
#
# CAMERA_DISABLED is FAULT rather than ALERT: the administrator turned that
# camera off on purpose, so an intruder alert would be a false positive. It is
# still reported, because a loop pushing frames from a disabled camera means
# the configuration is inconsistent.
OUTCOME_BY_REASON: Dict[str, DetectionOutcome] = {
    "KNOWN": "KNOWN",
    "INTRUDER": "ALERT",
    "UNEXPECTED_ZONE": "ALERT",
    "EMPTY_WHITELIST": "ALERT",
    "CAMERA_UNKNOWN": "FAULT",
    "CAMERA_DISABLED": "FAULT",
    "DEGRADED": "FAULT",
}

# ---------------------------------------------------------------------------
# Snapshot retention (decision D2, amended by D5)
# ---------------------------------------------------------------------------
# D2 discarded the photo of any IDENTIFIED person: the identity was already in
# the journal, so an extra image looked like biometric data without a purpose.
#
# D5 revises that, because one purpose does exist. The system has no liveness
# check (limitation C1), so a photograph of an enrolled person held up to the
# camera produces a KNOWN row -- the attack on this system is alert
# SUPPRESSION, not entry. Without an image there is no way to tell that row
# apart from the real person walking past, which makes the one attack the
# design admits to also the one attack it cannot evidence.
#
# So the photo of an identified person is now kept, but on a SHORT clock and
# for verification only, while an unidentified person's photo is kept until an
# administrator removes it. The retention period is the whole safeguard: a
# permanent archive of the household's faces would be a far larger liability
# than the attack it defends against.
#
# Hours per reason. A reason ABSENT from this mapping is never stored at all
# (the three faults: no person is involved, so there is nothing to photograph).
# A value of ``None`` means "no automatic expiry" -- kept until a manual purge.

# Retention for an identified person. Deliberately an environment variable:
# the choice between 24 hours and 7 days is still open (open point A4), and
# this way changing it is a deployment setting rather than a code edit, which
# also means the thesis can report measurements under both.
#
# The default is the SHORTER option, because while the decision is open the
# conservative direction is the one that stores less biometric data.
KNOWN_SNAPSHOT_RETENTION_HOURS: int = int(
    os.environ.get("SNAPSHOT_RETENTION_HOURS_IDENTIFIED", "24")
)

SNAPSHOT_RETENTION_HOURS: Dict[str, Optional[int]] = {
    # Identified, in an expected zone. Short clock: the only purpose is being
    # able to check that it really was the person and not a photo of them.
    "KNOWN": KNOWN_SNAPSHOT_RETENTION_HOURS,
    # Identified, but somewhere they are not expected. Same short clock: the
    # subject is a known person, so the same retention promise applies to
    # them. It is an ALERT, so it is far more likely to actually be looked at
    # inside the window.
    "UNEXPECTED_ZONE": KNOWN_SNAPSHOT_RETENTION_HOURS,
    # Unidentified person: the image is the ONLY record of who was there, so
    # it has no automatic expiry. An administrator decides when it goes.
    "INTRUDER": None,
    "EMPTY_WHITELIST": None,
}

# Kept as a derived set rather than a second literal, so the two can never
# disagree about which reasons may hold a photo.
REASONS_KEEPING_SNAPSHOT: frozenset[str] = frozenset(SNAPSHOT_RETENTION_HOURS)


def may_store_snapshot(reason: str) -> bool:
    """Whether a photo may be retained at all for this reason."""
    return reason in SNAPSHOT_RETENTION_HOURS


def snapshot_expires_at(reason: str, captured_at: datetime) -> Optional[str]:
    """When this reason's photo must be deleted, as an ISO-8601 UTC instant.

    ``None`` means no automatic expiry, not "expired" -- the two are different
    answers and the caller must not confuse them, which is why
    :func:`may_store_snapshot` is a separate question.

    The instant is computed at CAPTURE time and stored on the row, instead of
    being recomputed from the timestamp whenever the sweeper runs. That is a
    data-protection requirement rather than an optimization: the storage
    period is part of what the data subject is told at collection, so a photo
    captured under a 24-hour promise must still be deleted after 24 hours even
    if the policy is later relaxed to 7 days. Recomputing at sweep time would
    silently extend a promise that had already been made.
    """
    hours = SNAPSHOT_RETENTION_HOURS.get(reason)
    if hours is None:
        return None
    expiry = captured_at + timedelta(hours=hours)
    return expiry.isoformat().replace("+00:00", "Z")

# ---------------------------------------------------------------------------
# Journal coherence invariant
# ---------------------------------------------------------------------------
# A reason either names a specific person or it cannot name one at all. The
# rule lives here, beside the vocabulary, so every writer of the journal obeys
# the same one.
#
# ``DetectionService`` is coherent by construction: it fills the identity only
# when a candidate actually matched. The manual route ``POST /api/logs/``
# accepts whatever the client sends, and that is how the row
# "status=INTRUDER, user_name=Bianca" appeared during development. That row is
# self-contradictory -- INTRUDER means BY DEFINITION a person who was not
# identified -- and it corrupts the evaluation chapter of the thesis: counting
# intruder alerts would include an event that had a known subject.
REASONS_WITH_IDENTITY: frozenset[str] = frozenset({"KNOWN", "UNEXPECTED_ZONE"})

# Reasons that describe a person who WAS present but was not identified. The
# journal stores a placeholder name for these, so a listing never shows a row
# with no subject at all. Fault reasons involve no person, so the name is NULL.
REASONS_WITH_UNIDENTIFIED_PERSON: frozenset[str] = frozenset(
    {"INTRUDER", "EMPTY_WHITELIST"}
)


def describe_identity_conflict(reason: str, user_id: Optional[str]) -> Optional[str]:
    """Return why ``reason`` and ``user_id`` contradict each other, or ``None``.

    A plain function returning a message rather than a Pydantic validator or
    an exception, for one reason: the recognition loop on the Raspberry Pi
    writes journal rows in-process and must never receive an ``HTTPException``
    from a layer below it. The HTTP layer turns the message into a 422; the
    loop can log it and carry on.
    """
    if reason in REASONS_WITH_IDENTITY and not user_id:
        return (
            f"Status '{reason}' describes an identified person, so user_id is "
            "required. Use INTRUDER for a face that was not recognised."
        )
    if reason not in REASONS_WITH_IDENTITY and user_id:
        return (
            f"Status '{reason}' describes an event with no identified person, "
            "so user_id must be empty. Use KNOWN, or UNEXPECTED_ZONE if the "
            "person was seen on a camera where they are not expected."
        )
    return None


class DetectionRequest(BaseModel):
    """One evaluated frame, submitted by the local surveillance loop.

    ``hub_id`` is absent on purpose: it is derived from the caller's identity.

    ``embedding`` is the vector extracted from the live frame. Its length is
    not pinned in the schema because it depends on the model in use;
    compatibility is checked per candidate at comparison time.

    ``snapshot_path`` is the path of the photo captured by the local loop.
    Whether it is retained is decided by ``SNAPSHOT_RETENTION_HOURS`` (D2 as
    amended by D5), not by the caller: an identified person's photo is kept on
    a short clock, an unidentified person's until an administrator removes it,
    and a fault's is discarded even when supplied.
    """

    camera_id: str = Field(min_length=1, max_length=40)
    embedding: List[float] = Field(min_length=1)
    snapshot_path: Optional[str] = Field(default=None, max_length=500)


class DetectionResult(BaseModel):
    """The evaluation result together with the evidence that produced it.

    ``score`` and ``threshold`` are returned deliberately: without them an
    alert cannot be diagnosed ("was not recognised" versus "was recognised at
    0.48, below the 0.5 threshold"), and the threshold calibration planned for
    phase 3 would be blind.
    """

    outcome: DetectionOutcome
    reason: DetectionReason
    camera_id: str
    user_id: Optional[str] = None
    user_name: Optional[str] = None
    score: Optional[float] = None
    threshold: float
    # Absent only when even the journal write failed -- in that case the alert
    # was still raised, but the event could not be recorded.
    log_id: Optional[str] = None
    candidates_compared: int = 0
