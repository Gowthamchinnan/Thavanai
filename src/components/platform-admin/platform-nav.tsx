"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  Eye,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/app/actions/auth";
import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/constants";

export function PlatformNav({
  admin,
  latestClientId,
}: {
  admin: { name: string; email: string };
  latestClientId: string | null;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const clientDetailsHref = latestClientId
    ? `/platform-admin/clients/${latestClientId}`
    : "/platform-admin/clients";

  const navItems = [
    { href: "/platform-admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
    { href: "/platform-admin/clients", label: "Clients", icon: Building2, exact: true },
    { href: "/platform-admin/clients/new", label: "Create Client", icon: PlusCircle, exact: true },
    {
      href: clientDetailsHref,
      label: "Client Details",
      icon: Eye,
      matchPrefix: "/platform-admin/clients/",
      excludePath: "/platform-admin/clients/new",
    },
    { href: "/platform-admin/settings", label: "Platform Settings", icon: Settings, exact: true },
  ];

  const isActive = (item: (typeof navItems)[number]) => {
    if (item.exact) return pathname === item.href;
    if (item.matchPrefix) {
      if (item.excludePath && pathname === item.excludePath) return false;
      return pathname.startsWith(item.matchPrefix);
    }
    return pathname === item.href;
  };

  const navList = (
    <nav className="flex flex-1 flex-col gap-1 px-3 py-4" aria-label="Platform Admin Navigation">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = isActive(item);
        return (
          <Link
            key={item.label}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "bg-primary/15 text-primary dark:bg-primary/25 dark:text-teal-300"
                : "text-sidebar-foreground/80 hover:bg-white/10 hover:text-white",
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-sidebar text-sidebar-foreground lg:flex border-r border-white/10">
        <div className="flex h-16 items-center gap-3 border-b border-white/10 px-5">
          <BrandLogo size="md" className="h-9 w-9 rounded-lg" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{APP_NAME}</p>
            <p className="flex items-center gap-1 text-[11px] font-medium text-teal-300">
              <ShieldCheck className="h-3 w-3" /> Platform Control
            </p>
          </div>
        </div>

        {navList}

        <div className="border-t border-white/10 p-4">
          <div className="mb-3 rounded-lg bg-white/5 px-3 py-2">
            <p className="truncate text-xs font-semibold text-white">{admin.name}</p>
            <p className="truncate text-[11px] text-sidebar-muted">{admin.email}</p>
          </div>
          <form action={logoutAction}>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              className="w-full justify-start border-white/15 bg-transparent text-sidebar-foreground hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </Button>
          </form>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-sidebar px-4 text-white lg:hidden">
        <div className="flex items-center gap-2.5">
          <BrandLogo size="sm" className="h-8 w-8 rounded-lg" />
          <div>
            <p className="text-sm font-semibold leading-none">{APP_NAME}</p>
            <p className="mt-0.5 text-[10px] text-teal-300">Platform Admin</p>
          </div>
        </div>
        <button
          type="button"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMobileOpen((v) => !v)}
          className="rounded-lg p-2 hover:bg-white/10"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-x-0 top-14 bottom-0 z-40 flex flex-col bg-sidebar text-sidebar-foreground lg:hidden">
          {navList}
          <div className="border-t border-white/10 p-4">
            <p className="mb-2 text-xs text-sidebar-muted">
              Signed in as <span className="font-medium text-white">{admin.email}</span>
            </p>
            <form action={logoutAction}>
              <Button
                type="submit"
                variant="outline"
                className="w-full justify-start border-white/15 bg-transparent text-white hover:bg-white/10"
              >
                <LogOut className="h-4 w-4" />
                Logout
              </Button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
