"""Services package export."""

from app.services.anomaly_detector import (
    compare_offices,
    detect_anomalies,
    evaluate_reading_anomaly,
    get_dashboard_summary,
)
from app.services.auth_service import list_demo_users
from app.services.excel_service import (
    export_excel_report,
    generate_import_template,
    import_readings_from_file,
)
from app.services.ocr_service import (
    confirm_meter_reading,
    process_meter_ocr_upload,
)
from app.services.office_service import (
    get_office_detail,
    list_offices_with_aggregates,
    update_office,
)
from app.services.reference_service import (
    create_custom_field,
    create_reference_item,
    delete_custom_field,
    delete_reference_item,
    list_custom_fields,
    list_reference_items,
    update_custom_field,
    update_reference_item,
    validate_custom_fields,
)
from app.services.ticket_service import create_ticket, list_tickets, update_ticket

__all__ = [
    "compare_offices",
    "confirm_meter_reading",
    "create_custom_field",
    "create_reference_item",
    "create_ticket",
    "delete_custom_field",
    "delete_reference_item",
    "detect_anomalies",
    "evaluate_reading_anomaly",
    "export_excel_report",
    "generate_import_template",
    "get_dashboard_summary",
    "get_office_detail",
    "import_readings_from_file",
    "list_custom_fields",
    "list_demo_users",
    "list_offices_with_aggregates",
    "list_reference_items",
    "list_tickets",
    "process_meter_ocr_upload",
    "update_custom_field",
    "update_office",
    "update_reference_item",
    "update_ticket",
    "validate_custom_fields",
]
