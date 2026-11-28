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


class TicketPriority(StrEnum):
    """Maintenance ticket priority level."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class TicketStatus(StrEnum):
    """Maintenance ticket lifecycle status."""

    NEW = "new"
    IN_PROGRESS = "in_progress"
    DONE = "done"
