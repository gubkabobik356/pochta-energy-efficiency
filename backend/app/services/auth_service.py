"""Business logic for RBAC demo users and role permissions."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import User, UserRole
from app.schemas.auth import DemoUserRead, DemoUsersResponse

ROLE_METADATA: dict[UserRole, tuple[str, list[str]]] = {
    UserRole.OFFICE_STAFF: (
        "Оператор ОПС",
        [
            "readings:upload_ocr",
            "readings:confirm",
            "office:view_own",
            "tickets:complete_local",
        ],
    ),
    UserRole.OFFICE_HEAD: (
        "Начальник ОПС",
        [
            "readings:upload_ocr",
            "readings:confirm",
            "readings:import_excel",
            "office:edit_own",
            "tickets:create",
            "tickets:approve_own",
            "penalties:issue_rso",
            "analytics:view_own",
        ],
    ),
    UserRole.MAINTENANCE_SERVICE: (
        "Служба эксплуатации и ТО",
        [
            "offices:view_all",
            "tickets:manage_all",
            "analytics:detect_anomalies",
        ],
    ),
    UserRole.REGIONAL_MANAGER: (
        "Руководитель сети",
        [
            "offices:view_all",
            "analytics:dashboard",
            "analytics:regions_map",
            "analytics:compare",
            "analytics:detect_anomalies",
            "reports:export_excel",
            "tickets:view_all",
        ],
    ),
    UserRole.ADMIN: (
        "Администратор системы",
        [
            "offices:manage_all",
            "references:manage",
            "custom_fields:manage",
            "tickets:manage_all",
            "analytics:all",
            "reports:all",
            "users:manage",
        ],
    ),
}

ROLE_ORDER: dict[UserRole, int] = {
    UserRole.OFFICE_STAFF: 1,
    UserRole.OFFICE_HEAD: 2,
    UserRole.MAINTENANCE_SERVICE: 3,
    UserRole.REGIONAL_MANAGER: 4,
    UserRole.ADMIN: 5,
}


async def list_demo_users(db: AsyncSession) -> DemoUsersResponse:
    """Return active demo users ordered by RBAC hierarchy for instant role switching."""
    stmt = (
        select(User)
        .where(User.is_active.is_(True))
        .options(selectinload(User.office))
    )
    users = list((await db.scalars(stmt)).all())
    users.sort(key=lambda u: (ROLE_ORDER.get(u.role, 99), u.username))

    items: list[DemoUserRead] = []
    for user in users:
        role_label, permissions = ROLE_METADATA[user.role]
        items.append(
            DemoUserRead(
                id=user.id,
                username=user.username,
                full_name=user.full_name,
                email=user.email,
                role=user.role,
                role_label=role_label,
                position=user.position,
                office_id=user.office_id,
                office_postal_code=user.office.postal_code if user.office else None,
                permissions=permissions,
                is_active=user.is_active,
            )
        )

    return DemoUsersResponse(total=len(items), items=items)
