"""Configurable references and custom fields CRUD router (thin controller)."""

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.enums import CustomFieldEntityType, ReferenceCategory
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
from app.services.reference_service import (
    ConflictError,
    NotFoundError,
    create_custom_field,
    create_reference_item,
    delete_custom_field,
    delete_reference_item,
    list_custom_fields,
    list_reference_items,
    update_custom_field,
    update_reference_item,
)

router = APIRouter(tags=["references"])


@router.get(
    "/references",
    response_model=ReferenceItemListResponse,
    summary="Список элементов настраиваемых справочников",
)
async def get_references(
    category: ReferenceCategory | None = Query(
        default=None,
        description="Фильтр по категории справочника (office_type, equipment_type, resource_type, work_type)",
    ),
    only_active: bool = Query(
        default=False,
        description="Вернуть только активные элементы справочника",
    ),
    db: AsyncSession = Depends(get_db),
) -> ReferenceItemListResponse:
    """List reference dictionary items."""
    return await list_reference_items(db=db, category=category, only_active=only_active)


@router.post(
    "/references",
    response_model=ReferenceItemRead,
    status_code=status.HTTP_201_CREATED,
    summary="Создать элемент справочника без изменения кода",
)
async def post_reference(
    payload: ReferenceItemCreate,
    db: AsyncSession = Depends(get_db),
) -> ReferenceItemRead:
    """Create a new reference item."""
    try:
        return await create_reference_item(db=db, payload=payload)
    except ConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc


@router.patch(
    "/references/{item_id}",
    response_model=ReferenceItemRead,
    summary="Обновить элемент справочника",
)
async def patch_reference(
    item_id: int,
    payload: ReferenceItemUpdate,
    db: AsyncSession = Depends(get_db),
) -> ReferenceItemRead:
    """Update a reference item by ID."""
    try:
        return await update_reference_item(db=db, item_id=item_id, payload=payload)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.delete(
    "/references/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить элемент справочника",
)
async def remove_reference(
    item_id: int,
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Delete a reference item by ID."""
    try:
        await delete_reference_item(db=db, item_id=item_id)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/custom-fields",
    response_model=CustomFieldListResponse,
    summary="Список пользовательских полей (конструктор полей)",
)
async def get_custom_fields(
    entity_type: CustomFieldEntityType | None = Query(
        default=None,
        description="Фильтр по сущности (office, equipment)",
    ),
    db: AsyncSession = Depends(get_db),
) -> CustomFieldListResponse:
    """List custom field definitions."""
    return await list_custom_fields(db=db, entity_type=entity_type)


@router.post(
    "/custom-fields",
    response_model=CustomFieldDefinitionRead,
    status_code=status.HTTP_201_CREATED,
    summary="Добавить пользовательское поле для ОПС или оборудования",
)
async def post_custom_field(
    payload: CustomFieldDefinitionCreate,
    db: AsyncSession = Depends(get_db),
) -> CustomFieldDefinitionRead:
    """Create a new dynamic custom field definition."""
    try:
        return await create_custom_field(db=db, payload=payload)
    except ConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc


@router.patch(
    "/custom-fields/{field_id}",
    response_model=CustomFieldDefinitionRead,
    summary="Обновить пользовательское поле",
)
async def patch_custom_field(
    field_id: int,
    payload: CustomFieldDefinitionUpdate,
    db: AsyncSession = Depends(get_db),
) -> CustomFieldDefinitionRead:
    """Update an existing custom field definition."""
    try:
        return await update_custom_field(db=db, field_id=field_id, payload=payload)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.delete(
    "/custom-fields/{field_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить пользовательское поле",
)
async def remove_custom_field(
    field_id: int,
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Delete a custom field definition by ID."""
    try:
        await delete_custom_field(db=db, field_id=field_id)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
