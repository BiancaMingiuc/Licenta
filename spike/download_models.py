"""Download the two ONNX models the stage-A spike needs.

Why these models and not Tiny-ResNet: stage A answers a CORRECTNESS question
-- does the chain detect -> align 112x112 -> embed -> cosine separate one
person from another at all? Using a model that is known to work removes three
of the four possible causes of a bad result, so a bad result points at the
remaining one. Tiny-ResNet, the model actually optimised in phase 4, comes in
stage B; starting with it would leave no way to tell a broken model from a
broken pipeline.

The files are NOT committed. They are ~37 MB of binary weights that can be
re-downloaded at any time, and a thesis repository is not a model registry.

Run:
    python spike/download_models.py
"""

from __future__ import annotations

import sys
import urllib.error
import urllib.request
from pathlib import Path

import cv2

MODELS_DIR = Path(__file__).resolve().parent / "models"

ZOO = "https://github.com/opencv/opencv_zoo/raw/main/models"

# `kind` says how to validate the file: a model that downloaded as HTML, or as
# a Git LFS pointer, is a plausible-looking file that fails only at inference
# time. Constructing the real OpenCV object is the one check that cannot be
# fooled by a file of the right size.
DOWNLOADS = [
    {
        "name": "YuNet face detector",
        "filename": "face_detection_yunet_2023mar.onnx",
        "url": f"{ZOO}/face_detection_yunet/face_detection_yunet_2023mar.onnx",
        "min_bytes": 100_000,
        "kind": "detector",
    },
    {
        "name": "SFace face recogniser",
        "filename": "face_recognition_sface_2021dec.onnx",
        "url": f"{ZOO}/face_recognition_sface/face_recognition_sface_2021dec.onnx",
        "min_bytes": 30_000_000,
        "kind": "recognizer",
    },
]


def validate(path: Path, kind: str) -> None:
    """Load the file the way the spike will, and raise if it is not a model."""
    if kind == "detector":
        detector = cv2.FaceDetectorYN.create(str(path), "", (320, 320))
        if detector is None:
            raise RuntimeError("the detector could not be constructed")
    else:
        recognizer = cv2.FaceRecognizerSF.create(str(path), "")
        if recognizer is None:
            raise RuntimeError("the recogniser could not be constructed")


def fetch(entry: dict) -> Path:
    destination = MODELS_DIR / entry["filename"]

    if destination.exists() and destination.stat().st_size >= entry["min_bytes"]:
        try:
            validate(destination, entry["kind"])
            print(f"  already present and loadable ({destination.stat().st_size:,} bytes)")
            return destination
        except Exception as problem:  # noqa: BLE001 - reported, then re-downloaded
            print(f"  present but unusable ({problem}); downloading again")
            destination.unlink()

    # A plain urlopen gets a 403 from GitHub without a browser-like agent.
    request = urllib.request.Request(entry["url"], headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            payload = response.read()
    except urllib.error.URLError as problem:
        raise SystemExit(f"Download failed for {entry['name']}: {problem}") from problem

    if len(payload) < entry["min_bytes"]:
        # Exactly what a Git LFS pointer or an error page looks like: a small
        # file served with status 200.
        raise SystemExit(
            f"{entry['name']} downloaded as only {len(payload):,} bytes, which is too "
            f"small to be the model. The URL probably served an error page or a Git LFS "
            f"pointer rather than the weights."
        )

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(payload)
    print(f"  downloaded {len(payload):,} bytes")

    try:
        validate(destination, entry["kind"])
    except Exception as problem:  # noqa: BLE001
        destination.unlink(missing_ok=True)
        raise SystemExit(
            f"{entry['name']} downloaded but OpenCV cannot load it: {problem}"
        ) from problem

    print("  verified: OpenCV loads it")
    return destination


def main() -> int:
    print(f"OpenCV {cv2.__version__}")
    print(f"Target directory: {MODELS_DIR}")
    for entry in DOWNLOADS:
        print(f"\n{entry['name']} -> {entry['filename']}")
        fetch(entry)
    print("\nBoth models are present and loadable.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
