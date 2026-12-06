import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { AttachClientForm } from "@/components/platform-admin/attach-client-form";

export const metadata: Metadata = { title: "Attach Existing Client" };
export const dynamic = "force-dynamic";

export default function AttachExistingClientPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Attach Existing Live Client"
        description="Connect an already-deployed client database (such as SIVA_Client 1) to Platform Admin governance without modifying existing data."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/platform-admin/clients">
              <ArrowLeft className="h-4 w-4" /> Back to Clients
            </Link>
          </Button>
        }
      />
      <AttachClientForm />
    </div>
  );
}
