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
    { href: "/platform-admin", label: "Super-Control", icon: LayoutDashboard, exact: true },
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
    <nav className="flex flex-1 flex-col gap-1.5 px-3 py-4" aria-label="Platform Admin Navigation">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = isActive(item);
        return (
          <Link
            key={item.label}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={cn(
              "flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
              active
                ? "bg-[#DAF1DE] text-[#051F20] font-semibold shadow-sm"
                : "text-[#DAF1DE]/85 hover:bg-[#163832] hover:text-white",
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
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-[#8EB69B]/20 bg-gradient-to-b from-[#163832] via-[#0B2B26] to-[#051F20] text-[#DAF1DE] lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-[#8EB69B]/15 px-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F6FBF7] p-1">
            <BrandLogo size="md" className="h-7 w-7 rounded-lg" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{APP_NAME}</p>
            <p className="flex items-center gap-1 text-[11px] font-medium text-[#8EB69B]">
              <ShieldCheck className="h-3 w-3" /> Super-Control
            </p>
          </div>
        </div>

        {navList}

        <div className="border-t border-[#8EB69B]/15 p-4">
          <div className="mb-3 rounded-xl bg-[#163832]/70 px-3 py-2">
            <p className="truncate text-xs font-semibold text-white">{admin.name}</p>
            <p className="truncate text-[11px] text-[#8EB69B]">{admin.email}</p>
          </div>
          <form action={logoutAction}>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              className="min-h-[44px] w-full justify-start border-[#8EB69B]/30 bg-transparent text-[#DAF1DE] hover:bg-[#163832] hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </Button>
          </form>
        </div>
      </aside>

      {/* Sticky Mobile Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#8EB69B]/20 bg-[#051F20]/95 px-3 text-white backdrop-blur-md lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F6FBF7] p-1">
            <BrandLogo size="sm" className="h-7 w-7 rounded-lg" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight text-white">{APP_NAME}</p>
            <p className="flex items-center gap-1 text-[10px] font-medium text-[#8EB69B]">
              <ShieldCheck className="h-3 w-3 shrink-0" /> Platform Super-Control
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMobileOpen((v) => !v)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#8EB69B]/25 bg-[#0B2B26] text-[#DAF1DE] active:scale-95"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-x-0 top-14 bottom-0 z-40 flex flex-col bg-[#051F20] text-[#DAF1DE] lg:hidden">
          {navList}
          <div className="border-t border-[#8EB69B]/15 p-4">
            <p className="mb-2.5 text-xs text-[#8EB69B]">
              Signed in as <span className="font-medium text-white">{admin.email}</span>
            </p>
            <form action={logoutAction}>
              <Button
                type="submit"
                variant="outline"
                className="min-h-[44px] w-full justify-start border-[#8EB69B]/30 bg-[#0B2B26] text-[#DAF1DE] hover:bg-[#163832] hover:text-white"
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
