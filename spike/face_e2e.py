"""Exercise webcam enrolment and detection through the local backend API.

Run from the repository root with the AI virtual environment:
    python spike/face_e2e.py --camera-id cam_laptop --name "Test Person"

The camera zone must already exist in the backend. The script stores the
enrolment embedding in the backend database and saves an aligned face crop for
each evaluated frame. The crop must be inside the backend's snapshot directory.
"""

from __future__ import annotations

import argparse
import getpass
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from face_live import (
    BLUR_WARNING_THRESHOLD,
    DETECTOR_PATH,
    FRONTALITY_WARNING_THRESHOLD,
    MIN_USEFUL_FACE_WIDTH,
    RECOGNIZER_PATH,
    draw_face,
    largest_face,
    open_camera,
    pose_from_landmarks,
    put_lines,
    sharpness,
)

SNAPSHOT_REASONS = {"KNOWN", "UNEXPECTED_ZONE", "INTRUDER", "EMPTY_WHITELIST"}


def api_request(
    base_url: str,
    path: str,
    *,
    token: str | None = None,
    body: dict[str, Any] | None = None,
) -> Any:
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")

    request = urllib.request.Request(
        f"{base_url}{path}",
        data=data,
        headers=headers,
        method="POST" if body is not None else "GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        response_body = error.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(response_body)
            detail = parsed.get("detail", parsed) if isinstance(parsed, dict) else parsed
            message = json.dumps(detail, ensure_ascii=False)
        except json.JSONDecodeError:
            message = response_body or error.reason
        raise RuntimeError(f"Backend returned HTTP {error.code}: {message}") from None
    except urllib.error.URLError as error:
        raise RuntimeError(f"Could not reach backend at {base_url}: {error.reason}") from None


def normalized_base_url(value: str) -> str:
    parsed = urllib.parse.urlsplit(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("--api-url must be an absolute http:// or https:// URL.")
    if parsed.query or parsed.fragment:
        raise ValueError("--api-url must not include a query string or fragment.")
    return value.rstrip("/")


def save_snapshot(face_crop: np.ndarray, snapshot_dir: Path) -> Path:
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    path = (snapshot_dir / f"{uuid.uuid4().hex}.jpg").resolve()
    if not cv2.imwrite(str(path), face_crop, [cv2.IMWRITE_JPEG_QUALITY, 90]):
        raise RuntimeError(f"Could not save the face snapshot to {path}.")
    return path


def default_snapshot_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "backend" / "data" / "snapshots"


def run(args: argparse.Namespace) -> int:
    base_url = normalized_base_url(args.api_url)
    if not DETECTOR_PATH.is_file() or not RECOGNIZER_PATH.is_file():
        raise RuntimeError(
            "The YuNet/SFace model files are missing. Run "
            "`python spike/download_models.py` from the repository root first."
        )

    email = input("Admin email: ").strip()
    password = getpass.getpass("Admin password: ")
    login = api_request(
        base_url,
        "/api/auth/login",
        body={"email": email, "password": password},
    )
    token = login["access_token"]

    cameras = api_request(base_url, "/api/cameras/", token=token)
    camera = next(
        (item for item in cameras if item["camera_id"] == args.camera_id),
        None,
    )
    if camera is None:
        raise RuntimeError(
            f"Camera '{args.camera_id}' is not registered. Register it in the app first."
        )
    if not camera["enabled"]:
        raise RuntimeError(f"Camera '{args.camera_id}' is disabled in the app.")

    person_name = args.name or input("Name for the face enrolment: ").strip()
    if not person_name:
        raise ValueError("A non-empty person name is required.")

    print(
        "This test stores a facial embedding and face-crop snapshots. "
        "Unidentified-person photos are kept until an admin removes them; "
        "identified-person photos expire under the backend retention policy. "
        "Use your own face or get the person's consent."
    )
    if input("Continue? [y/N] ").strip().lower() not in {"y", "yes"}:
        print("Cancelled; no face was captured or enrolled.")
        return 0

    detector = cv2.FaceDetectorYN.create(
        str(DETECTOR_PATH), "", (320, 320), 0.8, 0.3, 5000
    )
    recognizer = cv2.FaceRecognizerSF.create(str(RECOGNIZER_PATH), "")
    capture = open_camera(args.camera_index)
    frame_width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    frame_height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    detector.setInputSize((frame_width, frame_height))

    person_id: str | None = None
    last_result: str | None = None
    window = "End-to-end face test (E enrol, D detect, Q quit)"

    try:
        print("Press E to enrol the face currently in view.")
        print("After enrolment, press D to classify one frame and write a journal event.")
        while True:
            ok, frame = capture.read()
            if not ok:
                raise RuntimeError("The camera stopped returning frames.")

            lines: list[tuple[str, tuple[int, int, int]]] = []
            current_embedding: np.ndarray | None = None
            current_face_crop: np.ndarray | None = None
            usable = False
            _, faces = detector.detect(frame)
            face = largest_face(faces)

            if face is None:
                lines.append(("No face detected", (120, 180, 255)))
            else:
                aligned = recognizer.alignCrop(frame, face)
                current_face_crop = aligned
                current_embedding = recognizer.feature(aligned).reshape(-1)
                focus = sharpness(aligned)
                yaw_offset, _ = pose_from_landmarks(face)
                face_width = int(face[2])
                usable = (
                    face_width >= MIN_USEFUL_FACE_WIDTH
                    and focus >= BLUR_WARNING_THRESHOLD
                    and yaw_offset <= FRONTALITY_WARNING_THRESHOLD
                )
                colour = (80, 200, 120) if usable else (0, 190, 255)
                draw_face(frame, face, colour)
                lines.append(
                    (
                        f"Face {face_width}px  sharpness {focus:.0f}  "
                        f"turn {yaw_offset:.2f}",
                        colour,
                    )
                )
                if not usable:
                    lines.append(
                        ("Move closer, face the camera, and use brighter light.", colour)
                    )

            if person_id is None:
                lines.append(("E = enrol this face", (255, 255, 255)))
            else:
                lines.append((f"Enrolled: {person_name} ({person_id[:8]})", (80, 200, 120)))
                lines.append(("D = classify this frame and write one journal event", (255, 255, 255)))
            if last_result:
                lines.append((last_result, (80, 200, 120)))
            lines.append(("Q or ESC = quit", (210, 210, 210)))
            put_lines(frame, lines)
            cv2.imshow(window, frame)

            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            if key == ord("e"):
                if current_embedding is None:
                    print("No face is visible; enrolment was not sent.")
                elif not usable:
                    print("The face is too small, blurred, or turned; enrolment was not sent.")
                elif person_id is not None:
                    print("This test person is already enrolled.")
                else:
                    created = api_request(
                        base_url,
                        "/api/whitelist/",
                        token=token,
                        body={
                            "name": person_name,
                            "role": "MONITORED",
                            "allowed_cameras": [args.camera_id],
                            "embedding": current_embedding.astype(float).tolist(),
                        },
                    )
                    person_id = created["id"]
                    print(
                        f"Enrolled {created['name']} (id {person_id}); "
                        "the embedding is stored in the backend."
                    )
            if key == ord("d"):
                if person_id is None:
                    print("Enrol a face first by pressing E.")
                elif current_embedding is None:
                    print("No face is visible; no detection was sent.")
                elif not usable:
                    print("The face frame is low quality; no detection was sent.")
                else:
                    if current_face_crop is None:
                        raise RuntimeError("The detected face crop is unavailable.")
                    snapshot_path = save_snapshot(current_face_crop, args.snapshot_dir)
                    attached = False
                    try:
                        result = api_request(
                            base_url,
                            "/api/detection/evaluate",
                            token=token,
                            body={
                                "camera_id": args.camera_id,
                                "embedding": current_embedding.astype(float).tolist(),
                                "snapshot_path": str(snapshot_path),
                            },
                        )
                        attached = (
                            result["log_id"] is not None
                            and result["reason"] in SNAPSHOT_REASONS
                        )
                    finally:
                        if not attached:
                            snapshot_path.unlink(missing_ok=True)

                    score = result["score"]
                    score_text = f"{score:.3f}" if score is not None else "n/a"
                    last_result = (
                        f"{result['reason']} / {result['outcome']}  "
                        f"score {score_text}  log {result['log_id'] or 'not written'}"
                    )
                    print(last_result)
    finally:
        capture.release()
        cv2.destroyAllWindows()

    print("Finished. Refresh People and Journal in the app to see the saved records.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-url", default="http://127.0.0.1:8000")
    parser.add_argument("--camera-id", required=True, help="Registered backend camera id")
    parser.add_argument("--camera-index", type=int, default=0, help="Webcam index (default 0)")
    parser.add_argument("--name", help="Name for the person to enrol")
    parser.add_argument(
        "--snapshot-dir",
        type=Path,
        default=default_snapshot_dir(),
        help="Must match the backend SNAPSHOT_DIR (default: backend/data/snapshots)",
    )
    args = parser.parse_args()

    try:
        return run(args)
    except (RuntimeError, ValueError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
