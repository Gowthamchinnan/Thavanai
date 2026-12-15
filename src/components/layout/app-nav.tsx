"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  ReceiptIndianRupee,
  Settings,
  TriangleAlert,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandLogo } from "@/components/shared/brand-logo";
import { logoutAction } from "@/app/actions/auth";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "@/lib/constants";

const ICONS = {
  LayoutDashboard,
  Users,
  Wallet,
  Landmark,
  CalendarClock,
  TriangleAlert,
  CalendarDays,
  ReceiptIndianRupee,
  FileSpreadsheet,
  Settings,
} as const;

const GROUPS = [
  { label: "Overview", hrefs: ["/dashboard"] },
  { label: "Portfolio", hrefs: ["/customers", "/loans", "/fund-partners"] },
  { label: "Collections", hrefs: ["/collections", "/collections/today", "/collections/overdue", "/collections/upcoming", "/payments"] },
  { label: "Insights", hrefs: ["/reports", "/settings"] },
];

function NavIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = ICONS[icon as keyof typeof ICONS] ?? Wallet;
  return <Icon className={cn("h-4 w-4 shrink-0", className)} />;
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  if (href === "/customers") return pathname === "/customers" || (pathname.startsWith("/customers/") && pathname !== "/customers/new");
  if (href === "/loans") return pathname === "/loans" || pathname.startsWith("/loans/");
  if (href === "/fund-partners") return pathname === "/fund-partners" || pathname.startsWith("/fund-partners/");
  if (href === "/settings") return pathname === "/settings" || pathname.startsWith("/settings/");
  return pathname === href;
}

function RailLinks({ collapsed, enableFundPartners }: { collapsed: boolean; enableFundPartners: boolean }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden py-3" aria-label="Workspace navigation">
      {GROUPS.map((group) => {
        const items = NAV_ITEMS.filter(
          (item) => group.hrefs.includes(item.href) && (item.href !== "/fund-partners" || enableFundPartners),
        );
        if (!items.length) return null;
        return (
          <div key={group.label}>
            {!collapsed ? (
              <p className="px-5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8EB69B]/80">
                {group.label}
              </p>
            ) : (
              <div className="mx-4 mb-1.5 border-t border-white/10" aria-hidden="true" />
            )}
            <div className={cn("space-y-1", collapsed ? "px-2" : "pl-3 pr-0")}>
              {items.map((item) => {
                const active = isActive(pathname, item.href);

                if (collapsed) {
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={item.label}
                      aria-label={item.label}
                      className={cn(
                        "group relative mx-auto flex h-11 w-11 items-center justify-center rounded-full transition-colors duration-150",
                        active
                          ? "bg-[#F6FBF7] text-[#051F20] shadow-sm dark:bg-[#051F20] dark:text-[#DAF1DE]"
                          : "bg-white/10 text-[#DAF1DE]/90 hover:bg-white/20 hover:text-white",
                      )}
                    >
                      <NavIcon icon={item.icon} />
                    </Link>
                  );
                }

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 py-1.5 text-sm transition-colors duration-150",
                      active
                        ? "fluid-tab-active ml-0 mr-0 rounded-l-full bg-[#F6FBF7] pl-2.5 pr-4 font-semibold text-[#051F20] dark:bg-[#051F20] dark:text-[#DAF1DE]"
                        : "mr-3 rounded-l-full pl-2.5 pr-3 font-medium text-[#DAF1DE]/85 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors",
                        active
                          ? "bg-[#235347] text-white dark:bg-[#235347] dark:text-[#DAF1DE]"
                          : "bg-white/10 text-[#DAF1DE]",
                      )}
                    >
                      <NavIcon icon={item.icon} />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function DrawerLinks({
  enableFundPartners,
  onNavigate,
}: {
  enableFundPartners: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-1 flex-col gap-4 overflow-y-auto px-3 py-4">
      {GROUPS.map((group) => {
        const items = NAV_ITEMS.filter(
          (item) => group.hrefs.includes(item.href) && (item.href !== "/fund-partners" || enableFundPartners),
        );
        if (!items.length) return null;
        return (
          <div key={group.label}>
            <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4A6B5D] dark:text-[#8EB69B]">
              {group.label}
            </p>
            <div className="space-y-1">
              {items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-[#235347] font-semibold text-white dark:bg-[#235347] dark:text-[#DAF1DE]"
                        : "text-[#163832]/85 hover:bg-[#DAF1DE]/70 hover:text-[#051F20] dark:text-[#8EB69B] dark:hover:bg-[#163832] dark:hover:text-[#DAF1DE]",
                    )}
                  >
                    <NavIcon icon={item.icon} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

export function AppNav({
  admin,
  businessName,
  logoUrl,
  enableFundPartners = false,
  children,
}: {
  admin: { name: string; email: string; isDemo?: boolean };
  businessName: string;
  logoUrl?: string | null;
  enableFundPartners?: boolean;
  children?: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const pathname = usePathname();

  const dateLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date());

  const initials = admin.name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <>
      {/* Collapsible Forest Emerald Fluid-Tab Desktop Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col bg-linear-to-b from-[#235347] via-[#163832] to-[#051F20] text-[#DAF1DE] shadow-[inset_-1px_0_0_rgba(218,241,222,0.12)] transition-[width] duration-200 ease-out md:flex",
          collapsed ? "w-18" : "w-60",
        )}
      >
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-white/10",
            collapsed ? "flex-col justify-center gap-1 px-2 py-2" : "justify-between gap-2 px-4",
          )}
        >
          <div className={cn("flex min-w-0 items-center gap-2.5", collapsed && "justify-center")}>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F6FBF7] p-1 shadow-sm">
              <BrandLogo src={logoUrl} size="sm" className="h-7 w-7 rounded-lg drop-shadow-none" alt="ThaiNova Technologies logo" />
            </div>
            {!collapsed ? (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-xs font-semibold tracking-tight text-white">
                    ThaiNova Technologies
                  </p>
                  {admin.isDemo ? (
                    <span className="rounded border border-amber-400/40 bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                      DEMO
                    </span>
                  ) : null}
                </div>
                <p className="truncate text-[10px] text-[#8EB69B]">{businessName}</p>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-[#DAF1DE] transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DAF1DE]/50",
              collapsed && "h-6 w-6",
            )}
          >
            {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
          </button>
        </div>

        <RailLinks collapsed={collapsed} enableFundPartners={enableFundPartners} />

        <div className="shrink-0 border-t border-white/10 p-2.5">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <div
                title={`${admin.name} (${admin.email})`}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-xs font-semibold text-white"
              >
                {initials || "A"}
              </div>
              <form action={logoutAction}>
                <Button
                  type="submit"
                  variant="ghost"
                  size="icon"
                  title="Sign out"
                  aria-label="Sign out"
                  className="h-8 w-8 rounded-full text-[#DAF1DE]/80 hover:bg-white/15 hover:text-white"
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </form>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2.5 rounded-xl bg-white/5 px-2.5 py-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-semibold text-white">
                  {initials || "A"}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-white">{admin.name}</p>
                  <p className="truncate text-[10px] text-[#8EB69B]">{admin.email}</p>
                </div>
                <form action={logoutAction}>
                  <Button
                    type="submit"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-[#DAF1DE]/80 hover:bg-white/15 hover:text-white"
                    aria-label="Sign out"
                  >
                    <LogOut className="h-4 w-4" />
                  </Button>
                </form>
              </div>
              <p className="px-2 pt-1.5 text-[10px] text-[#8EB69B]/80">INR · Asia/Kolkata · Manual collections</p>
            </>
          )}
        </div>
      </aside>

      {/* Main Column (Top Header + Page Content) */}
      <div
        className={cn(
          "min-h-screen min-w-0 overflow-x-hidden transition-[padding-left] duration-200 ease-out",
          collapsed ? "md:pl-18" : "md:pl-60",
        )}
      >
        <header className="sticky top-0 z-20 border-b border-[#8EB69B]/35 bg-[#F6FBF7]/90 backdrop-blur-md dark:border-[#163832] dark:bg-[#051F20]/90">
          <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6 lg:h-16 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <Button
                variant="outline"
                size="icon"
                className="md:hidden"
                onClick={() => setMenuOpen(true)}
                aria-label="Open navigation menu"
              >
                <Menu className="h-4 w-4" />
              </Button>
              <div className="hidden min-w-0 items-center gap-2.5 sm:flex">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F6FBF7] p-0.5 ring-1 ring-[#8EB69B]/30 md:hidden">
                  <BrandLogo src={logoUrl} size="sm" className="h-7 w-7 rounded-md" alt={`${businessName} logo`} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-semibold">{businessName}</p>
                    {admin.isDemo ? (
                      <span className="rounded border border-amber-500/30 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        DEMO
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{dateLabel}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 sm:hidden">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F6FBF7] p-0.5 ring-1 ring-[#8EB69B]/30">
                  <BrandLogo src={logoUrl} size="sm" className="h-7 w-7 rounded-md" alt={`${businessName} logo`} />
                </div>
                <span className="truncate text-sm font-semibold">{businessName}</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <ThemeToggle />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[#DAF1DE] text-xs font-semibold text-[#051F20] outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#163832] dark:text-[#DAF1DE]"
                    aria-label="Administrator menu"
                  >
                    {initials || "A"}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel>
                    <span className="block truncate text-sm font-semibold text-foreground">{admin.name}</span>
                    <span className="block truncate text-[11px] font-normal">{admin.email}</span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/settings">
                      <Settings className="h-4 w-4" /> Settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/reports">
                      <FileSpreadsheet className="h-4 w-4" /> Reports &amp; exports
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <form action={logoutAction}>
                    <DropdownMenuItem asChild>
                      <button type="submit" className="w-full text-left text-rose-600 dark:text-rose-400">
                        <LogOut className="h-4 w-4" /> Sign out
                      </button>
                    </DropdownMenuItem>
                  </form>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        {children ? (
          <main className="mx-auto w-full max-w-7xl px-4 pb-24 pt-5 sm:px-6 sm:pt-6 lg:px-8 lg:pb-12">
            {children}
          </main>
        ) : null}
      </div>

      {/* Mobile Drawer Menu */}
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent className="max-w-sm p-0 sm:max-w-sm">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <div className="flex items-center justify-between border-b border-border py-3 pl-4 pr-14">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F6FBF7] p-0.5 ring-1 ring-[#8EB69B]/30">
                <BrandLogo src={logoUrl} size="sm" className="h-7 w-7 rounded-md" alt={`${businessName} logo`} />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{businessName}</p>
                <p className="truncate text-[11px] text-muted-foreground">ThaiNova Technologies</p>
              </div>
            </div>
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            <DrawerLinks enableFundPartners={enableFundPartners} onNavigate={() => setMenuOpen(false)} />
          </div>
          <form action={logoutAction} className="border-t border-border p-3">
            <Button type="submit" variant="outline" className="w-full justify-start">
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[#8EB69B]/35 bg-[#F6FBF7]/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-[#163832] dark:bg-[#051F20]/90 md:hidden">
        <div className="grid grid-cols-5">
          {[
            { href: "/dashboard", label: "Home", icon: LayoutDashboard },
            { href: "/customers", label: "Customers", icon: Users },
            { href: "/loans", label: "Loans", icon: Wallet },
            { href: "/collections", label: "Collect", icon: CalendarClock },
          ].map((item) => {
            const active =
              item.href === "/collections"
                ? pathname === "/collections" || pathname.startsWith("/collections/")
                : isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex touch-manipulation select-none flex-col items-center gap-1 py-2.5 text-[10px] font-medium transition-transform duration-75 active:scale-95 active:bg-muted/60",
                  active
                    ? "font-semibold text-[#235347] dark:text-[#DAF1DE]"
                    : "text-[#4A6B5D] dark:text-[#8EB69B]",
                )}
              >
                <Icon className="h-5 w-5" />
                {item.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="flex touch-manipulation select-none flex-col items-center gap-1 py-2.5 text-[10px] font-medium text-[#4A6B5D] transition-transform duration-75 active:scale-95 active:bg-muted/60 dark:text-[#8EB69B]"
          >
            <MoreHorizontal className="h-5 w-5" />
            More
          </button>
        </div>
      </nav>
    </>
  );
}
