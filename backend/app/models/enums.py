"""Domain enums shared by SQLAlchemy models and Pydantic schemas."""

from enum import StrEnum


class BuildingType(StrEnum):
    """Architectural placement of a postal office."""

    DETACHED = "detached"
    RESIDENTIAL_GROUND = "residential_ground"


class HeatingType(StrEnum):
    """Primary heating system installed at an office."""

    CENTRAL = "central"
    ELECTRIC = "electric"
    GAS = "gas"


class ResourceType(StrEnum):
    """Metered utility resource type."""

    ELECTRICITY = "electricity"
    COLD_WATER = "cold_water"
    HOT_WATER = "hot_water"
    HEATING = "heating"
    GAS = "gas"


class ReadingSource(StrEnum):
    """Origin of a meter reading record."""

    MANUAL = "manual"
    OCR_PHOTO = "ocr_photo"
    EXCEL_IMPORT = "excel_import"


class AnomalySeverity(StrEnum):
    """Severity level assigned by the energy anomaly detector."""

    NORMAL = "normal"
    WARNING = "warning"
    CRITICAL = "critical"


class EquipmentCategory(StrEnum):
    """Equipment functional group."""

    HEATING = "heating"
    HVAC = "hvac"
    METERING = "metering"
    LIGHTING = "lighting"


class TicketType(StrEnum):
    """Maintenance ticket trigger type."""

    PLANNED = "planned"
    ANOMALY_AUTO = "anomaly_auto"
    EMERGENCY = "emergency"


class WorkType(StrEnum):
    """Category of operational / maintenance work in the log."""

    CLEANING = "cleaning"
    MAINTENANCE = "maintenance"
    METER_VERIFICATION = "meter_verification"
    REPAIR = "repair"


class TicketPriority(StrEnum):
    """Maintenance ticket priority level."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class TicketStatus(StrEnum):
    """Maintenance ticket lifecycle status."""

    PENDING_APPROVAL = "pending_approval"
    OPEN = "open"
    NEW = "new"
    IN_PROGRESS = "in_progress"
    DONE = "done"
    REJECTED = "rejected"


class ReferenceCategory(StrEnum):
    """Configurable reference dictionary categories."""

    OFFICE_TYPE = "office_type"
    EQUIPMENT_TYPE = "equipment_type"
    RESOURCE_TYPE = "resource_type"
    WORK_TYPE = "work_type"


class CustomFieldEntityType(StrEnum):
    """Entities that support dynamic user-defined fields."""

    OFFICE = "office"
    EQUIPMENT = "equipment"


class CustomFieldType(StrEnum):
    """Supported data types for dynamic custom fields."""

    TEXT = "text"
    NUMBER = "number"
    DATE = "date"
    BOOLEAN = "boolean"


class UserRole(StrEnum):
    """Role-based access control roles for ПочтаЭнерго."""

    OFFICE_STAFF = "office_staff"
    OFFICE_HEAD = "office_head"
    MAINTENANCE_SERVICE = "maintenance_service"
    REGIONAL_MANAGER = "regional_manager"
    ADMIN = "admin"


RESOURCE_ALIASES: dict[str, ResourceType] = {
    "electricity": ResourceType.ELECTRICITY,
    "electric": ResourceType.ELECTRICITY,
    "электроэнергия": ResourceType.ELECTRICITY,
    "heat": ResourceType.HEATING,
    "heating": ResourceType.HEATING,
    "тепло": ResourceType.HEATING,
    "теплоэнергия": ResourceType.HEATING,
    "отопление": ResourceType.HEATING,
    "cold_water": ResourceType.COLD_WATER,
    "water": ResourceType.COLD_WATER,
    "хвс": ResourceType.COLD_WATER,
    "холодная вода": ResourceType.COLD_WATER,
    "вода": ResourceType.COLD_WATER,
    "hot_water": ResourceType.HOT_WATER,
    "гвс": ResourceType.HOT_WATER,
    "горячая вода": ResourceType.HOT_WATER,
    "gas": ResourceType.GAS,
    "газ": ResourceType.GAS,
}


def normalize_resource_type(raw: str) -> ResourceType:
    """Normalize resource type codes and common Russian/English aliases."""
    key = raw.strip().lower()
    if key in RESOURCE_ALIASES:
        return RESOURCE_ALIASES[key]
    raise ValueError(f"Неизвестный тип ресурса: '{raw}'")
