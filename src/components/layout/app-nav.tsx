"use client";

import * as React from "react";
import Link, { useLinkStatus } from "next/link";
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
  Plus,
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
import { TamilLabelsToggle } from "@/components/layout/tamil-labels-toggle";
import { OfflineStatusBadge } from "@/components/offline/offline-status-badge";
import { NavProgress } from "@/components/layout/nav-progress";
import { BrandLogo } from "@/components/shared/brand-logo";
import { SignOutConfirmDialog, useSignOutWithOfflineGuard } from "@/components/offline/sign-out-button";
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

/**
 * 0ms pending feedback: a tiny spinner appears inside the pressed link while
 * its route loads (`useLinkStatus` is the App Router's built-in pending signal).
 */
function LinkPendingDot({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none h-3 w-3 shrink-0 rounded-full border-2 border-current border-t-transparent",
        pending ? "animate-spin opacity-90" : "opacity-0",
        className,
      )}
    />
  );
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
              <p className="px-5 pb-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-[#C7D8D5]/80 dark:text-[#C4C7C5]">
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
                        "group relative mx-auto flex h-11 w-11 items-center justify-center rounded-full transition-colors duration-150 active:scale-95",
                        active
                          ? "bg-[#F0EDE5] text-[#072422] shadow-sm dark:bg-[#131314] dark:text-[#F0EDE5]"
                          : "bg-white/10 text-[#F0EDE5]/90 hover:bg-white/20 hover:text-white",
                      )}
                    >
                      <NavIcon icon={item.icon} />
                      <LinkPendingDot className="absolute right-1 top-1 h-2.5 w-2.5" />
                    </Link>
                  );
                }

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 py-1.5 text-sm transition-colors duration-150 active:scale-[0.98]",
                      active
                        ? "fluid-tab-active ml-0 mr-0 rounded-l-full bg-[#F0EDE5] pl-2.5 pr-4 font-semibold text-[#072422] dark:bg-[#131314] dark:text-[#F0EDE5]"
                        : "mr-3 rounded-l-full pl-2.5 pr-3 font-medium text-[#F0EDE5]/85 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors",
                        active
                          ? "bg-[#004643] text-[#F0EDE5] dark:bg-[#F0EDE5] dark:text-[#131314]"
                          : "bg-white/10 text-[#F0EDE5]",
                      )}
                    >
                      <NavIcon icon={item.icon} />
                    </span>
                    <span className="truncate">{item.label}</span>
                    <LinkPendingDot className="ml-auto" />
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
            <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#465B58] dark:text-[#C4C7C5]">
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
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors active:scale-[0.98]",
                      active
                        ? "bg-[#004643] font-semibold text-[#F0EDE5] dark:bg-[#F0EDE5] dark:text-[#131314]"
                        : "text-[#072422]/85 hover:bg-[#E8E4D8] hover:text-[#072422] dark:text-[#C4C7C5] dark:hover:bg-[#282A2C] dark:hover:text-[#F0EDE5]",
                    )}
                  >
                    <NavIcon icon={item.icon} />
                    <span>{item.label}</span>
                    <LinkPendingDot className="ml-auto" />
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
  const signOut = useSignOutWithOfflineGuard();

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

  const collectActive = pathname === "/collections" || pathname.startsWith("/collections/");

  return (
    <>
      <NavProgress />
      {/* Collapsible Forest Emerald Fluid-Tab Desktop Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col bg-linear-to-b from-[#004643] via-[#003634] to-[#041E1D] text-[#F0EDE5] shadow-[inset_-1px_0_0_rgba(240,237,229,0.12)] transition-[width] duration-200 ease-out dark:from-[#1E1F20] dark:via-[#191A1B] dark:to-[#131314] md:flex",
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
            <Link
              href="/dashboard"
              aria-label="Go to dashboard"
              className="flex min-w-0 items-center gap-2.5 rounded-xl transition-opacity hover:opacity-85"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F0EDE5] p-1 shadow-sm">
                <BrandLogo src={logoUrl} size="sm" className="h-7 w-7 rounded-lg drop-shadow-none" alt="ThaiNova Technologies logo" />
              </div>
              {!collapsed ? (
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold tracking-tight text-white">
                    ThaiNova Technologies
                  </p>
                  <p className="truncate text-xs text-[#C7D8D5] dark:text-[#C4C7C5]">{businessName}</p>
                </div>
              ) : null}
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-[#F0EDE5] transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0EDE5]/50",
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
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={signOut.signingOut}
                onClick={signOut.requestSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="h-8 w-8 rounded-full text-[#F0EDE5]/80 hover:bg-white/15 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2.5 rounded-xl bg-white/5 px-2.5 py-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-semibold text-white">
                  {initials || "A"}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-white">{admin.name}</p>
                  <p className="truncate text-xs text-[#C7D8D5] dark:text-[#C4C7C5]">{admin.email}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={signOut.signingOut}
                  onClick={signOut.requestSignOut}
                  className="h-8 w-8 text-[#F0EDE5]/80 hover:bg-white/15 hover:text-white"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* Main Column (Top Header + Page Content) */}
      <div
        className={cn(
          "min-h-dvh min-w-0 overflow-x-hidden transition-[padding-left] duration-200 ease-out",
          collapsed ? "md:pl-18" : "md:pl-60",
        )}
      >
        <header className="sticky top-0 z-20 border-b border-[#D5CFC2] bg-[#F0EDE5]/90 pt-[env(safe-area-inset-top)] backdrop-blur-md dark:border-[#333537] dark:bg-[#131314]/90">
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
              <Link href="/dashboard" aria-label="Go to dashboard" className="hidden min-w-0 items-center gap-2.5 rounded-lg transition-opacity hover:opacity-85 sm:flex">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FAF8F4] p-0.5 ring-1 ring-[#D5CFC2] md:hidden">
                  <BrandLogo src={logoUrl} size="sm" className="h-7 w-7 rounded-md" alt={`${businessName} logo`} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-semibold">{businessName}</p>
                    {admin.isDemo ? (
                      <span className="rounded border border-amber-500/30 bg-amber-500/20 px-1.5 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                        DEMO
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{dateLabel}</p>
                </div>
              </Link>
              <Link href="/dashboard" aria-label="Go to dashboard" className="flex items-center gap-2 rounded-lg transition-opacity hover:opacity-85 sm:hidden">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FAF8F4] p-0.5 ring-1 ring-[#D5CFC2]">
                  <BrandLogo src={logoUrl} size="sm" className="h-7 w-7 rounded-md" alt={`${businessName} logo`} />
                </div>
                <span className="truncate text-sm font-semibold">{businessName}</span>
              </Link>
            </div>

            <div className="flex items-center gap-1.5">
              <OfflineStatusBadge />
              {admin.isDemo ? <TamilLabelsToggle /> : null}
              <ThemeToggle />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[#D6E4E1] text-xs font-semibold text-[#072422] outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#282A2C] dark:text-[#F0EDE5]"
                    aria-label="Administrator menu"
                  >
                    {initials || "A"}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel>
                    <span className="block truncate text-sm font-semibold text-foreground">{admin.name}</span>
                    <span className="block truncate text-xs font-normal">{admin.email}</span>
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
                  <DropdownMenuItem
                    disabled={signOut.signingOut}
                    onSelect={() => signOut.requestSignOut()}
                    className="text-rose-600 focus:text-rose-600 dark:text-rose-400"
                  >
                    <LogOut className="h-4 w-4" /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        {children ? (
          <main className="mx-auto w-full max-w-7xl px-4 pb-28 pt-5 sm:px-6 sm:pt-6 lg:px-8 lg:pb-12">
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
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FAF8F4] p-0.5 ring-1 ring-[#D5CFC2]">
                <BrandLogo src={logoUrl} size="sm" className="h-7 w-7 rounded-md" alt={`${businessName} logo`} />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{businessName}</p>
                <p className="truncate text-xs text-muted-foreground">ThaiNova Technologies</p>
              </div>
            </div>
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            <DrawerLinks enableFundPartners={enableFundPartners} onNavigate={() => setMenuOpen(false)} />
          </div>
          <div className="border-t border-border p-3">
            <Button
              type="button"
              variant="outline"
              disabled={signOut.signingOut}
              onClick={() => {
                setMenuOpen(false);
                signOut.requestSignOut();
              }}
              className="w-full justify-start"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <SignOutConfirmDialog {...signOut.dialogProps} />

      {/* #03 Floating (Detached) Mobile Bottom Navigation Bar */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
        <nav
          aria-label="Mobile bottom navigation"
          className="pointer-events-auto mx-auto grid max-w-md grid-cols-5 items-center rounded-full border border-[#D5CFC2] bg-[#FAF8F4]/95 px-2 py-1.5 shadow-[0_10px_30px_-6px_rgba(0,70,67,0.18)] backdrop-blur-md dark:border-[#333537] dark:bg-[#1E1F20]/95 dark:shadow-[0_12px_32px_-6px_rgba(0,0,0,0.8)]"
        >
          {[
            { href: "/dashboard", label: "Home", icon: LayoutDashboard },
            { href: "/customers", label: "Customers", icon: Users },
          ].map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "relative flex min-h-11 touch-manipulation select-none flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-xs transition-colors duration-150 active:scale-95",
                  active
                    ? "font-semibold text-[#004643] dark:text-[#F0EDE5]"
                    : "font-medium text-[#465B58] hover:text-[#072422] dark:text-[#C4C7C5] dark:hover:text-[#F0EDE5]",
                )}
              >
                <Icon className={cn("h-5 w-5", active && "stroke-[2.25]")} />
                <span className="truncate">{item.label}</span>
                <LinkPendingDot className="absolute right-2 top-1 h-2.5 w-2.5" />
              </Link>
            );
          })}

          {/* Center Primary Action (Collect) */}
          <Link
            href="/collections"
            aria-label="Collect"
            className="relative flex min-h-11 touch-manipulation select-none flex-col items-center justify-center gap-0.5 px-1 py-0.5 text-xs active:scale-95"
          >
            <span
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-full shadow-md transition-colors duration-150",
                collectActive
                  ? "bg-[#004643] text-[#F0EDE5] ring-2 ring-[#004643]/40 dark:bg-[#F0EDE5] dark:text-[#131314] dark:ring-[#F0EDE5]/50"
                  : "bg-[#004643] text-[#F0EDE5] hover:bg-[#003634] dark:bg-[#F0EDE5] dark:text-[#131314] dark:hover:bg-[#E4E0D5]",
              )}
            >
              <Plus className="h-5 w-5 stroke-[2.5]" />
            </span>
            <span
              className={cn(
                "truncate",
                collectActive
                  ? "font-semibold text-[#004643] dark:text-[#F0EDE5]"
                  : "font-medium text-[#465B58] dark:text-[#C4C7C5]",
              )}
            >
              Collect
            </span>
            <LinkPendingDot className="absolute right-2 top-1 h-2.5 w-2.5" />
          </Link>

          <Link
            href="/loans"
            className={cn(
              "relative flex min-h-11 touch-manipulation select-none flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-xs transition-colors duration-150 active:scale-95",
              isActive(pathname, "/loans")
                ? "font-semibold text-[#004643] dark:text-[#F0EDE5]"
                : "font-medium text-[#465B58] hover:text-[#072422] dark:text-[#C4C7C5] dark:hover:text-[#F0EDE5]",
            )}
          >
            <Wallet className={cn("h-5 w-5", isActive(pathname, "/loans") && "stroke-[2.25]")} />
            <span className="truncate">Loans</span>
            <LinkPendingDot className="absolute right-2 top-1 h-2.5 w-2.5" />
          </Link>

          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="flex min-h-11 touch-manipulation select-none flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-xs font-medium text-[#465B58] transition-colors duration-150 hover:text-[#072422] active:scale-95 dark:text-[#C4C7C5] dark:hover:text-[#F0EDE5]"
          >
            <MoreHorizontal className="h-5 w-5" />
            <span className="truncate">More</span>
          </button>
        </nav>
      </div>
    </>
  );
}