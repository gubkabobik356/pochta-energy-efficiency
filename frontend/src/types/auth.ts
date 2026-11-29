import type { UserRole } from "./common";

export interface DemoUserRead {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: UserRole;
  role_label: string;
  position: string;
  office_id: number | null;
  office_postal_code: string | null;
  permissions: string[];
  is_active: boolean;
}

export interface DemoUsersResponse {
  total: number;
  items: DemoUserRead[];
}
