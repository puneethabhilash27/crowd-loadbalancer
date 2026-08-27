# Aegis CCTV dashboard

This is a dependency-free mobile web frontend for the existing FastAPI Core.
It uses the Core API for zone status and recommendations, while uploaded video,
detection history, and notification state remain local until those backend
endpoints are available.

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
refreshes the Core zone data using the interval selected in Settings (15 seconds
to 2 minutes). You can override the API URL
before loading the page with `window.AEGIS_API_BASE`, or set
`localStorage.aegis-api-base` in the browser console.

The current CV process is a desktop OpenCV window and does not publish events
to Core yet, so the upload flow is deliberately local and ready to be replaced
by a detection service adapter later.
