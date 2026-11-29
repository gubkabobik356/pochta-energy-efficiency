"""SQLAlchemy 2.0 models for configurable dictionaries and custom field definitions."""

from __future__ import annotations

from typing import Any

from sqlalchemy import Boolean, Integer, JSON, String, UniqueConstraint
from sqlalchemy import Enum as SAEnum
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.enums import (
    CustomFieldEntityType,
    CustomFieldType,
    ReferenceCategory,
)


class ReferenceItem(Base):
    """Настраиваемый элемент справочника (типы объектов, оборудования, ресурсов, работ)."""

    __tablename__ = "reference_items"
    __table_args__ = (
        UniqueConstraint(
            "category", "code", name="uq_reference_items_category_code"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    category: Mapped[ReferenceCategory] = mapped_column(
        SAEnum(
            ReferenceCategory,
            name="reference_category_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    meta_json: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        default=dict,
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class CustomFieldDefinition(Base):
    """Метаописание пользовательского поля для ОПС или оборудования."""

    __tablename__ = "custom_field_definitions"
    __table_args__ = (
        UniqueConstraint(
            "entity_type", "field_key", name="uq_custom_field_entity_key"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    entity_type: Mapped[CustomFieldEntityType] = mapped_column(
        SAEnum(
            CustomFieldEntityType,
            name="custom_field_entity_type_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    field_key: Mapped[str] = mapped_column(String(64), nullable=False)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    field_type: Mapped[CustomFieldType] = mapped_column(
        SAEnum(
            CustomFieldType,
            name="custom_field_type_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    is_required: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
