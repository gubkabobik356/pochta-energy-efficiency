"""Auth & RBAC demo users API router (thin controller)."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.schemas.auth import DemoUsersResponse
from app.services.auth_service import list_demo_users

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get(
    "/demo-users",
    response_model=DemoUsersResponse,
    summary="Список 5 демо-пользователей для мгновенного переключения ролей",
)
async def get_demo_users(
    db: AsyncSession = Depends(get_db),
) -> DemoUsersResponse:
    """Return 5 RBAC demo accounts for role-based UI switching."""
    return await list_demo_users(db=db)
