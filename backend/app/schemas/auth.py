"""Pydantic v2 schemas for RBAC demo authentication and role switching."""

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import UserRole


class DemoUserRead(BaseModel):
    """Public representation of a demo user for instant role switching."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    full_name: str
    email: str
    role: UserRole
    role_label: str
    position: str
    office_id: int | None = None
    office_postal_code: str | None = None
    permissions: list[str] = Field(default_factory=list)
    is_active: bool


class DemoUsersResponse(BaseModel):
    """Response for GET /api/v1/auth/demo-users."""

    total: int
    items: list[DemoUserRead] = Field(default_factory=list)
