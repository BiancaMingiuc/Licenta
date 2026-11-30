"""Stage A, live: watch the pipeline read your face through the laptop camera.

What this shows, in one window:

    camera frame -> YuNet detection -> align to 112x112x3 -> SFace embedding
                 -> cosine similarity against a reference you capture

Press SPACE once to store a reference embedding of yourself. From then on the
window shows the live cosine similarity against it, which is exactly the
decision the hub makes 24/7 in phase 3. Ask someone else to sit in front of
the camera and watch the number collapse -- that contrast IS the premise the
whole thesis rests on.

Nothing is written to disk. No photo, no embedding, no log. The reference
lives in memory for the length of the run and goes when you quit.

Keys
----
SPACE  capture (or replace) the reference face
R      forget the reference
Q, ESC quit

Run
---
    python spike/face_live.py            # camera 0, the built-in webcam
    python spike/face_live.py --camera 1 # a second camera

IMPORTANT about the timings this prints
---------------------------------------
They are indicative only and must NOT be quoted as the thesis baseline. They
are measured on x86, with a preview window open, which is not the system
being evaluated. The baseline is measured ON THE RASPBERRY PI, with no
preview and no photo writing, against the optimised build on that same Pi --
anything else mixes architecture, compiler and BLAS differences into a number
presented as the effect of the optimisation.
"""

from __future__ import annotations

import argparse
import sys
import time
from collections import deque
from pathlib import Path

import cv2
import numpy as np

MODELS_DIR = Path(__file__).resolve().parent / "models"
DETECTOR_PATH = MODELS_DIR / "face_detection_yunet_2023mar.onnx"
RECOGNIZER_PATH = MODELS_DIR / "face_recognition_sface_2021dec.onnx"

# SFace's own published cosine threshold. It is a starting point, NOT the
# number the thesis reports: phase 3 has to calibrate a threshold on the real
# enrolled people and report the false-accept and false-reject rates it gives.
# Quoting a model author's threshold as if it were measured would be the kind
# of claim a reviewer asks about first.
SFACE_COSINE_THRESHOLD = 0.363

# Below this the face is smaller than the 112-pixel input the recogniser
# expects, so the crop is upscaled from too little information. The embedding
# is still produced -- it is simply less trustworthy, and nothing in the code
# can tell. Hence the warning on screen.
MIN_USEFUL_FACE_WIDTH = 112

# Variance of the Laplacian, the standard cheap sharpness measure. A moving
# face at a long exposure -- which is what dim light forces -- blurs into a
# smear that still yields a vector, just a meaningless one.
BLUR_WARNING_THRESHOLD = 80.0

# How far the nose may sit off the midpoint between the eyes, as a fraction of
# the inter-ocular distance, before the face counts as turned away.
#
# Why this matters more than it looks: `alignCrop` warps the face into a
# canonical FRONTAL layout using the five landmarks. Past a certain rotation
# one eye is occluded or badly placed, so the warp is wrong and the embedding
# describes a distorted face rather than the person. The recogniser is also
# trained predominantly on near-frontal faces, so the vector drifts far from a
# frontal reference and the cosine collapses.
#
# That collapse is CORRECT behaviour -- a system that guessed at a profile
# would also accept strangers -- which is exactly why the hub must choose the
# best frame of a passage instead of trusting every frame.
#
# 0.18 is a practical cut-off, not a measured one: it is the point at which
# the scores in hand-testing start to fall apart. Phase 3 should calibrate it
# alongside the similarity threshold.
FRONTALITY_WARNING_THRESHOLD = 0.18


def open_camera(index: int) -> cv2.VideoCapture:
    """Open a camera, preferring DirectShow on Windows.

    The default Windows backend (MSMF) regularly takes several seconds to
    open a webcam and sometimes fails outright on built-in cameras, which
    looks exactly like "no camera attached". DirectShow opens immediately.
    """
    attempts = []
    if sys.platform == "win32":
        attempts.append(("DirectShow", cv2.CAP_DSHOW))
    attempts.append(("default", 0))

    for label, api in attempts:
        capture = cv2.VideoCapture(index, api) if api else cv2.VideoCapture(index)
        if capture.isOpened():
            print(f"Camera {index} opened via {label}.")
            return capture
        capture.release()

    raise SystemExit(
        f"Camera {index} could not be opened.\n"
        "Check that no other application is holding it (Teams, Zoom, the browser), "
        "that Windows camera access is allowed under Settings > Privacy > Camera, "
        "and try --camera 1 if the machine has more than one."
    )


def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    """Cosine similarity between two embeddings.

    Computed here rather than through `recognizer.match` on purpose: this is
    the same arithmetic the backend's `matching.py` performs, and in phase 4
    it is the operation whose C/C++ replacement must be proven numerically
    equivalent. Using OpenCV's own matcher would compare against something
    the hub never runs.
    """
    a = a.flatten().astype(np.float64)
    b = b.flatten().astype(np.float64)
    norm = np.linalg.norm(a) * np.linalg.norm(b)
    if norm == 0.0:
        return 0.0
    return float(np.dot(a, b) / norm)


def sharpness(image: np.ndarray) -> float:
    grey = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(grey, cv2.CV_64F).var())


def pose_from_landmarks(face: np.ndarray) -> tuple[float, float]:
    """Estimate how far the face is turned and tilted, from the five landmarks.

    Returns ``(yaw_offset, roll_degrees)``.

    ``yaw_offset`` is how far the nose tip sits from the midpoint between the
    eyes, divided by the distance between the eyes. Near 0 the face looks at
    the camera; as the head turns, the nose shifts towards the nearer eye. The
    normalisation by inter-ocular distance is what makes the number comparable
    between someone standing close and someone further away -- an unnormalised
    pixel offset would call every distant face frontal.

    ``roll_degrees`` is the tilt of the line between the eyes. It is reported
    rather than penalised: `alignCrop` rotates roll out of the picture, so a
    tilted head is handled, while a turned head is not. Showing both is what
    makes that difference visible instead of surprising.

    This is a cheap geometric proxy, not head-pose estimation. It needs no
    extra model and no extra inference, which is the point: in phase 3 it runs
    on every detected face, on the Raspberry Pi, to decide which single frame
    deserves the expensive embedding.
    """
    right_eye = np.array([face[4], face[5]], dtype=np.float64)
    left_eye = np.array([face[6], face[7]], dtype=np.float64)
    nose = np.array([face[8], face[9]], dtype=np.float64)

    interocular = float(np.linalg.norm(left_eye - right_eye))
    if interocular < 1.0:
        # Degenerate landmarks: the eyes cannot be one pixel apart on a face
        # large enough to matter, so treat it as unusable rather than frontal.
        return 1.0, 0.0

    eye_midpoint = (right_eye + left_eye) / 2.0
    yaw_offset = float(abs(nose[0] - eye_midpoint[0]) / interocular)

    delta = left_eye - right_eye
    roll_degrees = float(np.degrees(np.arctan2(delta[1], delta[0])))
    return yaw_offset, roll_degrees


def frame_quality(face_width: int, focus: float, yaw_offset: float) -> float:
    """One score in [0, 1] for how worth embedding this frame is.

    MULTIPLICATIVE, not an average, and that is the whole design: a frame
    that fails any single criterion is unusable, so one near-zero term has to
    sink the result. Averaged instead, a large sharp face in profile would
    score respectably and would be chosen as the best frame of a passage --
    the embedding would then be computed on precisely the frame that cannot
    be recognised.

    This is the function phase 3's tracker calls on every detected face, to
    pick the one frame per person that gets the expensive embedding.
    """
    size_term = min(1.0, face_width / MIN_USEFUL_FACE_WIDTH)
    focus_term = min(1.0, focus / BLUR_WARNING_THRESHOLD)
    # Degrades linearly and reaches zero at roughly three times the warning
    # threshold, which is well past the angle where recognition stops working.
    frontality_term = max(0.0, 1.0 - yaw_offset / (FRONTALITY_WARNING_THRESHOLD * 3.0))
    return size_term * focus_term * frontality_term


def largest_face(faces: np.ndarray | None) -> np.ndarray | None:
    """The biggest detected face, which is the person closest to the camera.

    Choosing by area rather than by detection score: the nearest face is the
    subject at a doorway, while the highest-scoring one could be a clearer
    face further back.
    """
    if faces is None or len(faces) == 0:
        return None
    areas = faces[:, 2] * faces[:, 3]
    return faces[int(np.argmax(areas))]


def draw_face(frame: np.ndarray, face: np.ndarray, colour: tuple[int, int, int]) -> None:
    x, y, w, h = (int(v) for v in face[:4])
    cv2.rectangle(frame, (x, y), (x + w, y + h), colour, 2)
    # The five landmarks YuNet returns, in order: right eye, left eye, nose
    # tip, right mouth corner, left mouth corner. They are what alignCrop
    # uses to rotate the face upright before cropping to 112x112.
    for i in range(5):
        px, py = int(face[4 + i * 2]), int(face[5 + i * 2])
        cv2.circle(frame, (px, py), 2, colour, -1)


def put_lines(
    frame: np.ndarray,
    lines: list[tuple[str, tuple[int, int, int]]],
    origin: tuple[int, int] = (10, 24),
) -> None:
    x, y = origin
    for text, colour in lines:
        # Drawn twice: a dark thick pass under a thin coloured one, so the
        # text stays readable over a bright or busy background.
        cv2.putText(frame, text, (x, y), cv2.FONT_HERSHEY_SIMPLEX, 0.56, (0, 0, 0), 3)
        cv2.putText(frame, text, (x, y), cv2.FONT_HERSHEY_SIMPLEX, 0.56, colour, 1)
        y += 26


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--camera", type=int, default=0, help="Camera index (default 0)")
    parser.add_argument(
        "--score",
        type=float,
        default=0.8,
        help="YuNet detection confidence threshold (default 0.8)",
    )
    args = parser.parse_args()

    for path in (DETECTOR_PATH, RECOGNIZER_PATH):
        if not path.exists():
            raise SystemExit(
                f"Missing model: {path}\nRun first:  python spike/download_models.py"
            )

    print(f"OpenCV {cv2.__version__}")
    detector = cv2.FaceDetectorYN.create(
        str(DETECTOR_PATH), "", (320, 320), args.score, 0.3, 5000
    )
    recognizer = cv2.FaceRecognizerSF.create(str(RECOGNIZER_PATH), "")

    capture = open_camera(args.camera)
    frame_width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    frame_height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    declared_fps = capture.get(cv2.CAP_PROP_FPS)
    print(f"Frame size: {frame_width}x{frame_height}, camera reports {declared_fps:.0f} FPS")
    print("SPACE = capture reference, R = forget it, Q/ESC = quit")

    detector.setInputSize((frame_width, frame_height))

    reference: np.ndarray | None = None
    detect_times: deque[float] = deque(maxlen=60)
    embed_times: deque[float] = deque(maxlen=60)
    loop_times: deque[float] = deque(maxlen=60)
    scores_seen: list[float] = []
    scores_usable: list[float] = []
    scores_unusable: list[float] = []
    frames_total = 0
    frames_with_face = 0

    window = "Stage A - face pipeline (SPACE capture, R reset, Q quit)"

    try:
        while True:
            loop_start = time.perf_counter()
            ok, frame = capture.read()
            if not ok:
                print("The camera stopped returning frames.")
                break
            frames_total += 1

            started = time.perf_counter()
            _, faces = detector.detect(frame)
            detect_ms = (time.perf_counter() - started) * 1000.0
            detect_times.append(detect_ms)

            face = largest_face(faces)
            lines: list[tuple[str, tuple[int, int, int]]] = []
            similarity: float | None = None
            embed_ms = float("nan")
            # Initialised before the branch rather than inside it: the key
            # handler below reads it, and a name defined only on the
            # face-detected path would be a latent NameError on the very
            # first frame that has no face in it.
            current_embedding: np.ndarray | None = None

            if face is None:
                lines.append(("No face detected", (120, 180, 255)))
            else:
                frames_with_face += 1
                face_width = int(face[2])
                detection_score = float(face[14])

                started = time.perf_counter()
                aligned = recognizer.alignCrop(frame, face)
                embedding = recognizer.feature(aligned)
                embed_ms = (time.perf_counter() - started) * 1000.0
                embed_times.append(embed_ms)
                # Held only until the next frame overwrites it, so SPACE
                # captures what is on screen now.
                current_embedding = embedding

                focus = sharpness(aligned)
                yaw_offset, roll_degrees = pose_from_landmarks(face)
                quality = frame_quality(face_width, focus, yaw_offset)

                too_small = face_width < MIN_USEFUL_FACE_WIDTH
                too_blurry = focus < BLUR_WARNING_THRESHOLD
                turned_away = yaw_offset > FRONTALITY_WARNING_THRESHOLD

                # Green while the crop is usable, amber as soon as it is not.
                # The distinction matters because a bad crop does not fail --
                # it produces a confident-looking vector that means nothing,
                # and that failure is invisible from inside the code.
                usable = not (too_small or too_blurry or turned_away)
                quality_colour = (80, 200, 120) if usable else (0, 190, 255)
                draw_face(frame, face, quality_colour)

                lines.append((f"Face {face_width}px  conf {detection_score:.2f}", quality_colour))
                lines.append((f"Sharpness {focus:.0f}", quality_colour))
                lines.append(
                    (
                        f"Turned {yaw_offset:.2f} (frontal < {FRONTALITY_WARNING_THRESHOLD:.2f})"
                        f"  tilt {roll_degrees:+.0f} deg",
                        quality_colour,
                    )
                )
                lines.append(
                    (
                        f"Frame quality {quality:.2f}"
                        f"{'' if usable else '  - phase 3 would skip this frame'}",
                        quality_colour,
                    )
                )
                if too_small:
                    lines.append(
                        (f"Face under {MIN_USEFUL_FACE_WIDTH}px - move closer", (0, 190, 255))
                    )
                if too_blurry:
                    lines.append(("Blurred - more light or hold still", (0, 190, 255)))
                if turned_away:
                    lines.append(
                        (
                            "Turned away - alignment assumes both eyes are visible",
                            (0, 190, 255),
                        )
                    )

                if reference is not None:
                    similarity = cosine_similarity(reference, embedding)
                    scores_seen.append(similarity)
                    # Split by frame quality, because the summary of this run
                    # is meant to answer the question phase 3 rests on: do
                    # good frames really score higher? If the two groups came
                    # out the same, selecting the best frame of a passage
                    # would buy nothing and the tracker would be wasted work.
                    (scores_usable if usable else scores_unusable).append(similarity)
                    match = similarity >= SFACE_COSINE_THRESHOLD
                    verdict_colour = (80, 200, 120) if match else (60, 60, 240)
                    lines.append(
                        (
                            f"Cosine {similarity:+.3f} vs {SFACE_COSINE_THRESHOLD:.3f} -> "
                            f"{'SAME PERSON' if match else 'DIFFERENT PERSON'}",
                            verdict_colour,
                        )
                    )
                else:
                    lines.append(
                        ("Press SPACE to capture this face as reference", (255, 255, 255))
                    )

            loop_times.append((time.perf_counter() - loop_start) * 1000.0)

            if detect_times and loop_times:
                mean_loop = sum(loop_times) / len(loop_times)
                mean_embed = (sum(embed_times) / len(embed_times)) if embed_times else 0.0
                lines.append(
                    (
                        f"detect {sum(detect_times) / len(detect_times):5.1f} ms | "
                        f"embed {mean_embed:5.1f} ms | "
                        f"loop {mean_loop:5.1f} ms ({1000.0 / mean_loop:4.1f} FPS)",
                        (210, 210, 210),
                    )
                )

            put_lines(frame, lines)
            cv2.imshow(window, frame)

            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            if key == ord(" ") and current_embedding is not None:
                reference = current_embedding.copy()
                for bucket in (scores_seen, scores_usable, scores_unusable):
                    bucket.clear()
                print("Reference captured.")
            if key == ord("r"):
                reference = None
                for bucket in (scores_seen, scores_usable, scores_unusable):
                    bucket.clear()
                print("Reference forgotten.")
    finally:
        capture.release()
        cv2.destroyAllWindows()

    print("\n-- run summary (indicative, x86 with preview; NOT the thesis baseline) --")
    print(f"Frames read:            {frames_total}")
    if frames_total:
        print(
            f"Frames with a face:     {frames_with_face} "
            f"({100.0 * frames_with_face / frames_total:.0f}%)"
        )
    if detect_times:
        print(f"Detection, mean:        {sum(detect_times) / len(detect_times):.1f} ms")
    if embed_times:
        print(f"Align + embedding:      {sum(embed_times) / len(embed_times):.1f} ms")
    if loop_times:
        mean_loop = sum(loop_times) / len(loop_times)
        print(f"Whole loop:             {mean_loop:.1f} ms ({1000.0 / mean_loop:.1f} FPS)")
    if scores_seen:
        print(
            f"Cosine vs reference:    min {min(scores_seen):+.3f}  "
            f"mean {sum(scores_seen) / len(scores_seen):+.3f}  max {max(scores_seen):+.3f}"
        )
        # The comparison that justifies best-frame selection. A clear gap here
        # is what says the tracker in phase 3 earns its keep; no gap would say
        # frame quality does not predict recognition, and the cheap geometric
        # proxy would have to be replaced by something better.
        if scores_usable:
            print(
                f"  usable frames:        n={len(scores_usable):4d}  "
                f"mean {sum(scores_usable) / len(scores_usable):+.3f}  "
                f"min {min(scores_usable):+.3f}"
            )
        if scores_unusable:
            print(
                f"  rejected frames:      n={len(scores_unusable):4d}  "
                f"mean {sum(scores_unusable) / len(scores_unusable):+.3f}  "
                f"max {max(scores_unusable):+.3f}"
            )
        if scores_usable and scores_unusable:
            gap = (sum(scores_usable) / len(scores_usable)) - (
                sum(scores_unusable) / len(scores_unusable)
            )
            print(f"  quality gap:          {gap:+.3f}")
    print("Nothing was written to disk.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
