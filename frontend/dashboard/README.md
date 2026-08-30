# Aegis CCTV dashboard

This is a dependency-free mobile web frontend for the existing FastAPI Core.
It consumes Core zone status, Core transition events, recommendations, camera
metadata, and MJPEG streams. CV counts are published to Core by the detector
process; the browser does not invent density values.

## Run locally

From the project root (`crowd-loadbalancer-main/crowd-loadbalancer-main`):

```bash
pip install -r requirements.txt
uvicorn backend.core.main:app --reload --port 8000
```

In a second terminal, from `frontend/dashboard`:

```bash
python -m http.server 5500
```

Open <http://127.0.0.1:5500> on a phone-sized browser window. The dashboard
refreshes the Core zone data using the interval selected in Settings (5 seconds
to 2 minutes). You can override the API URL
before loading the page with `window.AEGIS_API_BASE`, or set
`localStorage.aegis-api-base` in the browser console.

The upload control sends a clip to Core, assigns it to the selected zone, and
starts the YOLO publisher automatically. For a live camera or a continuous
demo clip, the command-line publisher remains available:
`python -m backend.cv.main --zone Z1 --loop --display`.
Core status transitions appear in the dashboard event stream and can also be
delivered to Telegram when `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are set.
Configure each zone's capacity and yellow/red thresholds from `Settings`; status
is safe below yellow, warning between yellow and red, and severe at or above red.
