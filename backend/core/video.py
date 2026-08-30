import asyncio
import time
from pathlib import Path
from typing import Optional

import cv2
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

router = APIRouter()

VIDEO_SOURCE = str(Path(__file__).resolve().parent.parent.parent.parent / "videos" / "crowd.mp4")

cameras = [
    {"id": "CAM-01", "name": "Main Gate", "zone_id": "Z1", "status": "online"},
    {"id": "CAM-02", "name": "North Corridor", "zone_id": "Z2", "status": "online"},
    {"id": "CAM-03", "name": "Food Court", "zone_id": "Z3", "status": "online"},
    {"id": "CAM-04", "name": "Exit", "zone_id": "Z4", "status": "online"},
]


@router.get("/cameras")
def list_cameras():
    return cameras


def _generate_mjpeg(source: str, max_fps: int = 24):
    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        return

    delay = 1.0 / max_fps
    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                continue

            _, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
            frame_bytes = buffer.tobytes()

            yield (
                b"--frame\r\n"
                b"Content-Type: image/jpeg\r\n\r\n"
                + frame_bytes
                + b"\r\n"
            )
            time.sleep(delay)
    finally:
        cap.release()


@router.get("/video/stream/{camera_id}")
def video_stream(camera_id: str):
    cam = next((c for c in cameras if c["id"] == camera_id), None)
    if not cam:
        raise HTTPException(status_code=404, detail={"error": "camera_not_found"})

    if not Path(VIDEO_SOURCE).exists():
        raise HTTPException(status_code=503, detail={"error": "video_source_unavailable"})

    return StreamingResponse(
        _generate_mjpeg(VIDEO_SOURCE),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )


@router.get("/video/snapshot/{camera_id}")
def video_snapshot(camera_id: str):
    cam = next((c for c in cameras if c["id"] == camera_id), None)
    if not cam:
        raise HTTPException(status_code=404, detail={"error": "camera_not_found"})

    if not Path(VIDEO_SOURCE).exists():
        raise HTTPException(status_code=503, detail={"error": "video_source_unavailable"})

    cap = cv2.VideoCapture(VIDEO_SOURCE)
    if not cap.isOpened():
        raise HTTPException(status_code=503, detail={"error": "video_source_unavailable"})

    ret, frame = cap.read()
    cap.release()

    if not ret:
        raise HTTPException(status_code=503, detail={"error": "frame_read_failed"})

    _, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
    return StreamingResponse(
        iter([buffer.tobytes()]),
        media_type="image/jpeg",
        headers={"Cache-Control": "no-cache"},
    )
