"""Tests for the `cameras` entity and for permission validation.

Their purpose: `allowed_cameras` used to accept any text, which made
"multi-camera" a persistence feature rather than real scoping. These tests
demonstrate that a `camera_id` is a validated reference.

Since decision D3 the list no longer grants physical access; it states the
zones in which a person is EXPECTED. Validation matters just as much: a typo
would silently make someone unexpected everywhere, turning every normal
appearance into an alert.
"""

import unittest

from tests.base import DEFAULT_CAMERA_ID, AuthenticatedApiTestCase


class CameraCrudTests(AuthenticatedApiTestCase):
    async def test_seeded_default_camera_is_listed(self):
        cameras = (await self.client.get("/api/cameras/", headers=self.admin_auth)).json()
        self.assertEqual([c["camera_id"] for c in cameras], [DEFAULT_CAMERA_ID])

    async def test_create_and_update_camera(self):
        created = await self.create_camera(
            "cam_garage", name="Garage", kind="RTSP", source="rtsp://x"
        )
        self.assertEqual(created["kind"], "RTSP")
        self.assertTrue(created["enabled"])

        updated = await self.client.put(
            "/api/cameras/cam_garage",
            json={"enabled": False, "name": "Garage (off)"},
            headers=self.admin_auth,
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertFalse(updated.json()["enabled"])
        self.assertEqual(updated.json()["name"], "Garage (off)")

    async def test_duplicate_camera_id_is_rejected(self):
        response = await self.client.post(
            "/api/cameras/",
            json={"camera_id": DEFAULT_CAMERA_ID, "name": "Duplicate"},
            headers=self.admin_auth,
        )
        self.assertEqual(response.status_code, 409, response.text)

    async def test_invalid_camera_id_format_is_rejected(self):
        # A camera id ends up in file paths and in URLs, so it is restricted
        # to lowercase ASCII, digits and underscores.
        for invalid in ("Cam Entrance", "cam-entrance", "cam_entrançe", "x"):
            response = await self.client.post(
                "/api/cameras/",
                json={"camera_id": invalid, "name": "Invalid"},
                headers=self.admin_auth,
            )
            self.assertEqual(response.status_code, 422, f"{invalid}: {response.text}")

    async def test_camera_still_referenced_cannot_be_deleted(self):
        """Deletion must not silently change who is expected where."""
        await self.create_user(name="Expected Person", role="MONITORED")
        response = await self.client.delete(
            f"/api/cameras/{DEFAULT_CAMERA_ID}",
            headers=self.admin_auth,
        )
        self.assertEqual(response.status_code, 409, response.text)
        self.assertIn("still listed", response.json()["detail"])

    async def test_unused_camera_can_be_deleted(self):
        await self.create_camera("cam_yard", name="Yard")
        response = await self.client.delete("/api/cameras/cam_yard", headers=self.admin_auth)
        self.assertEqual(response.status_code, 200, response.text)

    async def test_app_user_can_read_but_not_write_cameras(self):
        await self.create_user(
            name="Application User",
            role="APP_USER",
            email="cameras@example.com",
            password="cameras-pass-1234",
        )
        token = await self.login("cameras@example.com", "cameras-pass-1234")

        read = await self.client.get("/api/cameras/", headers=self.auth(token))
        self.assertEqual(read.status_code, 200, read.text)

        write = await self.client.post(
            "/api/cameras/",
            json={"camera_id": "cam_intruder", "name": "Intruder"},
            headers=self.auth(token),
        )
        self.assertEqual(write.status_code, 403, write.text)


class AllowedCamerasValidationTests(AuthenticatedApiTestCase):
    async def test_unknown_camera_in_permissions_is_rejected(self):
        response = await self.client.post(
            "/api/whitelist/",
            json={
                "name": "Typo",
                "role": "MONITORED",
                "allowed_cameras": ["cam_entrnce"],
            },
            headers=self.admin_auth,
        )
        self.assertEqual(response.status_code, 422, response.text)
        self.assertIn("cam_entrnce", response.json()["detail"])

    async def test_permissions_are_deduplicated_and_sorted(self):
        await self.create_camera("cam_back", name="Back")
        user = await self.create_user(
            name="Several Zones",
            role="MONITORED",
            allowed_cameras=["cam_back", DEFAULT_CAMERA_ID, "cam_back"],
        )
        # Sorted alphabetically, so the stored order does not depend on the
        # order the administrator happened to type them in.
        self.assertEqual(user["allowed_cameras"], ["cam_back", DEFAULT_CAMERA_ID])

    async def test_update_validates_permissions_too(self):
        user = await self.create_user(name="To Be Updated", role="MONITORED")
        response = await self.client.put(
            f"/api/whitelist/{user['id']}",
            json={"allowed_cameras": ["cam_missing"]},
            headers=self.admin_auth,
        )
        self.assertEqual(response.status_code, 422, response.text)


class SingleCameraRouteTests(AuthenticatedApiTestCase):
    """`GET /api/cameras/{camera_id}`, which the camera detail screen loads from.

    The screen reads the camera by its own id rather than receiving it from
    the list, so that reloading the page on the web -- or opening a shared
    link -- still works. That makes this route load-bearing for the
    application, and until now nothing exercised it.
    """

    async def test_the_route_returns_the_camera(self):
        await self.create_camera("cam_hall", name="Hall", kind="CSI", source="0")
        response = await self.client.get("/api/cameras/cam_hall", headers=self.admin_auth)
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["camera_id"], "cam_hall")
        self.assertEqual(body["name"], "Hall")
        self.assertEqual(body["kind"], "CSI")

    async def test_an_unknown_identifier_is_not_found(self):
        response = await self.client.get("/api/cameras/cam_missing", headers=self.admin_auth)
        self.assertEqual(response.status_code, 404, response.text)

    async def test_a_camera_of_another_hub_is_not_found(self):
        """Multi-tenant isolation on the route the detail screen uses.

        The hub comes from the token, never from the client, so a camera id
        that exists in a different hub must be indistinguishable from one that
        does not exist at all. Answering 403 here would confirm the camera
        exists, which is itself information about another owner's system.
        """
        self.camera_repository.create(
            {
                "hub_id": "HUB_999",
                "camera_id": "cam_foreign",
                "name": "Someone Else's Camera",
                "kind": "USB",
                "source": None,
                "enabled": True,
            }
        )
        response = await self.client.get("/api/cameras/cam_foreign", headers=self.admin_auth)
        self.assertEqual(response.status_code, 404, response.text)

    async def test_an_app_user_can_read_one_camera(self):
        """Reading is deliberately not ADMIN-only: the journal needs the name.

        An APP_USER sees their own events, and those events carry a
        `camera_id`. Without read access they would be shown `cam_entrance`
        instead of "Front Entrance".
        """
        await self.create_user(
            name="Reader",
            role="APP_USER",
            email="reader@example.com",
            password="reader-pass-1234",
        )
        token = await self.login("reader@example.com", "reader-pass-1234")
        response = await self.client.get(
            f"/api/cameras/{DEFAULT_CAMERA_ID}",
            headers=self.auth(token),
        )
        self.assertEqual(response.status_code, 200, response.text)


class CameraUpdateRuleTests(AuthenticatedApiTestCase):
    """The rules the camera form mirrors, pinned so the mirror stays honest.

    The form presents the identifier as immutable, warns that disabling a
    camera stops surveillance in that zone, and keeps "Save" disabled while
    nothing has changed. Each of those is a statement about backend behaviour,
    and a mirror is only safe while the thing it reflects is fixed by a test.
    """

    async def test_the_identifier_cannot_be_renamed(self):
        """`CameraUpdate` has no `camera_id`, and that is a data-integrity rule.

        The identifier is written into every person's `allowed_cameras` and
        into every journal row already recorded. Renaming it would invalidate
        those permissions and orphan the recorded history, so the field is
        absent from the update schema and an attempt to send it is ignored
        rather than honoured.
        """
        await self.create_camera("cam_side", name="Side")
        response = await self.client.put(
            "/api/cameras/cam_side",
            json={"camera_id": "cam_renamed", "name": "Side Renamed"},
            headers=self.admin_auth,
        )
        self.assertEqual(response.status_code, 200, response.text)
        # The display name changed; the identifier did not.
        self.assertEqual(response.json()["camera_id"], "cam_side")
        self.assertEqual(response.json()["name"], "Side Renamed")

        # And no second camera was conjured under the new id.
        missing = await self.client.get("/api/cameras/cam_renamed", headers=self.admin_auth)
        self.assertEqual(missing.status_code, 404, missing.text)

    async def test_an_update_with_no_fields_is_refused(self):
        """An empty update is a mistake, not a no-op.

        Reported as 400 rather than silently answering 200, because a client
        that believed it had saved something would show a success message for
        a change that was never made.
        """
        await self.create_camera("cam_empty", name="Empty")
        response = await self.client.put(
            "/api/cameras/cam_empty",
            json={},
            headers=self.admin_auth,
        )
        self.assertEqual(response.status_code, 400, response.text)

    async def test_the_source_can_be_cleared(self):
        """Clearing the stream address must be possible, and must mean null.

        The form sends `null` for an emptied field rather than "": an empty
        string is a source the hub would try to open on the Raspberry Pi,
        which fails in a way that looks like a broken camera rather than an
        unconfigured one.
        """
        await self.create_camera("cam_ip", name="IP", kind="RTSP", source="rtsp://x/stream")
        cleared = await self.client.put(
            "/api/cameras/cam_ip",
            json={"source": None},
            headers=self.admin_auth,
        )
        self.assertEqual(cleared.status_code, 200, cleared.text)
        self.assertIsNone(cleared.json()["source"])

    async def test_a_disabled_camera_stays_in_the_registry(self):
        """Disabling is not a soft delete, and the difference matters.

        A disabled camera must remain listed and remain a valid zone: the
        administrator has to be able to see that the zone exists and is not
        being watched. If disabling removed it from the registry, a detection
        reporting it would become `CAMERA_UNKNOWN` -- an unregistered camera
        -- instead of `CAMERA_DISABLED`, and the journal would misattribute
        the cause.
        """
        await self.create_camera("cam_off", name="Off")
        disabled = await self.client.put(
            "/api/cameras/cam_off",
            json={"enabled": False},
            headers=self.admin_auth,
        )
        self.assertEqual(disabled.status_code, 200, disabled.text)
        self.assertFalse(disabled.json()["enabled"])

        listed = (await self.client.get("/api/cameras/", headers=self.admin_auth)).json()
        self.assertIn("cam_off", [camera["camera_id"] for camera in listed])

        # And it is still grantable, which is why the person form offers every
        # registered camera rather than only the enabled ones: a zone switched
        # off for maintenance must not quietly drop its permissions.
        person = await self.create_user(
            name="Expected In A Disabled Zone",
            role="MONITORED",
            allowed_cameras=["cam_off"],
        )
        self.assertEqual(person["allowed_cameras"], ["cam_off"])


if __name__ == "__main__":
    unittest.main()
