import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { CreateClientForm } from "@/components/platform-admin/create-client-form";

export const metadata: Metadata = { title: "Create Client" };
export const dynamic = "force-dynamic";

export default function CreateClientPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Create New Client Business"
        description="Onboard a business workspace with an isolated database, single owner login, custom branding, and permitted loan categories."
        actions={
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/platform-admin/clients/attach">Attach Existing DB</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/platform-admin/clients">
                <ArrowLeft className="h-4 w-4" /> Back to Clients
              </Link>
            </Button>
          </div>
        }
      />
      <CreateClientForm />
    </div>
  );
}
