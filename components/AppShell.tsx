
"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { clsx } from "clsx";
import {
  LayoutDashboard,
  ClipboardList,
  Factory,
  ShieldCheck,
  Warehouse,
  LogOut,
  Menu,
  X,
  Boxes,
  BarChart3,
  Route,
  ScanLine,
  type LucideIcon,
} from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import type { Locale, TranslationKey } from "@/lib/i18n";
import { Spinner } from "@/components/ui";

export type UserRole =
  | "DIRECTOR"
  | "MANAGER"
  | "TECHNOLOGIST"
  | "OPERATOR"
  | "QC"
  | "WAREHOUSE"
  | "ADMIN";

export interface CurrentUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
}

interface UserCtx {
  user: CurrentUser | null;
  loading: boolean;
}

const Ctx = createContext<UserCtx | null>(null);

export function useCurrentUser(): UserCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCurrentUser must be used within <AppShell>");
  return ctx;
}

interface NavItem {
  href: string;
  labelKey: TranslationKey;
  icon: LucideIcon;
  roles: UserRole[] | "all";
}

const DEMO_ROLES: UserRole[] = [
  "DIRECTOR",
  "MANAGER",
  "TECHNOLOGIST",
  "OPERATOR",
  "QC",
  "WAREHOUSE",
  "ADMIN",
];

const NAV: NavItem[] = [
  { href: "/dashboard", labelKey: "nav.dashboard", icon: LayoutDashboard, roles: DEMO_ROLES },
  { href: "/orders", labelKey: "nav.orders", icon: ClipboardList, roles: DEMO_ROLES },
  { href: "/production", labelKey: "nav.production", icon: Factory, roles: DEMO_ROLES },
  { href: "/order-card", labelKey: "nav.orderCard", icon: ScanLine, roles: DEMO_ROLES },
  { href: "/stock", labelKey: "nav.warehouse", icon: Warehouse, roles: DEMO_ROLES },
  { href: "/nesting", labelKey: "nav.nesting", icon: Boxes, roles: DEMO_ROLES },
  { href: "/qc", labelKey: "nav.qc", icon: ShieldCheck, roles: DEMO_ROLES },
  { href: "/analytics", labelKey: "nav.analytics", icon: BarChart3, roles: DEMO_ROLES },
];

function visibleNav(role: UserRole | null): NavItem[] {
  if (!role) return [];
  return NAV.filter((n) => n.roles === "all" || n.roles.includes(role));
}

export function AppShell({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const router = useRouter();

  if (!loaded && typeof window !== "undefined") {
    setLoaded(true);
    apiGet<{ user: CurrentUser }>("/auth/me")
      .then((res) => {
        setUser(res.user);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
        router.replace("/login");
      });
  }

  const value = useMemo<UserCtx>(() => ({ user, loading }), [user, loading]);

  return (
    <Ctx.Provider value={value}>
      <div className="min-h-dvh bg-surface-muted">
        {mobileOpen && (
          <div
            className="fixed inset-0 z-30 bg-brand-navy/40 lg:hidden"
            onClick={() => setMobileOpen(false)}
          />
        )}

        <Sidebar
          user={user}
          mobileOpen={mobileOpen}
          onClose={() => setMobileOpen(false)}
        />

        <div className="lg:pl-64">
          <TopBar user={user} loading={loading} onMenu={() => setMobileOpen(true)} />
          <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            {loading ? (
              <div className="flex items-center justify-center py-24">
                <Spinner size={28} />
              </div>
            ) : (
              children
            )}
          </main>
        </div>
      </div>
    </Ctx.Provider>
  );
}

function Sidebar({
  user,
  mobileOpen,
  onClose,
}: {
  user: CurrentUser | null;
  mobileOpen: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const { t } = useLocale();
  const items = visibleNav(user?.role ?? null);

  return (
    <aside
      className={clsx(
        "fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-brand-navy text-white transition-transform lg:translate-x-0",
        mobileOpen ? "translate-x-0" : "-translate-x-full",
      )}
    >
      <div className="flex h-16 items-center justify-between px-5">
        <Link href="/dashboard" className="flex items-center gap-2" onClick={onClose}>
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-brand-accent text-sm font-bold text-white">
            P
          </span>
          <span className="text-base font-semibold tracking-tight">PROCASTING MES</span>
        </Link>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 lg:hidden"
        >
          <X size={18} />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {items.map((item) => {
          const active =
            pathname === item.href ||
            (item.href !== "/orders" && pathname.startsWith(`${item.href}/`));
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              className={clsx(
                "flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                active
                  ? "bg-brand-accent text-white"
                  : "text-white/75 hover:bg-white/10 hover:text-white",
              )}
            >
              <Icon size={20} />
              {t(item.labelKey)}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

function TopBar({
  user,
  loading,
  onMenu,
}: {
  user: CurrentUser | null;
  loading: boolean;
  onMenu: () => void;
}) {
  const { t } = useLocale();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  function handleLogout() {
    setLoggingOut(true);
    apiPost("/auth/logout")
      .then(() => router.replace("/login"))
      .catch(() => router.replace("/login"));
  }

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onMenu}
        aria-label={t("shell.menu")}
        className="flex h-10 w-10 items-center justify-center rounded-lg text-brand-navy hover:bg-slate-100 lg:hidden"
      >
        <Menu size={20} />
      </button>

      <div className="flex flex-1 items-center gap-2">
        <div className="hidden items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-brand-slate md:flex">
          <Route size={14} />
          Демо: прослеживаемость изделия от заказа до отгрузки
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 sm:gap-4">
        <LocaleSwitcher />

        <div className="hidden text-right sm:block">
          {loading ? (
            <span className="text-sm text-brand-slate">{t("shell.loadingUser")}</span>
          ) : user ? (
            <>
              <p className="text-sm font-medium leading-tight text-brand-navy">
                {user.fullName}
              </p>
              <p className="text-xs leading-tight text-brand-slate">
                {t(`role.${user.role}` as TranslationKey)}
              </p>
            </>
          ) : null}
        </div>

        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-medium text-brand-slate hover:bg-slate-100 disabled:opacity-60"
        >
          {loggingOut ? <Spinner size={16} /> : <LogOut size={18} />}
          <span className="hidden sm:inline">{t("shell.logout")}</span>
        </button>
      </div>
    </header>
  );
}

function LocaleSwitcher() {
  const { locale, setLocale, locales } = useLocale();
  return (
    <div className="flex items-center rounded-lg border border-slate-200 p-0.5">
      {locales.map((l: Locale) => (
        <button
          key={l}
          type="button"
          onClick={() => setLocale(l)}
          className={clsx(
            "min-h-[32px] rounded-md px-2 text-xs font-semibold uppercase transition-colors",
            locale === l
              ? "bg-brand-navy text-white"
              : "text-brand-slate hover:bg-slate-100",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
