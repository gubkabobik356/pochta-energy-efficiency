"""Aggregated v1 API router."""

from fastapi import APIRouter

from app.api.analytics import router as analytics_router
from app.api.auth import router as auth_router
from app.api.health import router as health_router
from app.api.offices import router as offices_router
from app.api.readings import router as readings_router
from app.api.reports import router as reports_router
from app.api.tickets import router as tickets_router
from app.api.v1.endpoints.references import router as references_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(offices_router)
api_router.include_router(analytics_router)
api_router.include_router(references_router)
api_router.include_router(readings_router)
api_router.include_router(reports_router)
api_router.include_router(tickets_router)

__all__ = ["api_router", "health_router"]
