from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from . import zones, crowd_service, notifications, models as api_models
from .video import router as video_router

app = FastAPI(title="Crowd Load Balancer Core API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(video_router)


def _zone_summary(z: zones.Zone) -> api_models.ZoneSummary:
    return api_models.ZoneSummary(
        id=z.id,
        name=z.name,
        density=z.density,
        status=z.status,
        capacity=z.capacity,
        yellow_threshold=z.yellow_threshold,
        red_threshold=z.red_threshold,
    )


def _emit_status_transition(z: zones.Zone, previous_status: str | None, status_changed: bool) -> None:
    if not status_changed or z.status not in {"yellow", "red"}:
        return

    event_type = z.status
    title = f"Severe crowding in {z.name}" if z.status == "red" else f"{z.name} needs attention"
    subtitle = f"Density is {z.density}; redirect activity immediately." if z.status == "red" else f"Density is {z.density}; continue monitoring this zone."
    notifications.emit(
        event_key=f"status-{z.id}-{previous_status}-to-{z.status}-{z.transition_number}",
        event_type=event_type,
        zone_id=z.id,
        title=title,
        subtitle=subtitle,
        density=z.density,
        status=z.status,
        telegram_message=f"AEGIS: {title}. {subtitle}",
    )

    if z.status == "red":
        recommendation = crowd_service.get_recommendation(z.id)
        suggested = recommendation.get("recommendation")
        if suggested:
            notifications.emit(
                event_key=f"route-{z.id}-to-{suggested['to_zone']}-{z.transition_number}",
                event_type="route",
                zone_id=z.id,
                to_zone=suggested["to_zone"],
                title="Alternate route recommended",
                subtitle=f"Move activity from {z.name} to {suggested['to_zone']}.",
                density=z.density,
                status=z.status,
                telegram_message=(
                    f"AEGIS: Alternate route recommended. Move activity from "
                    f"{z.name} to {suggested['to_zone']}."
                ),
            )


@app.get("/health", response_model=api_models.HealthResponse)
def health() -> api_models.HealthResponse:
    return api_models.HealthResponse(status="ok")


@app.get("/zones", response_model=list[api_models.ZoneSummary])
def list_zones() -> list[api_models.ZoneSummary]:
    states = zones.list_zone_states()
    return [api_models.ZoneSummary(**s) for s in states]


@app.get("/zones/{zone_id}", response_model=api_models.ZoneSummary)
def get_zone(zone_id: str) -> api_models.ZoneSummary:
    z = zones.get_zone(zone_id)
    if z is None:
        raise HTTPException(status_code=404, detail={"error": "zone_not_found"})
    return _zone_summary(z)


@app.post("/zones/{zone_id}/density", response_model=api_models.ZoneSummary)
def update_density(zone_id: str, req: api_models.DensityUpdateRequest) -> api_models.ZoneSummary:
    z, previous_status, status_changed = zones.update_density(zone_id, req.density)
    if z is None:
        raise HTTPException(status_code=404, detail={"error": "zone_not_found"})

    _emit_status_transition(z, previous_status, status_changed)
    return _zone_summary(z)


@app.post("/zones/{zone_id}/settings", response_model=api_models.ZoneSummary)
def update_zone_settings(zone_id: str, req: api_models.ZoneSettingsRequest) -> api_models.ZoneSummary:
    if req.yellow_threshold >= req.red_threshold:
        raise HTTPException(status_code=422, detail={"error": "yellow_threshold_must_be_below_red_threshold"})
    if req.red_threshold > req.capacity:
        raise HTTPException(status_code=422, detail={"error": "red_threshold_cannot_exceed_capacity"})

    z, previous_status, status_changed = zones.update_settings(
        zone_id,
        req.capacity,
        req.yellow_threshold,
        req.red_threshold,
    )
    if z is None:
        raise HTTPException(status_code=404, detail={"error": "zone_not_found"})
    _emit_status_transition(z, previous_status, status_changed)
    return _zone_summary(z)


@app.get("/notifications", response_model=list[api_models.NotificationEvent])
def list_notifications(limit: int = 50) -> list[api_models.NotificationEvent]:
    return [api_models.NotificationEvent(**event) for event in notifications.list_events(limit)]


@app.get("/notifications/config", response_model=api_models.NotificationConfigResponse)
def notification_config() -> api_models.NotificationConfigResponse:
    return api_models.NotificationConfigResponse(telegram_configured=notifications.telegram_configured())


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
