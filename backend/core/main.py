from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from . import zones, crowd_service, models as api_models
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
    return api_models.ZoneSummary(id=z.id, name=z.name, density=z.density, status=z.status, capacity=z.capacity)


@app.post("/zones/{zone_id}/density", response_model=api_models.ZoneSummary)
def update_density(zone_id: str, req: api_models.DensityUpdateRequest) -> api_models.ZoneSummary:
    z = zones.get_zone(zone_id)
    if z is None:
        raise HTTPException(status_code=404, detail={"error": "zone_not_found"})
    z.update_density(req.density)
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
