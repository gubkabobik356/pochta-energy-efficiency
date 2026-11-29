import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  Camera,
  Check,
  ChevronDown,
  Gavel,
  LayoutDashboard,
  MapPin,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle2,
  Wrench,
  X,
  Zap,
} from "lucide-react";

import {
  type AppSection,
  getDefaultRouteForRole,
  isPathAllowedForRole,
  useAuth,
} from "../context/AuthContext";
import { Link, useRouter } from "../router";
import type { UserRole } from "../types/common";
import { formatRub } from "../utils/format";

interface NavItemConfig {
  section: AppSection;
  path: string;
  label: string;
  icon: typeof LayoutDashboard;
  match: (pathname: string) => boolean;
}

const ROLE_COLORS: Record<UserRole, string> = {
  office_staff: "bg-sky-50 text-sky-700 ring-sky-200",
  office_head: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  maintenance_service: "bg-amber-50 text-amber-800 ring-amber-200",
  regional_manager: "bg-pochta-light text-pochta-blue ring-pochta-blue/25",
  admin: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

function buildNavItem(section: AppSection, role?: UserRole): NavItemConfig {
  switch (section) {
    case "dashboard":
      return {
        section,
        path: "/",
        label: "Аналитика",
        icon: LayoutDashboard,
        match: (p) => p === "/" || p === "",
      };
    case "map":
      return {
        section,
        path: "/map",
        label: "На карте",
        icon: MapPin,
        match: (p) => p === "/map" || p.startsWith("/map/"),
      };
    case "offices":
      return {
        section,
        path: "/offices",
        label: "Реестр ОПС",
        icon: Building2,
        match: (p) => p === "/offices" || p.startsWith("/offices/"),
      };
    case "readings":
      return {
        section,
        path: "/readings",
        label:
          role === "office_staff"
            ? "Учёт показаний (OCR)"
            : "Учёт показаний",
        icon: Camera,
        match: (p) => p.startsWith("/readings"),
      };
    case "tickets":
      return {
        section,
        path: "/tickets",
        label:
          role === "maintenance_service" ||
          role === "regional_manager" ||
          role === "admin"
            ? "График работ и ТО"
            : "График работ",
        icon: Wrench,
        match: (p) => p.startsWith("/tickets"),
      };
    case "references":
      return {
        section,
        path: "/references",
        label: "Справочники",
        icon: SlidersHorizontal,
        match: (p) => p.startsWith("/references"),
      };
  }
}

export function Layout({ children }: { children: ReactNode }) {
  const { pathname, navigate } = useRouter();
  const {
    users,
    currentUser,
    loading,
    selectUserByRole,
    capabilities,
    allowedSections,
    defaultRoute,
    pendingApprovals,
  } = useAuth();
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setRoleMenuOpen(false);
      }
      if (
        notifRef.current &&
        !notifRef.current.contains(event.target as Node)
      ) {
        setNotifMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setNotifMenuOpen(false);
  }, [pathname]);

  const hasHeatingRsoAlert = useMemo(() => {
    if (currentUser?.role !== "office_head") return false;
    return pendingApprovals.some((t) => {
      const txt = `${t.title} ${t.description}`.toLowerCase();
      return (
        txt.includes("[heating]") ||
        txt.includes("итп") ||
        txt.includes("перетоп") ||
        txt.includes("отоплен") ||
        txt.includes("теплов")
      );
    });
  }, [currentUser?.role, pendingApprovals]);

  const totalNotifCount = pendingApprovals.length + (hasHeatingRsoAlert ? 1 : 0);

  const navItems = useMemo(
    () =>
      allowedSections.map((section) =>
        buildNavItem(section, currentUser?.role)
      ),
    [allowedSections, currentUser?.role]
  );

  const handleRoleSwitch = (role: UserRole) => {
    selectUserByRole(role);
    setRoleMenuOpen(false);
    if (!isPathAllowedForRole(pathname, role)) {
      navigate(getDefaultRouteForRole(role), { replace: true });
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* Top Brand Accent Bar */}
      <div className="h-1 w-full bg-gradient-to-r from-pochta-dark via-pochta-blue to-pochta-sky" />

      {/* Main Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Left: Brand + Role-Filtered Navigation */}
          <div className="flex min-w-0 items-center gap-5">
            <Link
              to={defaultRoute}
              className="group flex shrink-0 items-center gap-3"
            >
              <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-pochta-blue to-pochta-dark text-white shadow-md shadow-pochta-blue/25 transition-transform group-hover:scale-105">
                <Zap className="h-5 w-5" />
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-pochta-sky" />
              </div>
              <div className="leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="text-lg font-extrabold tracking-tight text-pochta-dark">
                    Почта<span className="text-pochta-blue">Энерго</span>
                  </span>
                </div>
                <p className="hidden text-[11px] font-medium text-slate-500 sm:block">
                  Система энергоменеджмента ИСО 50001
                </p>
              </div>
            </Link>

            <nav
              aria-label="Основная навигация"
              className="hidden items-center gap-1 lg:flex"
            >
              {navItems.map((item) => {
                const active = item.match(pathname);
                const Icon = item.icon;
                const showPendingBadge =
                  item.section === "tickets" &&
                  capabilities.canSeeNotifications &&
                  pendingApprovals.length > 0;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                      active
                        ? "bg-pochta-blue text-white shadow-sm shadow-pochta-blue/25"
                        : "text-slate-600 hover:bg-pochta-lighter hover:text-pochta-blue"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                    {showPendingBadge && (
                      <span
                        className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold ${
                          active
                            ? "bg-white text-orange-600"
                            : "bg-orange-500 text-white"
                        }`}
                      >
                        {pendingApprovals.length}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right: Notification Bell + RBAC Demo Role Switcher + Mobile Toggle */}
          <div className="flex items-center gap-2">
            {/* Human-in-the-Loop Notification Bell (office_head & admin) */}
            {capabilities.canSeeNotifications && (
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifMenuOpen((prev) => !prev)}
                  className={`relative inline-flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                    totalNotifCount > 0
                      ? "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100"
                      : "border-slate-200 bg-slate-50/80 text-slate-600 hover:bg-white hover:text-pochta-blue"
                  }`}
                  aria-label={`Уведомления (${totalNotifCount})`}
                >
                  <Bell className="h-4 w-4" />
                  {totalNotifCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold text-white ring-2 ring-white">
                      {totalNotifCount}
                    </span>
                  )}
                </button>

                {notifMenuOpen && (
                  <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl ring-1 ring-black/5 sm:w-96">
                    <div className="flex items-center justify-between border-b border-slate-100 bg-orange-50/80 px-4 py-3">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-orange-900">
                          Уведомления и согласования
                        </p>
                        <p className="mt-0.5 text-[11px] text-orange-800">
                          Аномалии, требующие решения начальника ОПС
                        </p>
                      </div>
                      <span className="rounded-full bg-orange-600 px-2 py-0.5 text-xs font-extrabold text-white">
                        {totalNotifCount}
                      </span>
                    </div>

                    {hasHeatingRsoAlert && (
                      <button
                        type="button"
                        onClick={() => {
                          setNotifMenuOpen(false);
                          navigate("/?open_rso=1");
                        }}
                        className="flex w-full items-start gap-3 border-b border-rose-200 bg-rose-50/80 px-4 py-3 text-left transition hover:bg-rose-100/70"
                      >
                        <Gavel className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                        <div className="min-w-0 flex-1">
                          <span className="inline-block rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                            Основание для штрафа РСО
                          </span>
                          <p className="mt-1 text-xs font-bold text-rose-950">
                            Отклонение графика отопления в ОПС{" "}
                            {currentUser?.office_postal_code ?? ""}
                          </p>
                          <p className="mt-0.5 text-[11px] text-rose-800">
                            Нажмите, чтобы проверить замеры подачи/обратки и
                            оформить претензию РСО
                          </p>
                        </div>
                        <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-rose-500" />
                      </button>
                    )}

                    {pendingApprovals.length === 0 && !hasHeatingRsoAlert ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        Нет заявок, ожидающих согласования.
                      </div>
                    ) : (
                      <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                        {pendingApprovals.map((ticket) => (
                          <button
                            key={ticket.id}
                            type="button"
                            onClick={() => {
                              setNotifMenuOpen(false);
                              navigate("/tickets?status=pending_approval");
                            }}
                            className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-orange-50/50"
                          >
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-xs font-bold text-slate-900">
                                {ticket.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                Заявка #{ticket.id}
                                {ticket.estimated_savings_rub > 0
                                  ? ` · Экономия ${formatRub(
                                      ticket.estimated_savings_rub
                                    )}/год`
                                  : ""}
                              </p>
                            </div>
                            <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5">
                      <Link
                        to="/tickets?status=pending_approval"
                        onClick={() => setNotifMenuOpen(false)}
                        className="flex items-center justify-center gap-1.5 text-xs font-bold text-pochta-blue hover:text-pochta-dark"
                      >
                        Открыть все заявки на согласовании
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Demo Role Switcher */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setRoleMenuOpen((prev) => !prev)}
                disabled={loading || users.length === 0}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-left transition hover:border-pochta-blue/40 hover:bg-white focus:outline-none focus:ring-2 focus:ring-pochta-blue/25"
                aria-expanded={roleMenuOpen}
                aria-haspopup="listbox"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-pochta-light text-pochta-blue">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="hidden min-w-0 sm:block">
                  <div className="flex items-center gap-1.5">
                    <span className="max-w-[175px] truncate text-xs font-bold text-slate-900">
                      {currentUser ? currentUser.role_label : "Загрузка ролей..."}
                    </span>
                  </div>
                  <p className="max-w-[190px] truncate text-[11px] text-slate-500">
                    {currentUser
                      ? `${currentUser.full_name}${
                          currentUser.office_postal_code
                            ? ` · ОПС ${currentUser.office_postal_code}`
                            : ""
                        }`
                      : "Переключатель демо-роли"}
                  </p>
                </div>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 transition-transform ${
                    roleMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {roleMenuOpen && (
                <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl ring-1 ring-black/5">
                  <div className="border-b border-slate-100 bg-pochta-lighter/70 px-4 py-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-pochta-dark">
                      Демо-переключатель ролей (RBAC)
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Меню и доступные разделы подстраиваются под роль
                    </p>
                  </div>

                  <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto p-1.5">
                    {users.map((user) => {
                      const selected = currentUser?.id === user.id;
                      return (
                        <button
                          key={user.id}
                          type="button"
                          onClick={() => handleRoleSwitch(user.role)}
                          className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                            selected ? "bg-pochta-light/80" : "hover:bg-slate-50"
                          }`}
                        >
                          <UserCircle2
                            className={`mt-0.5 h-5 w-5 shrink-0 ${
                              selected ? "text-pochta-blue" : "text-slate-400"
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${
                                  ROLE_COLORS[user.role]
                                }`}
                              >
                                {user.role_label}
                              </span>
                              {selected && (
                                <Check className="h-4 w-4 shrink-0 text-pochta-blue" />
                              )}
                            </div>
                            <p className="mt-1 truncate text-xs font-semibold text-slate-900">
                              {user.full_name}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {user.position}
                              {user.office_postal_code
                                ? ` · ОПС ${user.office_postal_code}`
                                : ""}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 lg:hidden"
              aria-label="Открыть меню навигации"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Tablet/Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden">
            <nav className="grid gap-1 sm:grid-cols-2">
              {navItems.map((item) => {
                const active = item.match(pathname);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                      active
                        ? "bg-pochta-blue text-white"
                        : "text-slate-700 hover:bg-pochta-lighter hover:text-pochta-blue"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:py-7">
        {children}
      </main>

      {/* Compact Brand Footer */}
      <footer className="mt-auto border-t border-slate-200/80 bg-white/80">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-slate-500 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-pochta-dark">ПочтаЭнерго</span>
            <span>·</span>
            <span>Учёт энергоресурсов и энергоменеджмент по 261-ФЗ и ИСО 50001</span>
          </div>
          {currentUser && (
            <div className="flex items-center gap-1.5">
              <span>Профиль:</span>
              <span className="font-semibold text-slate-700">
                {currentUser.role_label}
              </span>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}
