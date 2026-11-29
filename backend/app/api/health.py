"""Healthcheck router."""

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.schemas import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse, summary="Проверка состояния сервиса")
async def healthcheck(db: AsyncSession = Depends(get_db)) -> HealthResponse:
    """Verify API availability and PostgreSQL connectivity."""
    try:
        await db.execute(text("SELECT 1"))
        return HealthResponse(
            status="ok",
            service=settings.PROJECT_NAME,
            version=settings.PROJECT_VERSION,
            database="connected",
        )
    except SQLAlchemyError:
        return HealthResponse(
            status="degraded",
            service=settings.PROJECT_NAME,
            version=settings.PROJECT_VERSION,
            database="unavailable",
        )
