import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { getDemoUsers } from "../api/auth";
import { getTickets } from "../api/tickets";
import type { DemoUserRead } from "../types/auth";
import type { UserRole, WorkType } from "../types/common";
import type { MaintenanceTicketRead } from "../types/ticket";
import { useToast } from "./ToastContext";

const STORAGE_KEY = "pochta_energo_demo_role";

export type AppSection =
  | "dashboard"
  | "map"
  | "offices"
  | "readings"
  | "tickets"
  | "references";

export const SECTION_PATHS: Record<AppSection, string> = {
  dashboard: "/",
  map: "/map",
  offices: "/offices",
  readings: "/readings",
  tickets: "/tickets",
  references: "/references",
};

export const ROLE_ALLOWED_SECTIONS: Record<UserRole, AppSection[]> = {
  office_staff: ["readings", "offices", "tickets"],
  office_head: ["dashboard", "offices", "readings", "tickets"],
  maintenance_service: ["dashboard", "offices", "tickets"],
  regional_manager: ["dashboard", "map", "offices", "tickets"],
  admin: ["dashboard", "offices", "readings", "tickets", "references"],
};

export function resolveSectionFromPath(pathname: string): AppSection {
  if (pathname === "/map" || pathname.startsWith("/map/")) {
    return "map";
  }
  if (pathname === "/offices" || pathname.startsWith("/offices/")) {
    return "offices";
  }
  if (pathname.startsWith("/readings")) {
    return "readings";
  }
  if (pathname.startsWith("/tickets")) {
    return "tickets";
  }
  if (pathname.startsWith("/references")) {
    return "references";
  }
  return "dashboard";
}

export function getAllowedSectionsForRole(role: UserRole): AppSection[] {
  return ROLE_ALLOWED_SECTIONS[role];
}

export function getDefaultRouteForRole(role: UserRole): string {
  const first = ROLE_ALLOWED_SECTIONS[role][0] ?? "dashboard";
  return SECTION_PATHS[first];
}

export function isPathAllowedForRole(
  pathname: string,
  role: UserRole
): boolean {
  const section = resolveSectionFromPath(pathname);
  return ROLE_ALLOWED_SECTIONS[role].includes(section);
}

export interface TicketActionTarget {
  work_type: WorkType;
  office_id: number;
}

export interface RoleCapabilities {
  canManageReferences: boolean;
  canSubmitReadings: boolean;
  canImportExcel: boolean;
  canExportReports: boolean;
  canViewFinancials: boolean;
  canViewSavingsDetails: boolean;
  showExcelSection: boolean;
  canDetectAnomalies: boolean;
  canManageTickets: boolean;
  canCreateTickets: boolean;
  canSeeNotifications: boolean;
  canStartTicket: (ticket: TicketActionTarget) => boolean;
  canCompleteTicket: (ticket: TicketActionTarget) => boolean;
  canApproveAnomalyTicket: (officeId: number) => boolean;
  canIssueRsoPenalty: (officeId: number) => boolean;
  canEditOffice: (officeId: number) => boolean;
}

interface AuthContextValue {
  users: DemoUserRead[];
  currentUser: DemoUserRead | null;
  loading: boolean;
  selectUserByRole: (role: UserRole) => void;
  capabilities: RoleCapabilities;
  allowedSections: AppSection[];
  defaultRoute: string;
  isPathAllowed: (pathname: string) => boolean;
  pendingApprovals: MaintenanceTicketRead[];
  refreshPendingApprovals: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function computeCapabilities(user: DemoUserRead | null): RoleCapabilities {
  if (!user) {
    return {
      canManageReferences: true,
      canSubmitReadings: true,
      canImportExcel: true,
      canExportReports: true,
      canViewFinancials: true,
      canViewSavingsDetails: true,
      showExcelSection: true,
      canDetectAnomalies: true,
      canManageTickets: true,
      canCreateTickets: true,
      canSeeNotifications: true,
      canStartTicket: () => true,
      canCompleteTicket: () => true,
      canApproveAnomalyTicket: () => true,
      canIssueRsoPenalty: () => false,
      canEditOffice: () => true,
    };
  }

  const role = user.role;
  const isOwnOffice = (officeId: number): boolean =>
    user.office_id === null || user.office_id === officeId;

  return {
    canManageReferences: role === "admin",
    canSubmitReadings:
      role === "office_staff" || role === "office_head" || role === "admin",
    canImportExcel: role === "office_head" || role === "admin",
    canExportReports:
      role === "regional_manager" ||
      role === "admin" ||
      role === "office_head",
    canViewFinancials: role !== "office_staff",
    canViewSavingsDetails:
      role === "regional_manager" || role === "admin" || role === "office_head",
    showExcelSection: role !== "office_staff",
    canDetectAnomalies:
      role === "maintenance_service" ||
      role === "regional_manager" ||
      role === "admin",
    canManageTickets:
      role === "maintenance_service" ||
      role === "regional_manager" ||
      role === "admin",
    canCreateTickets:
      role === "office_staff" ||
      role === "office_head" ||
      role === "maintenance_service" ||
      role === "regional_manager" ||
      role === "admin",
    canSeeNotifications: role === "office_head" || role === "admin",
    canStartTicket: (ticket: TicketActionTarget) => {
      if (
        role === "admin" ||
        role === "maintenance_service" ||
        role === "office_staff"
      ) {
        return true;
      }
      if (ticket.work_type === "cleaning" && role === "office_head") {
        return isOwnOffice(ticket.office_id);
      }
      return false;
    },
    canCompleteTicket: (ticket: TicketActionTarget) => {
      if (
        role === "admin" ||
        role === "maintenance_service" ||
        role === "office_staff"
      ) {
        return true;
      }
      if (role === "office_head") return isOwnOffice(ticket.office_id);
      return false;
    },
    canApproveAnomalyTicket: (officeId: number) => {
      if (role === "admin") return true;
      if (role === "office_head") return isOwnOffice(officeId);
      return false;
    },
    // Strictly ONLY office_head can issue RSO penalty claims for their own office (NOT regional_manager)
    canIssueRsoPenalty: (officeId: number) => {
      if (role === "office_head") return isOwnOffice(officeId);
      return false;
    },
    canEditOffice: (officeId: number) => {
      if (role === "admin" || role === "regional_manager") return true;
      if (role === "office_head") return isOwnOffice(officeId);
      return false;
    },
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<DemoUserRead[]>([]);
  const [currentUser, setCurrentUser] = useState<DemoUserRead | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingApprovals, setPendingApprovals] = useState<
    MaintenanceTicketRead[]
  >([]);
  const toast = useToast();

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      try {
        const res = await getDemoUsers(controller.signal);
        if (!active) return;
        setUsers(res.items);

        const savedRole = window.localStorage.getItem(STORAGE_KEY);
        const matched =
          res.items.find((u) => u.role === savedRole) ??
          res.items.find((u) => u.role === "admin") ??
          res.items.find((u) => u.role === "regional_manager") ??
          res.items[0] ??
          null;
        setCurrentUser(matched);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!active) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Не удалось загрузить список демо-ролей";
        toast.error("Ошибка загрузки профилей", msg);
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [toast]);

  const refreshPendingApprovals = useCallback(async () => {
    if (
      !currentUser ||
      (currentUser.role !== "office_head" && currentUser.role !== "admin")
    ) {
      setPendingApprovals([]);
      return;
    }
    try {
      const items = await getTickets({
        status: "pending_approval",
        office_id:
          currentUser.role === "office_head"
            ? currentUser.office_id
            : undefined,
      });
      setPendingApprovals(items);
    } catch {
      // Non-blocking notification fetch
    }
  }, [currentUser]);

  useEffect(() => {
    void refreshPendingApprovals();
  }, [refreshPendingApprovals]);

  const selectUserByRole = useCallback(
    (role: UserRole) => {
      const next = users.find((u) => u.role === role);
      if (!next) return;
      setCurrentUser(next);
      window.localStorage.setItem(STORAGE_KEY, role);
      toast.info(
        `Активная роль: ${next.role_label}`,
        `${next.full_name} · ${next.position}`
      );
    },
    [users, toast]
  );

  const capabilities = useMemo(
    () => computeCapabilities(currentUser),
    [currentUser]
  );

  const allowedSections = useMemo<AppSection[]>(
    () =>
      currentUser
        ? getAllowedSectionsForRole(currentUser.role)
        : ["dashboard", "offices", "readings", "tickets", "references"],
    [currentUser]
  );

  const defaultRoute = useMemo<string>(
    () => (currentUser ? getDefaultRouteForRole(currentUser.role) : "/"),
    [currentUser]
  );

  const isPathAllowed = useCallback(
    (pathname: string) =>
      currentUser ? isPathAllowedForRole(pathname, currentUser.role) : true,
    [currentUser]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      users,
      currentUser,
      loading,
      selectUserByRole,
      capabilities,
      allowedSections,
      defaultRoute,
      isPathAllowed,
      pendingApprovals,
      refreshPendingApprovals,
    }),
    [
      users,
      currentUser,
      loading,
      selectUserByRole,
      capabilities,
      allowedSections,
      defaultRoute,
      isPathAllowed,
      pendingApprovals,
      refreshPendingApprovals,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
