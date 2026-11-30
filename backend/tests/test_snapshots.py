"""Snapshot retention (decision D5).

What these tests protect is a promise rather than a feature. D5 allows the
photo of a KNOWN person to be stored, and the ONLY thing that makes that
acceptable is that it is deleted on time. A retention period nothing enforces
is not a safeguard, it is a sentence in a document.

Three properties, in order of how badly each one fails:

1. **The deadline is written at capture time**, not recomputed later. A photo
   captured under a 24-hour promise must still go after 24 hours even if the
   policy is later relaxed to 7 days.
2. **The sweeper refuses a path outside the snapshot directory.**
   ``snapshot_path`` arrives over HTTP and is stored verbatim, so without this
   guard the sweeper is an arbitrary file deletion reachable from a request
   body.
3. **The file goes before the column is cleared.** In the other order a crash
   between the two orphans the file permanently, because nothing would
   remember it existed.
"""

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

from app.config.database import get_connection
from app.repositories.log_repo import LogRepository
from app.schemas.detection_schema import (
    KNOWN_SNAPSHOT_RETENTION_HOURS,
    SNAPSHOT_RETENTION_HOURS,
    may_store_snapshot,
    snapshot_expires_at,
)
from app.services.snapshot_service import (
    SnapshotRetentionService,
    is_inside_snapshot_root,
)
from tests.base import DEFAULT_CAMERA_ID, HUB_ID, AuthenticatedApiTestCase


class RetentionPolicyTests(AuthenticatedApiTestCase):
    """The policy table itself, before anything touches a file."""

    def test_an_identified_person_now_has_a_deadline(self):
        """D5's actual change: KNOWN went from 'discard' to 'keep, briefly'."""
        captured = datetime(2026, 11, 24, 12, 0, tzinfo=timezone.utc)

        for reason in ("KNOWN", "UNEXPECTED_ZONE"):
            self.assertTrue(may_store_snapshot(reason), reason)
            expiry = snapshot_expires_at(reason, captured)
            self.assertIsNotNone(expiry, reason)
            self.assertEqual(
                expiry,
                (captured + timedelta(hours=KNOWN_SNAPSHOT_RETENTION_HOURS))
                .isoformat()
                .replace("+00:00", "Z"),
                reason,
            )

    def test_an_unidentified_person_has_no_automatic_expiry(self):
        """The image is the only record of who was there, so no clock runs.

        `None` here means 'never expires automatically', which is why
        `may_store_snapshot` is a separate question: a caller that read `None`
        as 'not allowed' would delete exactly the photos that matter most.
        """
        captured = datetime(2026, 11, 24, 12, 0, tzinfo=timezone.utc)

        for reason in ("INTRUDER", "EMPTY_WHITELIST"):
            self.assertTrue(may_store_snapshot(reason), reason)
            self.assertIsNone(snapshot_expires_at(reason, captured), reason)

    def test_a_fault_stores_no_photo_at_all(self):
        """No person is involved in a fault, so there is nothing to photograph."""
        for reason in ("CAMERA_UNKNOWN", "CAMERA_DISABLED", "DEGRADED"):
            self.assertFalse(may_store_snapshot(reason), reason)
            self.assertNotIn(reason, SNAPSHOT_RETENTION_HOURS, reason)

    def test_every_reason_is_covered_by_the_policy(self):
        """A reason added later cannot quietly default to storing nothing.

        Asserted as an exact set so adding an eighth reason fails HERE, where
        the fix is one line, instead of in production where the symptom is a
        missing photo nobody looks for.
        """
        self.assertEqual(
            set(SNAPSHOT_RETENTION_HOURS),
            {"KNOWN", "UNEXPECTED_ZONE", "INTRUDER", "EMPTY_WHITELIST"},
        )


class RetentionDeadlineIsStoredTests(AuthenticatedApiTestCase):
    """The deadline must live on the row, not be re-derived from the policy."""

    def insert_with_photo(self, status: str, expires_at, path: str) -> str:
        repo = LogRepository()
        event = repo.create(
            {
                "hub_id": HUB_ID,
                "camera_id": DEFAULT_CAMERA_ID,
                "user_id": None,
                "user_name": "Unknown Person",
                "status": status,
                "snapshot_path": path,
                "snapshot_expires_at": expires_at,
            }
        )
        return str(event["id"])

    async def test_the_stored_deadline_survives_a_policy_change(self):
        """The promise made at capture is honoured, not the current setting.

        Simulated by storing a deadline that the CURRENT policy would never
        produce. The sweeper must still act on the stored value: the storage
        period is part of what the data subject was told at collection, so
        relaxing the policy afterwards must not extend a photo's life.
        """
        with TemporaryDirectory() as directory:
            os.environ["SNAPSHOT_DIR"] = directory
            try:
                photo = Path(directory) / "known.jpg"
                photo.write_bytes(b"not-a-real-jpeg")

                # A deadline one hour in the past, which no current policy
                # value would generate for a freshly captured photo.
                past = (
                    (datetime.now(timezone.utc) - timedelta(hours=1))
                    .isoformat()
                    .replace("+00:00", "Z")
                )
                event_id = self.insert_with_photo("KNOWN", past, str(photo))

                outcome = SnapshotRetentionService().purge_expired()

                self.assertEqual(outcome["deleted"], 1, outcome)
                self.assertFalse(photo.exists(), "the file should be gone")

                with get_connection() as connection:
                    row = connection.execute(
                        "SELECT snapshot_path, snapshot_expires_at, status "
                        "FROM logs WHERE id = ?",
                        (event_id,),
                    ).fetchone()

                # The EVENT survives: "a known person passed at 14:02" is the
                # audit record and has its own retention. Only the photo went.
                self.assertIsNotNone(row)
                self.assertEqual(row["status"], "KNOWN")
                self.assertIsNone(row["snapshot_path"])
                self.assertIsNone(row["snapshot_expires_at"])
            finally:
                os.environ.pop("SNAPSHOT_DIR", None)

    async def test_a_photo_before_its_deadline_is_left_alone(self):
        with TemporaryDirectory() as directory:
            os.environ["SNAPSHOT_DIR"] = directory
            try:
                photo = Path(directory) / "fresh.jpg"
                photo.write_bytes(b"not-a-real-jpeg")

                future = (
                    (datetime.now(timezone.utc) + timedelta(hours=12))
                    .isoformat()
                    .replace("+00:00", "Z")
                )
                self.insert_with_photo("KNOWN", future, str(photo))

                outcome = SnapshotRetentionService().purge_expired()

                self.assertEqual(outcome["deleted"], 0, outcome)
                self.assertTrue(photo.exists(), "the file is not due yet")
            finally:
                os.environ.pop("SNAPSHOT_DIR", None)

    async def test_an_intruder_photo_is_never_swept(self):
        """No deadline means no automatic deletion, however old it gets.

        The sweeper selects on `snapshot_expires_at IS NOT NULL`, so a NULL
        deadline is invisible to it. Pinned because the opposite behaviour --
        a sweeper that treats NULL as "expired" -- would delete precisely the
        photos that are the only record of an unidentified person.
        """
        with TemporaryDirectory() as directory:
            os.environ["SNAPSHOT_DIR"] = directory
            try:
                photo = Path(directory) / "intruder.jpg"
                photo.write_bytes(b"not-a-real-jpeg")

                self.insert_with_photo("INTRUDER", None, str(photo))

                outcome = SnapshotRetentionService().purge_expired()

                self.assertEqual(outcome["deleted"], 0, outcome)
                self.assertTrue(photo.exists())
            finally:
                os.environ.pop("SNAPSHOT_DIR", None)


class SweeperPathGuardTests(AuthenticatedApiTestCase):
    """`snapshot_path` is client-supplied, so the sweeper must not trust it."""

    def test_a_traversing_path_is_rejected(self):
        with TemporaryDirectory() as directory:
            os.environ["SNAPSHOT_DIR"] = directory
            try:
                self.assertTrue(
                    is_inside_snapshot_root(str(Path(directory) / "a.jpg"))
                )
                # Spelled as if it were contained, but resolves elsewhere.
                self.assertFalse(
                    is_inside_snapshot_root(
                        str(Path(directory) / ".." / ".." / "main.py")
                    )
                )
                self.assertFalse(is_inside_snapshot_root("/etc/passwd"))
                self.assertFalse(is_inside_snapshot_root("C:\\Windows\\System32\\cmd.exe"))
            finally:
                os.environ.pop("SNAPSHOT_DIR", None)

    async def test_an_outside_path_is_refused_and_reported_not_skipped(self):
        """Refusal must be counted, so the condition is findable.

        A sweeper that quietly ignored rows it could not handle would hide the
        fact that photos are accumulating past their deadline -- the exact
        failure the retention promise is supposed to rule out.
        """
        with TemporaryDirectory() as snapshots, TemporaryDirectory() as elsewhere:
            os.environ["SNAPSHOT_DIR"] = snapshots
            try:
                outsider = Path(elsewhere) / "precious.txt"
                outsider.write_text("must survive", encoding="utf-8")

                past = (
                    (datetime.now(timezone.utc) - timedelta(hours=1))
                    .isoformat()
                    .replace("+00:00", "Z")
                )
                LogRepository().create(
                    {
                        "hub_id": HUB_ID,
                        "camera_id": DEFAULT_CAMERA_ID,
                        "user_id": None,
                        "user_name": "Unknown Person",
                        "status": "KNOWN",
                        "snapshot_path": str(outsider),
                        "snapshot_expires_at": past,
                    }
                )

                outcome = SnapshotRetentionService().purge_expired()

                self.assertEqual(outcome["refused"], 1, outcome)
                self.assertEqual(outcome["deleted"], 0, outcome)
                self.assertTrue(outsider.exists(), "a file outside the root must survive")
            finally:
                os.environ.pop("SNAPSHOT_DIR", None)

    async def test_a_file_already_gone_still_clears_the_row(self):
        """Deleting a file that vanished is success, not an error.

        Otherwise one manually removed file would keep its row in the sweeper's
        queue forever, and `failed` would stay non-zero permanently -- which
        would train whoever reads that number to ignore it.
        """
        with TemporaryDirectory() as directory:
            os.environ["SNAPSHOT_DIR"] = directory
            try:
                missing = Path(directory) / "already-deleted.jpg"

                past = (
                    (datetime.now(timezone.utc) - timedelta(hours=1))
                    .isoformat()
                    .replace("+00:00", "Z")
                )
                LogRepository().create(
                    {
                        "hub_id": HUB_ID,
                        "camera_id": DEFAULT_CAMERA_ID,
                        "user_id": None,
                        "user_name": "Unknown Person",
                        "status": "KNOWN",
                        "snapshot_path": str(missing),
                        "snapshot_expires_at": past,
                    }
                )

                outcome = SnapshotRetentionService().purge_expired()

                self.assertEqual(outcome["deleted"], 1, outcome)
                self.assertEqual(outcome["failed"], 0, outcome)
            finally:
                os.environ.pop("SNAPSHOT_DIR", None)


class SnapshotStaysOutOfTheApiTests(AuthenticatedApiTestCase):
    """Storing more photos must not widen what the API discloses."""

    async def test_the_path_is_withheld_but_the_deadline_is_published(self):
        """The two snapshot columns are deliberately treated differently.

        An earlier version of this test asserted that `snapshot_expires_at`
        was hidden too, on the grounds that the client had no decision to make
        with it. D5 removed that ground: the photo of an IDENTIFIED person is
        now kept, and the retention period is the entire reason that is
        acceptable. "How long is my image kept?" is the question the data
        subject actually has, so the app has to be able to answer it.

        It is published rather than derived in the client because the stored
        value is the promise made at CAPTURE time. A client applying today's
        policy table would state 7 days for a photo taken under a 24-hour
        promise -- the precise error the stored deadline exists to prevent.

        The path stays withheld. It names a location on the hub's disk, which
        no client has any use for, and withholding it is what makes the
        dedicated image route the only way to reach a face.
        """
        past = (
            (datetime.now(timezone.utc) - timedelta(hours=1))
            .isoformat()
            .replace("+00:00", "Z")
        )
        event = LogRepository().create(
            {
                "hub_id": HUB_ID,
                "camera_id": DEFAULT_CAMERA_ID,
                "user_id": None,
                "user_name": "Unknown Person",
                "status": "KNOWN",
                "snapshot_path": "/tmp/whatever.jpg",
                "snapshot_expires_at": past,
            }
        )

        response = await self.client.get(
            f"/api/logs/{event['id']}", headers=self.admin_auth
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertNotIn("snapshot_path", body)
        self.assertTrue(body["has_snapshot"])
        self.assertIn("snapshot_expires_at", body)
        self.assertIsNotNone(body["snapshot_expires_at"])

    async def test_an_intruder_photo_reports_no_deadline_rather_than_none_at_all(self):
        """Null deadline plus a photo is a THIRD state, not a missing value.

        `has_snapshot=true, snapshot_expires_at=null` means "kept until an
        administrator removes it". A client that read null as "no photo" would
        hide exactly the images that are the only record of who was there.
        """
        event = LogRepository().create(
            {
                "hub_id": HUB_ID,
                "camera_id": DEFAULT_CAMERA_ID,
                "user_id": None,
                "user_name": "Unknown Person",
                "status": "INTRUDER",
                "snapshot_path": "/tmp/intruder.jpg",
                "snapshot_expires_at": None,
            }
        )

        response = await self.client.get(
            f"/api/logs/{event['id']}", headers=self.admin_auth
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertTrue(body["has_snapshot"])
        self.assertIsNone(body["snapshot_expires_at"])


class SnapshotServingTests(AuthenticatedApiTestCase):
    """`GET /api/logs/{id}/snapshot` -- the only way a face leaves the hub.

    The route is a deliberate exception to the rule that this API returns no
    biometric images, so every guard around it is pinned here. Two of them are
    not about features at all: the stored path arrives over HTTP, so without
    the root guard and the format allow-list this route is an arbitrary file
    reader reachable from a request body -- the mirror image of the deletion
    risk `SweeperPathGuardTests` covers.
    """

    async def asyncSetUp(self) -> None:
        await super().asyncSetUp()
        self.snapshot_dir = TemporaryDirectory()
        os.environ["SNAPSHOT_DIR"] = self.snapshot_dir.name

    async def asyncTearDown(self) -> None:
        os.environ.pop("SNAPSHOT_DIR", None)
        self.snapshot_dir.cleanup()
        await super().asyncTearDown()

    def write_photo(self, name: str, content: bytes = b"\xff\xd8\xff-fake-jpeg") -> Path:
        photo = Path(self.snapshot_dir.name) / name
        photo.write_bytes(content)
        return photo

    def insert_event(
        self,
        status: str = "INTRUDER",
        path: str | None = None,
        user_id: str | None = None,
        hub_id: str = HUB_ID,
        expires_at: str | None = None,
    ) -> str:
        event = LogRepository().create(
            {
                "hub_id": hub_id,
                "camera_id": DEFAULT_CAMERA_ID,
                "user_id": user_id,
                "user_name": "Unknown Person" if user_id is None else "Someone",
                "status": status,
                "snapshot_path": path,
                "snapshot_expires_at": expires_at,
            }
        )
        return str(event["id"])

    async def test_an_admin_receives_the_image_bytes(self):
        photo = self.write_photo("intruder.jpg")
        event_id = self.insert_event(path=str(photo))

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["content-type"], "image/jpeg")
        self.assertEqual(response.content, photo.read_bytes())

    async def test_the_response_forbids_caching(self):
        """A face in a disk cache outlives the retention deadline.

        Without this header the browser on a shared laptop keeps the image
        after the hub deleted it, and the next account signed in can be shown
        it from the cache. The retention promise would then hold on the hub and
        be false on the device that displayed it.
        """
        photo = self.write_photo("cached.jpg")
        event_id = self.insert_event(path=str(photo))

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("no-store", response.headers["cache-control"])

    async def test_the_stored_file_name_is_not_disclosed(self):
        """Content-Disposition must not re-leak what the entity withholds.

        Starlette names the file after the path it served. The stored name is
        chosen by the capture loop and is part of the on-disk layout the API
        deliberately hides, so the header carries the event id instead.
        """
        photo = self.write_photo("2026-11-29_cam_entrance_0421.jpg")
        event_id = self.insert_event(path=str(photo))

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
        )

        self.assertEqual(response.status_code, 200, response.text)
        disposition = response.headers["content-disposition"]
        self.assertIn("inline", disposition)
        self.assertNotIn("2026-11-29_cam_entrance_0421", disposition)
        self.assertIn(event_id, disposition)

    async def test_an_event_without_a_photo_answers_404(self):
        event_id = self.insert_event(status="KNOWN", path=None)

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
        )

        self.assertEqual(response.status_code, 404, response.text)

    async def test_a_path_outside_the_snapshot_directory_is_refused_loudly(self):
        """Refused with 500, not 404, and the file is not served.

        A 404 would read as "no photo here" and hide the only symptom of a
        path-traversal value having been stored. The sweeper counts the same
        condition as `refused` for the same reason.
        """
        with TemporaryDirectory() as elsewhere:
            outsider = Path(elsewhere) / "secret.jpg"
            outsider.write_bytes(b"must-not-be-served")
            event_id = self.insert_event(path=str(outsider))

            response = await self.client.get(
                f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
            )

            self.assertEqual(response.status_code, 500, response.text)
            self.assertNotIn(b"must-not-be-served", response.content)

    async def test_a_traversing_path_cannot_read_a_file_outside_the_root(self):
        """The spelling is contained, the resolved location is not.

        This is the attack shape: `snapshot_path` reaches the database as a
        string from a request body, so a value that merely looks like it sits
        under the snapshot directory must still be judged on where it really
        resolves. `resolve()` is what collapses the `..` before the decision.
        """
        outsider = Path(self.snapshot_dir.name).parent / "escaped.jpg"
        outsider.write_bytes(b"must-not-be-served")
        try:
            traversing = Path(self.snapshot_dir.name) / ".." / "escaped.jpg"
            event_id = self.insert_event(path=str(traversing))

            response = await self.client.get(
                f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
            )

            self.assertEqual(response.status_code, 500, response.text)
            self.assertNotIn(b"must-not-be-served", response.content)
        finally:
            outsider.unlink(missing_ok=True)

    async def test_a_non_image_inside_the_root_is_not_served(self):
        """Containment alone is not enough to serve a file.

        The database, a log, or an export dropped under the snapshot
        directory would otherwise be readable through an image route. The
        format allow-list is a second, independent condition.
        """
        intruder_db = self.write_photo("access.sqlite3", b"SQLite format 3\x00")
        event_id = self.insert_event(path=str(intruder_db))

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
        )

        self.assertEqual(response.status_code, 500, response.text)
        self.assertNotIn(b"SQLite format 3", response.content)

    async def test_a_row_naming_a_vanished_file_answers_404(self):
        """Distinguished from "no photo" in the message, not in the status.

        Both are 404 to the client, but the journal and the disk disagreeing
        is a condition an operator should be able to read, not one that looks
        identical to an event that never had an image.
        """
        event_id = self.insert_event(path=str(Path(self.snapshot_dir.name) / "gone.jpg"))

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
        )

        self.assertEqual(response.status_code, 404, response.text)
        self.assertIn("no longer on the hub", response.json()["detail"])

    async def test_another_hubs_photo_is_unreachable(self):
        photo = self.write_photo("other-hub.jpg")
        event_id = self.insert_event(path=str(photo), hub_id="HUB_OTHER")

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.admin_auth
        )

        self.assertEqual(response.status_code, 404, response.text)


class SnapshotRoleBoundaryTests(AuthenticatedApiTestCase):
    """Who may read a face, derived from who may read the event.

    The route imposes no access rule of its own. That is what is pinned here,
    and decision D6 is what makes it worth pinning: when the journal rule was
    widened, the photo rule had to follow WITHOUT being edited. A second,
    narrower rule for images would have survived the change and silently kept
    hiding photos the journal was now showing.

    What remains refused is the tenant boundary, which is independent of the
    person scope and is asserted below on the widened role.
    """

    async def asyncSetUp(self) -> None:
        await super().asyncSetUp()
        self.snapshot_dir = TemporaryDirectory()
        os.environ["SNAPSHOT_DIR"] = self.snapshot_dir.name
        self.app_user = await self.create_user(
            name="Photo Reader",
            role="APP_USER",
            email="photos@example.com",
            password="photos-password-123",
            allowed_cameras=[DEFAULT_CAMERA_ID],
        )
        token = await self.login("photos@example.com", "photos-password-123")
        self.app_user_auth = self.auth(token)

    async def asyncTearDown(self) -> None:
        os.environ.pop("SNAPSHOT_DIR", None)
        self.snapshot_dir.cleanup()
        await super().asyncTearDown()

    def photo_event(
        self,
        status: str,
        user_id: str | None,
        name: str,
        hub_id: str = HUB_ID,
    ) -> str:
        photo = Path(self.snapshot_dir.name) / name
        photo.write_bytes(b"\xff\xd8\xff-fake-jpeg")
        event = LogRepository().create(
            {
                "hub_id": hub_id,
                "camera_id": DEFAULT_CAMERA_ID,
                "user_id": user_id,
                "user_name": "Unknown Person" if user_id is None else "Photo Reader",
                "status": status,
                "snapshot_path": str(photo),
                "snapshot_expires_at": None,
            }
        )
        return str(event["id"])

    async def test_an_app_user_reads_an_intruder_photo(self):
        """The case D6 exists for. This assertion was INVERTED.

        An INTRUDER row carries no `user_id`, so under the old rule it matched
        no APP_USER and its photo was unreachable for every non-admin account.
        The picture of the stranger -- the single most useful thing the system
        produces -- was the one picture the app could not show.
        """
        event_id = self.photo_event("INTRUDER", None, "stranger.jpg")

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.app_user_auth
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["content-type"], "image/jpeg")

    async def test_an_app_user_can_read_their_own_photo(self):
        """Their own face, on their own event: the data subject's own data."""
        event_id = self.photo_event("KNOWN", str(self.app_user["id"]), "self.jpg")

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.app_user_auth
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["content-type"], "image/jpeg")

    async def test_an_app_user_reads_another_enrolled_persons_photo(self):
        """Also inverted by D6, and this is the part with a real cost.

        D6 was asked for explicitly: the app should show the face of anyone who
        passed a camera, enrolled or not. The consequence is that every
        account able to sign in can see the stored face of every enrolled
        person -- biometric data about third parties, not only about strangers.

        Pinned as a test rather than left implicit because it is the
        assertion the data-protection chapter has to defend. If the policy is
        ever narrowed, THIS test is the one that must fail first.
        """
        other = await self.create_user(
            name="Another Person",
            role="MONITORED",
            allowed_cameras=[DEFAULT_CAMERA_ID],
        )
        event_id = self.photo_event("KNOWN", str(other["id"]), "other-person.jpg")

        response = await self.client.get(
            f"/api/logs/{event_id}/snapshot", headers=self.app_user_auth
        )

        self.assertEqual(response.status_code, 200, response.text)

    async def test_another_hubs_photo_stays_unreachable_for_both_roles(self):
        """The boundary D6 did NOT remove.

        Widening the person scope must not widen the tenant scope: `hub_id`
        comes from the token on every call. Asserted on both roles because the
        danger of removing a restriction is removing more than intended.
        """
        event_id = self.photo_event(
            "INTRUDER", None, "foreign.jpg", hub_id="HUB_OTHER"
        )

        for label, headers in (
            ("admin", self.admin_auth),
            ("app_user", self.app_user_auth),
        ):
            response = await self.client.get(
                f"/api/logs/{event_id}/snapshot", headers=headers
            )
            self.assertEqual(response.status_code, 404, f"{label}: {response.text}")

    async def test_an_unauthenticated_request_is_refused(self):
        """D6 widened what a SIGNED-IN account reads, nothing more.

        A face must still require a token. Pinned beside the widening,
        because "everyone who can sign in" is one careless edit away from
        "everyone".
        """
        event_id = self.photo_event("INTRUDER", None, "anonymous.jpg")

        response = await self.client.get(f"/api/logs/{event_id}/snapshot")

        self.assertEqual(response.status_code, 401, response.text)
