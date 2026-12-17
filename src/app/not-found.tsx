import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <div className="card-surface w-full max-w-md space-y-4 p-6 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#D6E4E1] text-[#004643] dark:bg-[#282A2C] dark:text-[#F0EDE5]">
          <Compass className="h-7 w-7" />
        </span>
        <div className="space-y-1">
          <p className="num text-xs font-semibold uppercase tracking-[0.22em] text-muted-foreground">404</p>
          <h1 className="text-xl font-bold tracking-tight">This page could not be found</h1>
          <p className="text-sm text-muted-foreground">
            The link may be outdated, or the page may have moved.
          </p>
        </div>
        <div className="flex flex-col justify-center gap-2 sm:flex-row">
          <Button asChild size="lg" className="min-h-11">
            <Link href="/dashboard">
              <ArrowLeft className="h-4 w-4" /> Back to dashboard
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="min-h-11">
            <Link href="/loans">Browse loans</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
