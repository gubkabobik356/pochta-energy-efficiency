"""Pydantic v2 schemas for configurable dictionaries and custom field definitions."""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import (
    CustomFieldEntityType,
    CustomFieldType,
    ReferenceCategory,
)


class ReferenceItemCreate(BaseModel):
    """Payload to create a reference dictionary item."""

    category: ReferenceCategory
    code: str = Field(min_length=1, max_length=64, pattern=r"^[a-zA-Z0-9_\-]+$")
    name: str = Field(min_length=1, max_length=200)
    meta_json: dict[str, Any] = Field(default_factory=dict)
    is_active: bool = True


class ReferenceItemUpdate(BaseModel):
    """Payload to update an existing reference dictionary item."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    meta_json: dict[str, Any] | None = None
    is_active: bool | None = None


class ReferenceItemRead(BaseModel):
    """Public representation of a reference dictionary item."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    category: ReferenceCategory
    code: str
    name: str
    meta_json: dict[str, Any] = Field(default_factory=dict)
    is_active: bool


class ReferenceItemListResponse(BaseModel):
    """List wrapper for reference items."""

    total: int
    items: list[ReferenceItemRead] = Field(default_factory=list)


class CustomFieldDefinitionCreate(BaseModel):
    """Payload to define a new dynamic custom field without code changes."""

    entity_type: CustomFieldEntityType
    field_key: str = Field(min_length=1, max_length=64, pattern=r"^[a-zA-Z][a-zA-Z0-9_]*$")
    label: str = Field(min_length=1, max_length=160)
    field_type: CustomFieldType
    is_required: bool = False


class CustomFieldDefinitionUpdate(BaseModel):
    """Payload to update an existing custom field definition."""

    label: str | None = Field(default=None, min_length=1, max_length=160)
    field_type: CustomFieldType | None = None
    is_required: bool | None = None


class CustomFieldDefinitionRead(BaseModel):
    """Public representation of a custom field definition."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    entity_type: CustomFieldEntityType
    field_key: str
    label: str
    field_type: CustomFieldType
    is_required: bool


class CustomFieldListResponse(BaseModel):
    """List wrapper for custom field definitions."""

    total: int
    items: list[CustomFieldDefinitionRead] = Field(default_factory=list)
