# crowd-loadbalancer

## End-to-end demo

The demo path is:

`videos/crowd.mp4` → YOLO person detection → count → `POST /zones/{id}/density` → Core threshold status → dashboard → alternate route.

From this directory, install the Core and CV dependencies, then start Core:

```bash
pip install -r backend/core/requirements.txt
pip install -r backend/cv/requirements.txt
uvicorn backend.core.main:app --reload --port 8000
```

Start one detector per CCTV zone in separate terminals. ByteTrack is deliberately not required for this 2-day demo; the reliable signal is the number of YOLO person detections per frame.

```bash
python -m backend.cv.main --zone Z1 --core-url http://127.0.0.1:8000 --loop --display
python -m backend.cv.main --zone Z2 --core-url http://127.0.0.1:8000 --loop --display
```

Serve the dashboard with `python -m http.server 5500 --directory frontend/dashboard` and open <http://127.0.0.1:5500>.

You can also select a zone and upload a video from the dashboard. Core saves
the clip, switches that camera's stream to it, and starts YOLO automatically.
The upload endpoint accepts MP4, MOV, AVI, MKV, and WebM files up to 250 MB.
Dashboard cameras remain idle until a clip is uploaded. To explicitly show the
fallback demo clip in every camera feed, set `AEGIS_DEFAULT_STREAM=true` before
starting Core.

### Telegram alerts

Core always stores transition events for the dashboard. Telegram delivery is enabled when both variables are set before starting Core:

```bash
set TELEGRAM_BOT_TOKEN=...
set TELEGRAM_CHAT_ID=...
```

Alerts are sent when a zone enters yellow or red, and when a red zone gets a safe connected-zone recommendation. Returning to green is silent. Without these variables, the browser event stream still works.

### Configure zone limits

Open the dashboard, choose `Settings`, edit each zone's `Capacity`, `Yellow from`,
and `Red from` values, then save. A zone is safe below its yellow value, yellow
between yellow and red, and red at or above its red value. The red value must not
exceed capacity.

### Verification

Run the backend end-to-end checks from this directory:

```bash
python -m unittest discover -s backend/tests -v
```

For Windows, start Core and the dashboard in persistent terminals with:

```powershell
.\start-aegis.ps1
```

Use `.\start-aegis.ps1 -DefaultDemo` when you also want the fallback demo
video visible in the dashboard. Uploaded videos start their zone's CV process
automatically.
