"""Business logic for configurable reference dictionaries and dynamic custom fields."""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    CustomFieldDefinition,
    CustomFieldEntityType,
    CustomFieldType,
    ReferenceCategory,
    ReferenceItem,
)
from app.schemas.reference import (
    CustomFieldDefinitionCreate,
    CustomFieldDefinitionRead,
    CustomFieldDefinitionUpdate,
    CustomFieldListResponse,
    ReferenceItemCreate,
    ReferenceItemListResponse,
    ReferenceItemRead,
    ReferenceItemUpdate,
)


class ConflictError(ValueError):
    """Raised when attempting to create a duplicate dictionary item or field key."""


class NotFoundError(LookupError):
    """Raised when a requested record does not exist."""


class CustomFieldValidationError(ValueError):
    """Raised when entity custom_fields fail schema validation."""


# ---------------------------------------------------------------------------
# ReferenceItem CRUD
# ---------------------------------------------------------------------------


async def list_reference_items(
    db: AsyncSession,
    category: ReferenceCategory | None = None,
    only_active: bool = False,
) -> ReferenceItemListResponse:
    """List configurable dictionary items optionally filtered by category."""
    stmt = select(ReferenceItem).order_by(
        ReferenceItem.category.asc(), ReferenceItem.code.asc()
    )
    if category is not None:
        stmt = stmt.where(ReferenceItem.category == category)
    if only_active:
        stmt = stmt.where(ReferenceItem.is_active.is_(True))

    items = list((await db.scalars(stmt)).all())
    return ReferenceItemListResponse(
        total=len(items),
        items=[ReferenceItemRead.model_validate(item) for item in items],
    )


async def create_reference_item(
    db: AsyncSession, payload: ReferenceItemCreate
) -> ReferenceItemRead:
    """Create a new dictionary item ensuring (category, code) uniqueness."""
    existing = await db.scalar(
        select(ReferenceItem).where(
            ReferenceItem.category == payload.category,
            ReferenceItem.code == payload.code,
        )
    )
    if existing is not None:
        raise ConflictError(
            f"Элемент справочника '{payload.code}' уже существует в категории '{payload.category.value}'"
        )

    item = ReferenceItem(
        category=payload.category,
        code=payload.code,
        name=payload.name,
        meta_json=payload.meta_json,
        is_active=payload.is_active,
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return ReferenceItemRead.model_validate(item)


async def update_reference_item(
    db: AsyncSession, item_id: int, payload: ReferenceItemUpdate
) -> ReferenceItemRead:
    """Update an existing dictionary item."""
    item = await db.get(ReferenceItem, item_id)
    if item is None:
        raise NotFoundError(f"Элемент справочника id={item_id} не найден")

    if payload.name is not None:
        item.name = payload.name
    if payload.meta_json is not None:
        item.meta_json = payload.meta_json
    if payload.is_active is not None:
        item.is_active = payload.is_active

    await db.commit()
    await db.refresh(item)
    return ReferenceItemRead.model_validate(item)


async def delete_reference_item(db: AsyncSession, item_id: int) -> None:
    """Delete a dictionary item by ID."""
    item = await db.get(ReferenceItem, item_id)
    if item is None:
        raise NotFoundError(f"Элемент справочника id={item_id} не найден")
    await db.delete(item)
    await db.commit()


# ---------------------------------------------------------------------------
# CustomFieldDefinition CRUD & Validator
# ---------------------------------------------------------------------------


async def list_custom_fields(
    db: AsyncSession,
    entity_type: CustomFieldEntityType | None = None,
) -> CustomFieldListResponse:
    """List dynamic custom field definitions optionally filtered by entity_type."""
    stmt = select(CustomFieldDefinition).order_by(
        CustomFieldDefinition.entity_type.asc(),
        CustomFieldDefinition.field_key.asc(),
    )
    if entity_type is not None:
        stmt = stmt.where(CustomFieldDefinition.entity_type == entity_type)

    items = list((await db.scalars(stmt)).all())
    return CustomFieldListResponse(
        total=len(items),
        items=[CustomFieldDefinitionRead.model_validate(item) for item in items],
    )


async def create_custom_field(
    db: AsyncSession, payload: CustomFieldDefinitionCreate
) -> CustomFieldDefinitionRead:
    """Create a new custom field definition ensuring (entity_type, field_key) uniqueness."""
    existing = await db.scalar(
        select(CustomFieldDefinition).where(
            CustomFieldDefinition.entity_type == payload.entity_type,
            CustomFieldDefinition.field_key == payload.field_key,
        )
    )
    if existing is not None:
        raise ConflictError(
            f"Пользовательское поле '{payload.field_key}' уже существует для '{payload.entity_type.value}'"
        )

    field_def = CustomFieldDefinition(
        entity_type=payload.entity_type,
        field_key=payload.field_key,
        label=payload.label,
        field_type=payload.field_type,
        is_required=payload.is_required,
    )
    db.add(field_def)
    await db.commit()
    await db.refresh(field_def)
    return CustomFieldDefinitionRead.model_validate(field_def)


async def update_custom_field(
    db: AsyncSession, field_id: int, payload: CustomFieldDefinitionUpdate
) -> CustomFieldDefinitionRead:
    """Update an existing custom field definition."""
    field_def = await db.get(CustomFieldDefinition, field_id)
    if field_def is None:
        raise NotFoundError(f"Пользовательское поле id={field_id} не найдено")

    if payload.label is not None:
        field_def.label = payload.label
    if payload.field_type is not None:
        field_def.field_type = payload.field_type
    if payload.is_required is not None:
        field_def.is_required = payload.is_required

    await db.commit()
    await db.refresh(field_def)
    return CustomFieldDefinitionRead.model_validate(field_def)


async def delete_custom_field(db: AsyncSession, field_id: int) -> None:
    """Delete a custom field definition by ID."""
    field_def = await db.get(CustomFieldDefinition, field_id)
    if field_def is None:
        raise NotFoundError(f"Пользовательское поле id={field_id} не найдено")
    await db.delete(field_def)
    await db.commit()


def _validate_single_field_value(
    field_def: CustomFieldDefinition, value: Any
) -> Any:
    """Validate and normalize a single custom field value against its defined type."""
    if value is None:
        if field_def.is_required:
            raise CustomFieldValidationError(
                f"Обязательное поле '{field_def.field_key}' ({field_def.label}) не может быть пустым"
            )
        return None

    if field_def.field_type == CustomFieldType.TEXT:
        if not isinstance(value, str):
            raise CustomFieldValidationError(
                f"Поле '{field_def.field_key}' должно быть строкой (text)"
            )
        if field_def.is_required and not value.strip():
            raise CustomFieldValidationError(
                f"Обязательное поле '{field_def.field_key}' не может быть пустой строкой"
            )
        return value

    if field_def.field_type == CustomFieldType.NUMBER:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise CustomFieldValidationError(
                f"Поле '{field_def.field_key}' должно быть числом (number)"
            )
        return value

    if field_def.field_type == CustomFieldType.BOOLEAN:
        if not isinstance(value, bool):
            raise CustomFieldValidationError(
                f"Поле '{field_def.field_key}' должно быть логическим значением (boolean)"
            )
        return value

    if field_def.field_type == CustomFieldType.DATE:
        if not isinstance(value, str):
            raise CustomFieldValidationError(
                f"Поле '{field_def.field_key}' должно быть датой в формате YYYY-MM-DD"
            )
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise CustomFieldValidationError(
                f"Поле '{field_def.field_key}' содержит некорректную дату '{value}' (ожидается YYYY-MM-DD)"
            ) from exc
        return value

    return value


async def validate_custom_fields(
    db: AsyncSession,
    entity_type: CustomFieldEntityType,
    custom_fields: dict[str, Any],
) -> dict[str, Any]:
    """Validate an entity's custom_fields payload against active CustomFieldDefinitions."""
    defs = list(
        (
            await db.scalars(
                select(CustomFieldDefinition).where(
                    CustomFieldDefinition.entity_type == entity_type
                )
            )
        ).all()
    )
    defs_by_key = {d.field_key: d for d in defs}

    # Check unknown keys if definitions exist? Allow extra keys or enforce defined keys?
    # Enforce strict typing for all defined fields AND ensure required fields are present.
    errors: list[str] = []
    validated: dict[str, Any] = dict(custom_fields)

    for key, field_def in defs_by_key.items():
        if key not in custom_fields:
            if field_def.is_required:
                errors.append(
                    f"Отсутствует обязательное поле '{key}' ({field_def.label})"
                )
            continue
        try:
            validated[key] = _validate_single_field_value(field_def, custom_fields[key])
        except CustomFieldValidationError as exc:
            errors.append(str(exc))

    if errors:
        raise CustomFieldValidationError("; ".join(errors))

    return validated
