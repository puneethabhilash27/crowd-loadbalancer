"""YOLO person detection -> Core density update pipeline.

ByteTrack is intentionally not part of this demo path. A person count per
frame is sufficient for zone density and keeps the SIH demo dependable.
"""

import argparse
import json
import time
import urllib.error
import urllib.request
from pathlib import Path

import cv2
import numpy as np

try:
    from .detector import PersonDetector
except ImportError:  # Running this file directly from backend/cv.
    from detector import PersonDetector


WINDOW_NAME = "Crowd Intelligence - Density Pipeline"
PROJECT_ROOT = Path(__file__).resolve().parents[2]


def send_density_update(core_url: str, zone_id: str, density: int, timeout: float = 2.0):
    """POST one count to Core and return ``(success, detail)``."""
    url = f"{core_url.rstrip('/')}/zones/{zone_id}/density"
    payload = json.dumps({"density": int(density)}).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            response.read()
        return True, url
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        return False, f"{url}: {error}"


def draw_detections(frame, detections):
    frame_height, frame_width = frame.shape[:2]
    for x1, y1, x2, y2, conf in detections:
        left = max(0, min(int(x1), frame_width - 1))
        top = max(0, min(int(y1), frame_height - 1))
        right = max(0, min(int(x2), frame_width - 1))
        bottom = max(0, min(int(y2), frame_height - 1))
        cv2.rectangle(frame, (left, top), (right, bottom), (0, 255, 0), 2)
        cv2.putText(
            frame,
            f"person {conf:.2f}",
            (left, max(14, top - 4)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.45,
            (0, 255, 0),
            1,
        )
    return frame


def draw_count(frame, count, zone_id):
    cv2.rectangle(frame, (0, 0), (270, 42), (0, 0, 0), -1)
    cv2.putText(
        frame,
        f"{zone_id}  People: {count}",
        (8, 29),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.8,
        (0, 255, 0),
        2,
    )
    return frame


def run_pipeline(
    source,
    zone_id: str,
    core_url: str,
    detector,
    *,
    display: bool = False,
    send_interval: float = 1.0,
    inference_stride: int = 1,
    max_frames: int | None = None,
    loop_video: bool = False,
):
    """Process a video/camera source and publish changing counts to Core.

    The detector is injected so this function can be tested without loading a
    YOLO model. It returns basic counters useful for smoke tests and demos.
    """
    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        raise ValueError(f"Cannot open source: {source}")

    frame_count = 0
    update_count = 0
    failed_updates = 0
    last_sent_count = None
    last_attempt = 0.0
    last_detections = np.empty((0, 5), dtype=np.float32)
    stride = max(1, int(inference_stride))

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                if not loop_video:
                    break
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                continue

            frame_count += 1
            if frame_count == 1 or (frame_count - 1) % stride == 0:
                detections = detector.detect(frame)
                if detections is None:
                    detections = np.empty((0, 5), dtype=np.float32)
                last_detections = detections
            else:
                detections = last_detections
            count = len(detections)
            now = time.monotonic()
            if last_sent_count != count and now - last_attempt >= send_interval:
                last_attempt = now
                success, detail = send_density_update(core_url, zone_id, count)
                if success:
                    last_sent_count = count
                    update_count += 1
                    print(f"Core update successful: {zone_id} = {count}")
                else:
                    failed_updates += 1
                    print(f"Core update failed: {detail}")

            if display:
                draw_detections(frame, detections)
                draw_count(frame, count, zone_id)
                cv2.imshow(WINDOW_NAME, frame)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break

            if max_frames is not None and frame_count >= max_frames:
                break
    finally:
        cap.release()
        if display:
            cv2.destroyAllWindows()

    return {"frames": frame_count, "updates": update_count, "failed_updates": failed_updates}


def main():
    parser = argparse.ArgumentParser(description="YOLO person detection and Core density publisher")
    parser.add_argument("source", nargs="?", default=str(PROJECT_ROOT / "videos" / "crowd.mp4"), help="MP4 path or camera index")
    parser.add_argument("--zone", required=True, help="Core zone id, for example Z1")
    parser.add_argument("--core-url", default="http://127.0.0.1:8000")
    parser.add_argument("--model", default=str(Path(__file__).with_name("yolov8n.pt")))
    parser.add_argument("--conf", type=float, default=0.35)
    parser.add_argument("--send-interval", type=float, default=1.0)
    parser.add_argument("--inference-stride", type=int, default=1, help="Run YOLO once per N frames; 1 analyzes every frame")
    parser.add_argument("--max-frames", type=int)
    parser.add_argument("--loop", action="store_true", help="Loop an MP4 at EOF")
    parser.add_argument("--display", action="store_true", help="Show the annotated OpenCV window")
    args = parser.parse_args()

    source = int(args.source) if args.source.isdigit() else args.source
    detector = PersonDetector(args.model, args.conf)
    run_pipeline(
        source,
        args.zone,
        args.core_url,
        detector,
        display=args.display,
        send_interval=args.send_interval,
        inference_stride=args.inference_stride,
        max_frames=args.max_frames,
        loop_video=args.loop,
    )


if __name__ == "__main__":
    main()
