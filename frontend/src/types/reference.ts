import type {
  CustomFieldEntityType,
  CustomFieldType,
  ReferenceCategory,
} from "./common";

export interface ReferenceItemRead {
  id: number;
  category: ReferenceCategory;
  code: string;
  name: string;
  meta_json: Record<string, unknown>;
  is_active: boolean;
}

export interface ReferenceItemListResponse {
  total: number;
  items: ReferenceItemRead[];
}

export interface ReferenceItemCreate {
  category: ReferenceCategory;
  code: string;
  name: string;
  meta_json?: Record<string, unknown>;
  is_active?: boolean;
}

export interface ReferenceItemUpdate {
  name?: string | null;
  meta_json?: Record<string, unknown> | null;
  is_active?: boolean | null;
}

export interface CustomFieldDefinitionRead {
  id: number;
  entity_type: CustomFieldEntityType;
  field_key: string;
  label: string;
  field_type: CustomFieldType;
  is_required: boolean;
}

export interface CustomFieldListResponse {
  total: number;
  items: CustomFieldDefinitionRead[];
}

export interface CustomFieldDefinitionCreate {
  entity_type: CustomFieldEntityType;
  field_key: string;
  label: string;
  field_type: CustomFieldType;
  is_required?: boolean;
}

export interface CustomFieldDefinitionUpdate {
  label?: string | null;
  field_type?: CustomFieldType | null;
  is_required?: boolean | null;
}
