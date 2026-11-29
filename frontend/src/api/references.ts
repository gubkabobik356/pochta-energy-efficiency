import type { CustomFieldEntityType, ReferenceCategory } from "../types/common";
import type {
  CustomFieldDefinitionCreate,
  CustomFieldDefinitionRead,
  CustomFieldDefinitionUpdate,
  CustomFieldListResponse,
  ReferenceItemCreate,
  ReferenceItemListResponse,
  ReferenceItemRead,
  ReferenceItemUpdate,
} from "../types/reference";
import { apiDelete, apiGet, apiPatch, apiPost } from "./client";

export async function getReferences(
  category?: ReferenceCategory | null,
  onlyActive = false,
  signal?: AbortSignal
): Promise<ReferenceItemListResponse> {
  return apiGet<ReferenceItemListResponse>(
    "/references",
    {
      category: category ?? undefined,
      only_active: onlyActive || undefined,
    },
    signal
  );
}

export async function createReference(
  payload: ReferenceItemCreate
): Promise<ReferenceItemRead> {
  return apiPost<ReferenceItemRead>("/references", payload);
}

export async function updateReference(
  itemId: number,
  payload: ReferenceItemUpdate
): Promise<ReferenceItemRead> {
  return apiPatch<ReferenceItemRead>(`/references/${itemId}`, payload);
}

export async function deleteReference(itemId: number): Promise<void> {
  return apiDelete(`/references/${itemId}`);
}

export async function getCustomFields(
  entityType?: CustomFieldEntityType | null,
  signal?: AbortSignal
): Promise<CustomFieldListResponse> {
  return apiGet<CustomFieldListResponse>(
    "/custom-fields",
    { entity_type: entityType ?? undefined },
    signal
  );
}

export async function createCustomField(
  payload: CustomFieldDefinitionCreate
): Promise<CustomFieldDefinitionRead> {
  return apiPost<CustomFieldDefinitionRead>("/custom-fields", payload);
}

export async function updateCustomField(
  fieldId: number,
  payload: CustomFieldDefinitionUpdate
): Promise<CustomFieldDefinitionRead> {
  return apiPatch<CustomFieldDefinitionRead>(
    `/custom-fields/${fieldId}`,
    payload
  );
}

export async function deleteCustomField(fieldId: number): Promise<void> {
  return apiDelete(`/custom-fields/${fieldId}`);
}
