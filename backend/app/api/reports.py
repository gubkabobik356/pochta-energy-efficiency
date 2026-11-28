"""Excel reports and import template API router (thin controller)."""

import io

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.services.excel_service import export_excel_report, generate_import_template

router = APIRouter(prefix="/reports", tags=["reports"])

XLSX_MEDIA_TYPE = (
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
)


@router.get(
    "/export-excel",
    summary="Выгрузка аналитического отчёта Excel (3 вкладки: ОПС, показания, график ТО)",
)
async def download_excel_report(
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """Stream the 3-worksheet Excel analytical report."""
    content = await export_excel_report(db=db)
    return StreamingResponse(
        io.BytesIO(content),
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": 'attachment; filename="pochta_energo_report.xlsx"'
        },
    )


@router.get(
    "/import-template",
    summary="Скачать Excel-шаблон для пакетного импорта показаний",
)
async def download_import_template(
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """Stream an Excel template with sample rows for bulk readings import."""
    content = await generate_import_template(db=db)
    return StreamingResponse(
        io.BytesIO(content),
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": 'attachment; filename="pochta_energo_import_template.xlsx"'
        },
    )
