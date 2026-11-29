"""Pydantic v2 schema for healthcheck responses."""

from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Health status returned by the API healthcheck endpoint."""

    status: Literal["ok", "degraded"]
    service: str
    version: str
    database: Literal["connected", "unavailable"]
