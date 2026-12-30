from datetime import datetime
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field


StatusLiteral = Literal["green", "yellow", "red"]


class HealthResponse(BaseModel):
    """Simple health check response."""

    status: Literal["ok"] = "ok"


class ZoneSummary(BaseModel):
    """API representation of a zone for listing and detail endpoints.

    This intentionally mirrors the serializable shape returned by
    `zones.list_zone_states()` but does not duplicate the internal dataclass.
    """

    id: str
    name: str
    density: int
    status: StatusLiteral
    capacity: int
    yellow_threshold: int
    red_threshold: int


class DensityUpdateRequest(BaseModel):
    """Request model for POST /zones/{zone_id}/density."""

    density: Annotated[int, Field(ge=0)]


class ZoneSettingsRequest(BaseModel):
    """Configurable capacity and status thresholds for one zone."""

    capacity: Annotated[int, Field(ge=1)]
    yellow_threshold: Annotated[int, Field(ge=1)]
    red_threshold: Annotated[int, Field(ge=1)]


class RecommendationDetail(BaseModel):
    """Nested recommendation detail when a redirect is suggested."""

    to_zone: str
    to_density: int
    to_status: StatusLiteral


class RecommendationResponse(BaseModel):
    """Response for successful recommendation queries for valid zones.

    Matches the structure produced by `crowd_service.get_recommendation()`
    for valid `from_zone` inputs (non-error cases).
    """

    from_zone: str
    from_density: int
    from_status: StatusLiteral
    recommendation: Optional[RecommendationDetail] = None
    reason: Optional[str] = None


class RecommendationErrorResponse(BaseModel):
    """Error response for recommendation queries when the zone is invalid."""

    from_zone: str
    error: str


NotificationType = Literal["yellow", "red", "green", "route"]


class NotificationEvent(BaseModel):
    """A server-side event produced by a zone status transition."""

    id: str
    event_key: str
    type: NotificationType
    zone_id: Optional[str] = None
    to_zone: Optional[str] = None
    title: str
    subtitle: str
    density: Optional[int] = None
    status: Optional[StatusLiteral] = None
    created_at: datetime
    telegram_sent: bool = False


class NotificationConfigResponse(BaseModel):
    telegram_configured: bool
