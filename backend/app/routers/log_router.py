"""Routes for the surveillance journal.

The RBAC rule enforced here (decision D6, 30 November 2026):

- **ADMIN** sees every event of their own hub.
- **APP_USER** sees every event of their own hub too. The difference between
  the two roles is what they can CHANGE, not what they can read: an APP_USER
  cannot enrol people, manage cameras, or delete anything.
- **MONITORED** never reaches this point, because they cannot authenticate.

This replaces an earlier rule under which an APP_USER saw only events naming
themselves. That rule made the application unable to answer the question it
exists for -- "was anyone here?" -- because an unidentified person's event
names nobody, so it was invisible to every non-admin account. See
``journal_scope``.

Route order note: ``/filter-options`` is declared BEFORE ``/{doc_id}``. FastAPI
matches in declaration order, so the reverse order would make the literal path
be read as an entry id.
"""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse

from app.dependencies.auth import require_admin, require_app_access
from app.schemas.auth_schema import CurrentUser
from app.schemas.detection_schema import DetectionReason
from app.schemas.log_schema import (
    JournalFilterOptions,
    LogCreate,
    LogEntity,
    LogPage,
    PurgeResult,
)
from app.services.log_service import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, LogService
from app.services.snapshot_service import (
    SnapshotUnavailable,
    resolve_readable_snapshot,
)

router = APIRouter(prefix="/api/logs", tags=["Surveillance Journal"])
service = LogService()


def journal_scope(_current_user: CurrentUser) -> Optional[str]:
    """Which person's events this caller may read; ``None`` means the hub's.

    One function for all three reading routes rather than the same ternary
    written three times. The rule is a product decision that has already
    changed once (D6), and three copies are how a listing and a detail route
    end up disagreeing about who may read what -- a disagreement that is
    invisible until someone tries the URL directly.

    It currently returns ``None`` for every role that can authenticate, which
    makes it look redundant. It is not: the restriction MECHANISM stays in
    ``LogService``, unused by HTTP but intact, so narrowing the rule again
    (for instance to "alerts plus your own events") is an edit here instead of
    a change spread across three routes and a service signature.

    Tenant isolation is NOT this function's job and never was: ``hub_id``
    comes from the token on every call, so widening the per-person scope
    cannot widen it across hubs.
    """
    return None


@router.get(
    "/",
    response_model=LogPage,
    summary="List surveillance events (paginated, filterable)",
    responses={
        422: {"description": "Unknown status, unparseable date, or an inverted range"},
    },
    description=(
        "Returns one page of this hub's journal, newest first. All filters are "
        "applied in the database, so `total` counts the FILTERED set and the "
        "client can page through exactly what it is showing. `since` is "
        "inclusive, `before` is exclusive, so two adjacent ranges neither "
        "overlap nor leave a gap."
    ),
)
def get_logs(
    camera_id: Optional[str] = Query(default=None, description="Filter by a single camera"),
    status_filter: Optional[DetectionReason] = Query(
        default=None,
        alias="status",
        description="Filter by one detection reason, e.g. INTRUDER",
    ),
    since: Optional[str] = Query(
        default=None,
        description="Only entries at or after this date / ISO-8601 timestamp (inclusive)",
    ),
    before: Optional[str] = Query(
        default=None,
        description="Only entries strictly before this date / ISO-8601 timestamp",
    ),
    limit: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    offset: int = Query(default=0, ge=0),
    current_user: CurrentUser = Depends(require_app_access),
) -> LogPage:
    page = service.get_logs(
        hub_id=current_user.hub_id,
        camera_id=camera_id,
        restrict_to_user_id=journal_scope(current_user),
        status=status_filter,
        since=since,
        before=before,
        limit=limit,
        offset=offset,
    )
    # The explicit conversion through `from_row` is required: `has_snapshot` is
    # derived from `snapshot_path`, which is NOT exposed to the client.
    return LogPage(
        items=[LogEntity.from_row(row) for row in page["items"]],
        total=page["total"],
        limit=page["limit"],
        offset=page["offset"],
    )


@router.get(
    "/filter-options",
    response_model=JournalFilterOptions,
    summary="Values worth offering in the journal filter",
    description=(
        "The camera ids that actually occur in this hub's journal. Taken from "
        "the journal rather than the camera registry, because a camera that "
        "was deleted keeps its recorded events: offering only registered "
        "cameras would leave those events unreachable by filter."
    ),
)
def get_filter_options(
    current_user: CurrentUser = Depends(require_app_access),
) -> JournalFilterOptions:
    return JournalFilterOptions(
        cameras=service.get_journal_cameras(current_user.hub_id),
        statuses=list(DetectionReason.__args__),
    )


@router.post(
    "/",
    response_model=LogEntity,
    status_code=status.HTTP_201_CREATED,
    summary="Create an event manually (administration/development)",
    responses={
        422: {
            "description": (
                "The status and the identity contradict each other: KNOWN and "
                "UNEXPECTED_ZONE require a user_id, every other status "
                "requires none."
            )
        },
    },
)
def add_log(log: LogCreate, current_user: CurrentUser = Depends(require_admin)) -> LogEntity:
    """Writing to the journal by hand is reserved for ADMIN.

    In phase 3 the recognition loop on the Raspberry Pi will write events by
    calling ``LogService`` directly, in-process, not through this HTTP route.

    ``user_name`` sent by the client is ignored: it is derived from the
    referenced person, so the journal cannot name someone other than the
    person it points at.

    The response goes through ``from_row`` for the same reason the listing
    does: it drops ``snapshot_path``. Returning the raw row here would have
    disclosed a path on the hub's disk from phase 3 onwards, while the listing
    route deliberately does not.
    """
    created = service.create_log(log, hub_id=current_user.hub_id)
    return LogEntity.from_row(created)


@router.delete(
    "/",
    response_model=PurgeResult,
    summary="Delete many events at once (ADMIN, irreversible)",
    responses={
        400: {"description": "Missing explicit confirmation"},
        422: {"description": "Invalid status or 'before' filter"},
    },
    description=(
        "Deletes journal entries belonging to the caller's hub. With no "
        "filter it deletes the hub's entire journal, so `confirm=true` is "
        "mandatory. Use `before` to apply a retention policy, `camera_id` to "
        "clear one camera, and `status` to drop a single category (for "
        "example DEGRADED entries produced while debugging). The response "
        "reports how many deleted entries referenced a snapshot file, because "
        "the file itself is not removed.\n\n"
        "The filters are interpreted by the same code the listing uses, so "
        "listing with these filters previews exactly what will be deleted."
    ),
)
def purge_logs(
    confirm: bool = Query(
        description="Must be true. Without it the request is refused.",
    ),
    camera_id: Optional[str] = Query(default=None, description="Only this camera"),
    status_filter: Optional[str] = Query(
        default=None,
        alias="status",
        description="Only this detection reason, e.g. DEGRADED",
    ),
    before: Optional[str] = Query(
        default=None,
        description="Only entries older than this date or ISO-8601 timestamp",
    ),
    current_user: CurrentUser = Depends(require_admin),
) -> PurgeResult:
    return PurgeResult(
        **service.purge_logs(
            hub_id=current_user.hub_id,
            confirm=confirm,
            camera_id=camera_id,
            status=status_filter,
            before=before,
        )
    )


@router.get(
    "/{doc_id}",
    response_model=LogEntity,
    summary="One surveillance event",
    responses={404: {"description": "Not found, another hub's, or another person's"}},
    description=(
        "Lets an event detail view load from its own address, so reloading "
        "the page or opening a shared link still works. An event belonging to "
        "another hub answers 404 rather than 403: a 403 would confirm that the "
        "id exists, which is itself information about someone else's system."
    ),
)
def get_log(doc_id: str, current_user: CurrentUser = Depends(require_app_access)) -> LogEntity:
    entry = service.get_log(
        doc_id,
        hub_id=current_user.hub_id,
        restrict_to_user_id=journal_scope(current_user),
    )
    return LogEntity.from_row(entry)


@router.get(
    "/{doc_id}/snapshot",
    summary="The photo attached to one event",
    response_class=FileResponse,
    responses={
        200: {"content": {"image/jpeg": {}}, "description": "The image itself"},
        404: {"description": "No such event, no photo, or the file is gone"},
        500: {"description": "The stored path is not one this route will serve"},
    },
    description=(
        "Serves the image bytes. The access check is the SAME one the event "
        "itself uses, not a second rule: any signed-in account reads any "
        "photo of its own hub, which under decision D6 includes the faces of "
        "enrolled people, not only of strangers.\n\n"
        "The response is marked no-store. A face is biometric data and must "
        "not be left in a browser's disk cache, where it would outlive the "
        "retention deadline the hub promised."
    ),
)
def get_log_snapshot(
    doc_id: str, current_user: CurrentUser = Depends(require_app_access)
) -> FileResponse:
    """The event's image, resolved through the same guard the sweeper uses.

    Order matters here: the access check runs FIRST, on the event, and only an
    event this caller may read gets as far as touching the filesystem. Written
    the other way round, the response time would differ between "no such
    event" and "an event of another hub", which is an existence oracle for
    another tenant's ids.
    """
    entry = service.get_log(
        doc_id,
        hub_id=current_user.hub_id,
        restrict_to_user_id=journal_scope(current_user),
    )

    try:
        path, media_type = resolve_readable_snapshot(entry)
    except SnapshotUnavailable as unavailable:
        # `outside_root` is a bug in stored data, not a missing resource, and
        # is reported as such. Flattening it to 404 would hide exactly the
        # condition the path guard exists to detect.
        raise HTTPException(
            status_code=500 if unavailable.code == "outside_root" else 404,
            detail=unavailable.message,
        ) from None

    return FileResponse(
        path,
        media_type=media_type,
        # Inline, because the client renders it rather than downloading it.
        content_disposition_type="inline",
        # The event id, NOT the stored file name. Starlette would otherwise
        # put the real name in the Content-Disposition header, which would
        # re-disclose part of the path this API deliberately withholds.
        filename=f"{doc_id}{path.suffix.lower()}",
        headers={
            # A face must not survive in a disk cache past its retention
            # deadline, and a shared browser must not reveal it to the next
            # account signed in.
            "Cache-Control": "no-store, must-revalidate",
            "Pragma": "no-cache",
        },
    )


@router.delete("/{doc_id}", summary="Delete an event")
def delete_log(doc_id: str, current_user: CurrentUser = Depends(require_admin)) -> dict[str, str]:
    return service.delete_log(doc_id, hub_id=current_user.hub_id)
