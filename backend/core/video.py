import os
import subprocess
import sys
import time
from pathlib import Path
from uuid import uuid4

import cv2
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response, StreamingResponse

from . import zones

router = APIRouter()

PROJECT_ROOT = Path(__file__).resolve().parents[2]
VIDEO_SOURCE = Path(os.getenv("AEGIS_VIDEO_SOURCE") or (PROJECT_ROOT / "videos" / "crowd.mp4"))
DEFAULT_STREAM_ENABLED = os.getenv("AEGIS_DEFAULT_STREAM", "false").lower() in {"1", "true", "yes"}
UPLOAD_DIR = PROJECT_ROOT / "videos" / "uploads"
MAX_UPLOAD_BYTES = 250 * 1024 * 1024
STREAM_MAX_FPS = max(1, int(os.getenv("AEGIS_STREAM_MAX_FPS", "15")))
STREAM_MAX_WIDTH = max(320, int(os.getenv("AEGIS_STREAM_MAX_WIDTH", "960")))
STREAM_JPEG_QUALITY = min(95, max(40, int(os.getenv("AEGIS_STREAM_JPEG_QUALITY", "65"))))
camera_sources: dict[str, Path] = {}
camera_source_names: dict[str, str] = {}
detector_processes: dict[str, subprocess.Popen] = {}

cameras = [
    {"id": "CAM-01", "name": "Main Gate", "zone_id": "Z1"},
    {"id": "CAM-02", "name": "North Corridor", "zone_id": "Z2"},
    {"id": "CAM-03", "name": "Food Court", "zone_id": "Z3"},
    {"id": "CAM-04", "name": "Exit", "zone_id": "Z4"},
]


def _camera(camera_id: str) -> dict:
    camera = next((item for item in cameras if item["id"] == camera_id), None)
    if camera is None:
        raise HTTPException(status_code=404, detail={"error": "camera_not_found"})
    return camera


def _camera_for_zone(zone_id: str) -> dict:
    camera = next((item for item in cameras if item["zone_id"] == zone_id), None)
    if camera is None:
        raise HTTPException(status_code=404, detail={"error": "zone_not_found"})
    return camera


def _source_for(camera: dict) -> Path | None:
    return camera_sources.get(camera["id"], VIDEO_SOURCE if DEFAULT_STREAM_ENABLED else None)


@router.get("/cameras")
def list_cameras():
    result = []
    for camera in cameras:
        source = _source_for(camera)
        zone = zones.get_zone(camera["zone_id"])
        process = detector_processes.get(camera["zone_id"])
        result.append(
            {
                **camera,
                "status": "online" if source and source.exists() else "offline",
                "source_available": bool(source and source.exists()),
                "source_name": camera_source_names.get(camera["id"], source.name if source else "No video uploaded"),
                "detection_process": "running" if process and process.poll() is None else "stopped",
                "density": zone.density if zone else 0,
                "zone_status": zone.status if zone else "green",
                "stream_url": f"/video/stream/{camera['id']}",
                "snapshot_url": f"/video/snapshot/{camera['id']}",
            }
        )
    return result


def _require_source(source: Path | None) -> None:
    if source is None or not source.exists():
        raise HTTPException(
            status_code=503,
            detail={"error": "video_source_unavailable", "path": str(source) if source else None},
        )


def _launch_detector(source: Path, zone_id: str) -> subprocess.Popen | None:
    """Start the existing CV publisher for an uploaded clip."""
    if os.getenv("AEGIS_AUTOSTART_CV", "true").lower() in {"0", "false", "no"}:
        return None

    previous = detector_processes.get(zone_id)
    if previous and previous.poll() is None:
        previous.terminate()

    venv_python = PROJECT_ROOT.parent / ".venv" / "Scripts" / "python.exe"
    cv_python = Path(os.getenv("AEGIS_CV_PYTHON", str(venv_python if venv_python.exists() else sys.executable)))
    command = [
        str(cv_python),
        "-u",
        "-m",
        "backend.cv.main",
        str(source),
        "--zone",
        zone_id,
        "--core-url",
        os.getenv("AEGIS_CORE_URL", "http://127.0.0.1:8000"),
        "--conf",
        os.getenv("AEGIS_CV_CONF", "0.25"),
        "--inference-stride",
        os.getenv("AEGIS_CV_INFERENCE_STRIDE", "3"),
        "--loop",
    ]
    process = subprocess.Popen(command, cwd=str(PROJECT_ROOT))
    detector_processes[zone_id] = process
    return process


@router.post("/video/upload")
async def upload_video(file: UploadFile = File(...), zone_id: str = Form("Z1")):
    """Save an uploaded clip, switch the zone stream, and start YOLO."""
    camera = _camera_for_zone(zone_id)
    suffix = Path(file.filename or "").suffix.lower()
    allowed_suffixes = {".mp4", ".mov", ".avi", ".mkv", ".webm"}
    if suffix not in allowed_suffixes and not (file.content_type or "").startswith("video/"):
        raise HTTPException(status_code=415, detail={"error": "video_file_required"})

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    destination = UPLOAD_DIR / f"{uuid4().hex}{suffix or '.mp4'}"
    try:
        with destination.open("wb") as output:
            while chunk := await file.read(1024 * 1024):
                output.write(chunk)
                if output.tell() > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail={"error": "video_file_too_large"})
    except Exception:
        destination.unlink(missing_ok=True)
        raise
    finally:
        await file.close()

    camera_sources[camera["id"]] = destination
    camera_source_names[camera["id"]] = file.filename or destination.name
    process = _launch_detector(destination, zone_id)
    return {
        "camera_id": camera["id"],
        "zone_id": zone_id,
        "file_name": file.filename or destination.name,
        "stream_url": f"/video/stream/{camera['id']}",
        "snapshot_url": f"/video/snapshot/{camera['id']}",
        "process_started": bool(process and process.poll() is None),
        "message": "Video uploaded; YOLO processing started for this zone.",
    }


def _generate_mjpeg(source: str | Path, max_fps: int = STREAM_MAX_FPS):
    cap = cv2.VideoCapture(str(source))
    if not cap.isOpened():
        return

    source_fps = cap.get(cv2.CAP_PROP_FPS)
    target_fps = min(max(1, max_fps), source_fps) if source_fps and source_fps > 0 else max(1, max_fps)
    frame_step = max(1, round(source_fps / target_fps)) if source_fps and source_fps > 0 else 1
    frame_index = 0
    last_emit = time.monotonic()
    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                frame_index = 0
                continue

            frame_index += 1
            if frame_step > 1 and (frame_index - 1) % frame_step != 0:
                continue

            height, width = frame.shape[:2]
            if width > STREAM_MAX_WIDTH:
                scaled_height = max(1, round(height * STREAM_MAX_WIDTH / width))
                frame = cv2.resize(frame, (STREAM_MAX_WIDTH, scaled_height), interpolation=cv2.INTER_AREA)

            encoded, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, STREAM_JPEG_QUALITY])
            if not encoded:
                continue
            yield (
                b"--frame\r\n"
                b"Content-Type: image/jpeg\r\n\r\n"
                + buffer.tobytes()
                + b"\r\n"
            )
            elapsed = time.monotonic() - last_emit
            time.sleep(max(0, (1.0 / target_fps) - elapsed))
            last_emit = time.monotonic()
    finally:
        cap.release()


@router.get("/video/stream/{camera_id}")
def video_stream(camera_id: str):
    camera = _camera(camera_id)
    source = _source_for(camera)
    _require_source(source)
    return StreamingResponse(
        _generate_mjpeg(source),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )


@router.get("/video/snapshot/{camera_id}")
def video_snapshot(camera_id: str):
    camera = _camera(camera_id)
    source = _source_for(camera)
    _require_source(source)

    cap = cv2.VideoCapture(str(source))
    if not cap.isOpened():
        raise HTTPException(status_code=503, detail={"error": "video_source_unavailable"})
    ret, frame = cap.read()
    cap.release()
    if not ret:
        raise HTTPException(status_code=503, detail={"error": "frame_read_failed"})

    encoded, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not encoded:
        raise HTTPException(status_code=503, detail={"error": "frame_encode_failed"})
    return Response(content=buffer.tobytes(), media_type="image/jpeg", headers={"Cache-Control": "no-cache"})
