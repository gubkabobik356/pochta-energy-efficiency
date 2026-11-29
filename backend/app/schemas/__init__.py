"""Pydantic v2 schemas package export."""

from app.schemas.analytics import (
    AnomaliesSummary,
    AnomalyDetectionItem,
    AnomalyDetectionRequest,
    AnomalyDetectionResponse,
    DashboardSummaryResponse,
    MaintenanceSummary,
    MonthlyResourcePoint,
    OfficeCompareMetric,
    OfficeCompareResponse,
    ResourceConsumptionSummary,
    SavingsBreakdownItem,
    SavingsBreakdownSummary,
)
from app.schemas.auth import DemoUserRead, DemoUsersResponse
from app.schemas.equipment import EquipmentRead
from app.schemas.health import HealthResponse
from app.schemas.maintenance_ticket import (
    MaintenanceTicketCreate,
    MaintenanceTicketRead,
    MaintenanceTicketUpdate,
)
from app.schemas.meter import MeterRead
from app.schemas.office import (
    OfficeBase,
    OfficeDetail,
    OfficeListResponse,
    OfficeSummary,
    OfficeUpdate,
)
from app.schemas.reading import (
    ExcelImportResponse,
    OcrUploadResponse,
    ReadingConfirmRequest,
    ReadingConfirmResponse,
    ReadingRead,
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

__all__ = [
    "AnomaliesSummary",
    "AnomalyDetectionItem",
    "AnomalyDetectionRequest",
    "AnomalyDetectionResponse",
    "CustomFieldDefinitionCreate",
    "CustomFieldDefinitionRead",
    "CustomFieldDefinitionUpdate",
    "CustomFieldListResponse",
    "DashboardSummaryResponse",
    "DemoUserRead",
    "DemoUsersResponse",
    "EquipmentRead",
    "ExcelImportResponse",
    "HealthResponse",
    "MaintenanceSummary",
    "MaintenanceTicketCreate",
    "MaintenanceTicketRead",
    "MaintenanceTicketUpdate",
    "MeterRead",
    "MonthlyResourcePoint",
    "OcrUploadResponse",
    "OfficeBase",
    "OfficeCompareMetric",
    "OfficeCompareResponse",
    "OfficeDetail",
    "OfficeListResponse",
    "OfficeSummary",
    "OfficeUpdate",
    "ReadingConfirmRequest",
    "ReadingConfirmResponse",
    "ReadingRead",
    "ReferenceItemCreate",
    "ReferenceItemListResponse",
    "ReferenceItemRead",
    "ReferenceItemUpdate",
    "ResourceConsumptionSummary",
    "SavingsBreakdownItem",
    "SavingsBreakdownSummary",
]
