import argparse
import threading

import cv2
import numpy as np

from detector import PersonDetector

WINDOW_NAME = "Crowd Intelligence - Milestone 1"


def draw_detections(frame, detections):
    for x1, y1, x2, y2, conf in detections:
        top_left = (int(x1), int(y1))
        bottom_right = (int(x2), int(y2))
        cv2.rectangle(frame, top_left, bottom_right, (0, 255, 0), 2)
        cv2.putText(
            frame,
            f"{conf:.2f}",
            (top_left[0], max(top_left[1] - 6, 12)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            (0, 255, 0),
            1,
        )
    return frame


def draw_count(frame, count):
    cv2.rectangle(frame, (0, 0), (170, 36), (0, 0, 0), -1)
    cv2.putText(
        frame,
        f"People: {count}",
        (8, 26),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.8,
        (0, 255, 0),
        2,
    )
    return frame


def main():
    parser = argparse.ArgumentParser(description="Crowd detection prototype")
    parser.add_argument("source", help="Path to MP4 file, or camera index like 0")
    parser.add_argument("--model", default="yolov8n.pt")
    parser.add_argument("--conf", type=float, default=0.35)
    args = parser.parse_args()

    source = int(args.source) if args.source.isdigit() else args.source
    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        raise SystemExit(f"Cannot open source: {args.source}")

    detector = PersonDetector(args.model, args.conf)
    lock = threading.Lock()
    stop_event = threading.Event()
    frame_available = threading.Event()
    latest_frame = None
    latest_detections = np.empty((0, 5), dtype=np.float32)

    def detection_worker():
        nonlocal latest_detections
        while not stop_event.is_set():
            frame_available.wait()
            if stop_event.is_set():
                break

            with lock:
                frame_to_process = latest_frame
                frame_available.clear()

            if frame_to_process is None:
                continue

            new_detections = detector.detect(frame_to_process)
            with lock:
                latest_detections = new_detections

    worker = threading.Thread(target=detection_worker, daemon=True)
    worker.start()

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break

            with lock:
                latest_frame = frame.copy()
                detections = latest_detections.copy()
            frame_available.set()

            # Milestone 2: insert ByteTrack here, e.g. tracks = tracker.update(detections, frame)
            draw_detections(frame, detections)
            draw_count(frame, len(detections))

            cv2.imshow(WINDOW_NAME, frame)
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break
    finally:
        stop_event.set()
        frame_available.set()
        worker.join()

    cap.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
