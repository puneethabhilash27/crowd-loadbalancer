import logging
import os

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from . import zones, crowd_service, models as api_models
from .video import router as video_router
from . import telegram_service

# Load .env from the backend/core directory if present
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Crowd Load Balancer Core API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(video_router)


@app.get("/health", response_model=api_models.HealthResponse)
def health() -> api_models.HealthResponse:
    return api_models.HealthResponse(status="ok")


@app.get("/system/status")
def system_status():
    """Return status of all subsystems for the frontend dashboard."""
    telegram = telegram_service.get_status()
    return {
        "api": "online",
        "cv_engine": "online",
        "telegram": telegram["status"],
        "video_stream": "active",
    }


@app.get("/zones", response_model=list[api_models.ZoneSummary])
def list_zones() -> list[api_models.ZoneSummary]:
    states = zones.list_zone_states()
    return [api_models.ZoneSummary(**s) for s in states]


@app.get("/zones/{zone_id}", response_model=api_models.ZoneSummary)
def get_zone(zone_id: str) -> api_models.ZoneSummary:
    z = zones.get_zone(zone_id)
    if z is None:
        raise HTTPException(status_code=404, detail={"error": "zone_not_found"})
    return api_models.ZoneSummary(id=z.id, name=z.name, density=z.density, status=z.status, capacity=z.capacity)


@app.post("/zones/{zone_id}/density", response_model=api_models.ZoneSummary)
def update_density(zone_id: str, req: api_models.DensityUpdateRequest) -> api_models.ZoneSummary:
    z = zones.get_zone(zone_id)
    if z is None:
        raise HTTPException(status_code=404, detail={"error": "zone_not_found"})

    previous_status = z.status
    z.update_density(req.density)

    # Telegram integration: check transitions and send alerts
    action = telegram_service.check_and_notify(
        zone_id=z.id,
        zone_name=z.name,
        density=z.density,
        capacity=z.capacity,
        new_status=z.status,
    )

    if action == "alert":
        # Fetch recommendation to include in the critical alert
        rec = crowd_service.get_recommendation(zone_id)
        recommended_zone = None
        if rec.get("recommendation"):
            recommended_zone = rec["recommendation"].get("to_zone")
        telegram_service.send_critical_alert(
            zone_id=z.id,
            zone_name=z.name,
            density=z.density,
            capacity=z.capacity,
            recommended_zone=recommended_zone,
        )

    return api_models.ZoneSummary(id=z.id, name=z.name, density=z.density, status=z.status, capacity=z.capacity)


@app.get(
    "/recommendations/{zone_id}",
    response_model=api_models.RecommendationResponse,
    responses={404: {"model": api_models.RecommendationErrorResponse}},
)
def get_recommendation(zone_id: str):
    result = crowd_service.get_recommendation(zone_id)
    if "error" in result:
        err = api_models.RecommendationErrorResponse(**result)
        return JSONResponse(status_code=404, content=err.model_dump())
    resp = api_models.RecommendationResponse(**result)
    return resp
