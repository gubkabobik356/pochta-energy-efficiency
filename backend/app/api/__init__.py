"""Aggregated v1 API router."""

from fastapi import APIRouter

from app.api.health import router as health_router
from app.api.offices import router as offices_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(offices_router)

__all__ = ["api_router", "health_router"]
