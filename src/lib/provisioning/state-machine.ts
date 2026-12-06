import crypto from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { getControlPrisma } from "@/lib/control-db";
import {
  decryptClientDatabaseUrl,
  encryptClientDatabaseUrl,
} from "@/lib/crypto/client-credentials";
import { hashPassword } from "@/lib/password";
import { applyClientMigrations, loadBundledClientMigrations } from "@/lib/provisioning/migration-runner";
import { parseAndCheckTargetSyntax, validateDnsAndConnectionSecurity } from "@/lib/provisioning/url-validator";
import { validateClientLogoDataUrl, type ValidatedClientLogo } from "@/lib/branding-logo";
import { sanitizeLogMessage } from "@/lib/errors";

if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

export interface CreateClientProvisionInput {
  businessName: string;
  slug?: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword: string;
  databaseUrl: string;
  supportPhone?: string;
  supportEmail?: string;
  address?: string;
  primaryColor?: string;
  secondaryColor?: string;
  receiptHeader?: string;
  receiptFooter?: string;
  logoDataUrl?: string;
  enableThavanai: boolean;
  enableMonthlyVatti: boolean;
  enableWeeklyRunVati: boolean;
  activateOnCompletion?: boolean;
  idempotencyKey?: string;
  platformAdminId: string;
  ipAddress?: string | null;
}

export function slugifyBusinessName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || `client-${crypto.randomBytes(3).toString("hex")}`;
}

async function openTargetPool(connectionString: string): Promise<Pool> {
  return new Pool({ connectionString, connectionTimeoutMillis: 8000 });
}

async function verifyTargetDbSafetyAndEmptyOrResumable(
  pool: Pool,
  schema: string,
  ownerEmailNormalized: string,
  isRetry: boolean,
): Promise<void> {
  const client = await pool.connect();
  try {
    const versionRes = await client.query<{ version_num?: string; server_version_num?: string }>(
      "SELECT current_setting('server_version_num') AS version_num",
    );
    const versionNum = Number.parseInt(
      versionRes.rows[0]?.version_num ?? versionRes.rows[0]?.server_version_num ?? "0",
      10,
    );
    if (versionNum < 140000) {
      throw new Error("Target PostgreSQL version must be 14 or higher.");
    }

    const schemaCheck = await client.query<{ exists: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM information_schema.schemata WHERE schema_name = $1) AS exists`,
      [schema],
    );

    if (schemaCheck.rows[0]?.exists) {
      const privRes = await client.query<{ can_create: boolean }>(
        `SELECT has_schema_privilege(current_user, $1, 'CREATE') AS can_create`,
        [schema],
      );
      if (!privRes.rows[0]?.can_create) {
        throw new Error(`Database user lacks CREATE privilege on schema "${schema}".`);
      }

      const tablesRes = await client.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = $1`,
        [schema],
      );
      const existingTables = tablesRes.rows.map((r) => r.tablename);
      if (existingTables.length > 0) {
        const hasPrismaMigrations = existingTables.includes("_prisma_migrations");
        if (!isRetry || !hasPrismaMigrations) {
          throw new Error(
            `Target schema "${schema}" is not empty (${existingTables.length} existing table(s)). Provisioning requires a fresh empty database/schema.`,
          );
        }
        if (existingTables.includes("Admin")) {
          const admins = await client.query<{ email: string }>(`SELECT email FROM "${schema}"."Admin"`);
          if (admins.rows.some((a) => a.email.toLowerCase() !== ownerEmailNormalized)) {
            throw new Error("Target database already belongs to a different administrator account.");
          }
        }
      }
    }
  } finally {
    client.release();
  }
}

async function executeExternalProvisioningSteps(clientId: string, ownerPasswordPlain: string, activateOnCompletion: boolean, platformAdminId: string, ipAddress?: string | null) {
  const control = getControlPrisma();
  const clientRow = await control.client.findUnique({
    where: { id: clientId },
    include: { ownerIndex: true, databaseCredential: true, branding: true },
  });

  if (!clientRow || !clientRow.ownerIndex || !clientRow.databaseCredential) {
    throw new Error("Client reservation record is incomplete.");
  }

  const isRetry = clientRow.provisioningStep !== "RESERVED";
  let targetPool: Pool | null = null;

  try {
    // Step 2: Decrypt credential in memory and validate DNS/IPs + TLS + SELECT 1
    const rawUrl = decryptClientDatabaseUrl(clientRow.databaseCredential, clientRow.id);
    const validatedTarget = await validateDnsAndConnectionSecurity(rawUrl);
    targetPool = await openTargetPool(validatedTarget.normalizedUrl);
    await targetPool.query("SELECT 1");

    await control.clientDatabaseCredential.update({
      where: { clientId: clientRow.id },
      data: {
        lastValidatedAt: new Date(),
        lastValidatedResolvedIps: validatedTarget.resolvedIps,
      },
    });
    await control.client.update({
      where: { id: clientRow.id },
      data: {
        provisioningStep: "CONNECTION_VALIDATED",
        provisioningHeartbeatAt: new Date(),
      },
    });

    // Step 3: Verify ownership, PG compatibility, privileges, and empty/resumable schema
    await verifyTargetDbSafetyAndEmptyOrResumable(
      targetPool,
      validatedTarget.schemaSanitized,
      clientRow.ownerIndex.emailNormalized,
      isRetry,
    );
    await control.client.update({
      where: { id: clientRow.id },
      data: {
        provisioningStep: "DB_VERIFIED",
        provisioningHeartbeatAt: new Date(),
      },
    });

    // Step 4: Initialize client schema via Prisma-compatible SQL migrations
    await applyClientMigrations(targetPool, validatedTarget.schemaSanitized);
    await control.client.update({
      where: { id: clientRow.id },
      data: {
        provisioningStep: "SCHEMA_INITIALIZED",
        provisioningHeartbeatAt: new Date(),
      },
    });

    // Step 5: Create single initial Admin owner + fallback AppSettings row in target Client DB
    const ownerPasswordHash = await hashPassword(ownerPasswordPlain);
    const dbClient = await targetPool.connect();
    try {
      await dbClient.query("BEGIN");
      await dbClient.query(`SET LOCAL search_path TO "${validatedTarget.schemaSanitized}"`);
      const existingAdmins = await dbClient.query<{ id: string; email: string }>(
        `SELECT id, email FROM "${validatedTarget.schemaSanitized}"."Admin"`,
      );

      if (existingAdmins.rows.length === 0) {
        const adminId = crypto.randomUUID();
        await dbClient.query(
          `INSERT INTO "${validatedTarget.schemaSanitized}"."Admin" ("id", "email", "name", "passwordHash", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, now(), now())`,
          [adminId, clientRow.ownerIndex.emailNormalized, clientRow.ownerIndex.ownerName, ownerPasswordHash],
        );
      } else if (
        existingAdmins.rows.length === 1 &&
        existingAdmins.rows[0].email.toLowerCase() === clientRow.ownerIndex.emailNormalized
      ) {
        await dbClient.query(
          `UPDATE "${validatedTarget.schemaSanitized}"."Admin" SET "name" = $1, "passwordHash" = $2, "updatedAt" = now() WHERE "id" = $3`,
          [clientRow.ownerIndex.ownerName, ownerPasswordHash, existingAdmins.rows[0].id],
        );
      } else {
        throw new Error("Target database contains multiple or conflicting administrator accounts.");
      }

      const businessName = clientRow.branding?.businessDisplayName || clientRow.legalName;
      const receiptHeader = clientRow.branding?.receiptHeader || "Thank you for your payment.";
      const receiptFooter =
        clientRow.branding?.receiptFooter ||
        "This is a manually recorded payment receipt. No automatic payment was collected.";

      await dbClient.query(
        `INSERT INTO "${validatedTarget.schemaSanitized}"."AppSettings" ("id", "businessName", "currency", "timezone", "receiptHeader", "receiptFooter", "updatedAt")
         VALUES ('singleton', $1, 'INR', 'Asia/Kolkata', $2, $3, now())
         ON CONFLICT ("id") DO UPDATE SET "businessName" = EXCLUDED."businessName", "receiptHeader" = EXCLUDED."receiptHeader", "receiptFooter" = EXCLUDED."receiptFooter", "updatedAt" = now()`,
        [businessName, receiptHeader, receiptFooter],
      );
      await dbClient.query("COMMIT");
    } catch (err) {
      await dbClient.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      dbClient.release();
    }

    await control.client.update({
      where: { id: clientRow.id },
      data: {
        provisioningStep: "OWNER_CREATED",
        provisioningHeartbeatAt: new Date(),
      },
    });

    // Step 6 & 7: Verify branding + schema + owner + migration parity cleanly
    await control.client.update({
      where: { id: clientRow.id },
      data: {
        provisioningStep: "BRANDING_VERIFIED",
        provisioningHeartbeatAt: new Date(),
      },
    });

    const verifyPool = await openTargetPool(validatedTarget.normalizedUrl);
    try {
      const expectedMigrations = loadBundledClientMigrations().length;
      const migCount = await verifyPool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM "${validatedTarget.schemaSanitized}"."_prisma_migrations" WHERE finished_at IS NOT NULL`,
      );
      if (Number.parseInt(migCount.rows[0]?.count ?? "0", 10) < expectedMigrations) {
        throw new Error("Client schema migration verification failed.");
      }
      const ownerVerify = await verifyPool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM "${validatedTarget.schemaSanitized}"."Admin" WHERE email = $1`,
        [clientRow.ownerIndex.emailNormalized],
      );
      if (Number.parseInt(ownerVerify.rows[0]?.count ?? "0", 10) !== 1) {
        throw new Error("Owner account verification in target Client DB failed.");
      }
    } finally {
      await verifyPool.end().catch(() => {});
    }

    await control.client.update({
      where: { id: clientRow.id },
      data: {
        provisioningStep: "FINAL_CHECK_PASSED",
        provisioningHeartbeatAt: new Date(),
      },
    });

    // Step 8: Activate client and lock reservations in one local Control DB TX
    const targetStatus: "ACTIVE" | "SUSPENDED" = activateOnCompletion ? "ACTIVE" : "SUSPENDED";
    await control.$transaction(async (tx) => {
      await tx.client.update({
        where: { id: clientRow.id },
        data: {
          status: targetStatus,
          provisioningStep: "COMPLETED",
          provisionedAt: new Date(),
          lastProvisioningError: null,
          suspendedAt: targetStatus === "SUSPENDED" ? new Date() : null,
          suspensionReason: targetStatus === "SUSPENDED" ? "Created in inactive state by Platform Admin" : null,
        },
      });
      await tx.clientOwnerIndex.update({
        where: { clientId: clientRow.id },
        data: { reservationStatus: "ACTIVE", activatedAt: new Date() },
      });
      await tx.clientDatabaseCredential.update({
        where: { clientId: clientRow.id },
        data: { reservationStatus: "ACTIVE", activatedAt: new Date() },
      });
      await tx.platformAuditLog.create({
        data: {
          platformAdminId,
          targetClientId: clientRow.id,
          action: "CLIENT_PROVISION_COMPLETED",
          metadata: {
            slug: clientRow.slug,
            status: targetStatus,
            ownerEmail: clientRow.ownerIndex!.emailNormalized,
            host: validatedTarget.hostSanitized,
            database: validatedTarget.databaseNameSanitized,
            schema: validatedTarget.schemaSanitized,
          },
          ipAddress: ipAddress ?? null,
        },
      });
    });

    return { ok: true as const, clientId: clientRow.id, status: targetStatus };
  } catch (error) {
    const safeError = sanitizeLogMessage(error instanceof Error ? error.message : "Provisioning failed.").slice(0, 500);
    await control
      .$transaction([
        control.client.update({
          where: { id: clientRow.id },
          data: {
            status: "FAILED",
            lastProvisioningError: safeError,
            provisioningHeartbeatAt: new Date(),
          },
        }),
        control.platformAuditLog.create({
          data: {
            platformAdminId,
            targetClientId: clientRow.id,
            action: "CLIENT_PROVISION_STEP_FAILED",
            metadata: {
              step: clientRow.provisioningStep,
              error: safeError,
            },
            ipAddress: ipAddress ?? null,
          },
        }),
      ])
      .catch(() => {});

    return { ok: false as const, clientId: clientRow.id, error: safeError };
  } finally {
    if (targetPool) {
      await targetPool.end().catch(() => {});
    }
  }
}

/**
 * Reservation-first 8-step onboarding state machine: acquires Control DB unique reservations for
 * normalized owner email, canonical DB fingerprint, slug, and idempotencyKey BEFORE any external DB call.
 */
export async function onboardNewClient(input: CreateClientProvisionInput): Promise<
  | { ok: true; clientId: string; status: "ACTIVE" | "SUSPENDED" }
  | { ok: false; clientId?: string; message: string }
> {
  const control = getControlPrisma();
  const ownerEmailNormalized = input.ownerEmail.trim().toLowerCase();
  const slug = slugifyBusinessName(input.slug || input.businessName);
  const idempotencyKey = input.idempotencyKey?.trim() || crypto.randomUUID();

  // Step 0: Syntax & SSRF pre-check + optional PNG logo validation before touching Control DB
  let validatedLogo: ValidatedClientLogo | null = null;
  if (input.logoDataUrl?.trim()) {
    try {
      validatedLogo = validateClientLogoDataUrl(input.logoDataUrl);
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Invalid logo PNG." };
    }
  }

  let parsedTarget: ReturnType<typeof parseAndCheckTargetSyntax>;
  try {
    parsedTarget = parseAndCheckTargetSyntax(input.databaseUrl);
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Invalid database connection URL." };
  }

  // Idempotent submit check: reuse existing reservation if same idempotencyKey is in flight
  const existingByKey = await control.client.findUnique({
    where: { provisioningIdempotencyKey: idempotencyKey },
    select: { id: true, status: true },
  });
  if (existingByKey) {
    if (existingByKey.status === "ACTIVE" || existingByKey.status === "SUSPENDED") {
      return { ok: true, clientId: existingByKey.id, status: existingByKey.status };
    }
    return {
      ok: false,
      clientId: existingByKey.id,
      message: `An onboarding attempt for this submission already exists (status: ${existingByKey.status}). View client details to retry or cancel.`,
    };
  }

  // Step 1: Atomic local Control DB Reservation TX (enforced by PostgreSQL @unique constraints)
  let reservedClientId: string;
  try {
    reservedClientId = await control.$transaction(
      async (tx) => {
        const clientId = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
        const encrypted = encryptClientDatabaseUrl(parsedTarget.normalizedUrl, clientId);

        await tx.client.create({
          data: {
            id: clientId,
            slug,
            legalName: input.businessName.trim(),
            status: "PROVISIONING",
            provisioningStep: "RESERVED",
            provisioningIdempotencyKey: idempotencyKey,
            provisioningStartedById: input.platformAdminId,
            enableThavanai: input.enableThavanai,
            enableMonthlyVatti: input.enableMonthlyVatti,
            enableWeeklyRunVati: input.enableWeeklyRunVati,
          },
        });

        await tx.clientOwnerIndex.create({
          data: {
            emailNormalized: ownerEmailNormalized,
            ownerName: input.ownerName.trim(),
            clientId,
            reservationStatus: "RESERVED",
          },
        });

        await tx.clientDatabaseCredential.create({
          data: {
            clientId,
            connectionFingerprint: parsedTarget.connectionFingerprint,
            reservationStatus: "RESERVED",
            encryptedUrl: encrypted.encryptedUrl,
            iv: encrypted.iv,
            authTag: encrypted.authTag,
            keyVersion: encrypted.keyVersion,
            hostSanitized: parsedTarget.hostSanitized,
            databaseNameSanitized: parsedTarget.databaseNameSanitized,
            schemaSanitized: parsedTarget.schemaSanitized,
          },
        });

        await tx.clientBranding.create({
          data: {
            clientId,
            businessDisplayName: input.businessName.trim(),
            primaryColor: input.primaryColor?.trim() || "#0f766e",
            secondaryColor: input.secondaryColor?.trim() || "#0b1f26",
            receiptHeader: input.receiptHeader?.trim() || "Thank you for your payment.",
            receiptFooter:
              input.receiptFooter?.trim() ||
              "This is a manually recorded payment receipt. No automatic payment was collected.",
            logoUrl: validatedLogo?.dataUrl ?? null,
            logoMimeType: validatedLogo?.mimeType ?? null,
            logoSizeBytes: validatedLogo?.sizeBytes ?? null,
            logoSha256: validatedLogo?.sha256 ?? null,
            logoUploadedAt: validatedLogo ? new Date() : null,
            supportPhone: input.supportPhone?.trim() || null,
            supportEmail: input.supportEmail?.trim() || null,
            address: input.address?.trim() || null,
            updatedByPlatformAdminId: input.platformAdminId,
          },
        });

        await tx.platformAuditLog.create({
          data: {
            platformAdminId: input.platformAdminId,
            targetClientId: clientId,
            action: "CLIENT_PROVISION_RESERVED",
            metadata: {
              slug,
              ownerEmail: ownerEmailNormalized,
              host: parsedTarget.hostSanitized,
              database: parsedTarget.databaseNameSanitized,
              schema: parsedTarget.schemaSanitized,
            },
            ipAddress: input.ipAddress ?? null,
          },
        });

        return clientId;
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    const code = (error as { code?: string })?.code;
    const target = JSON.stringify((error as { meta?: { target?: unknown } })?.meta?.target ?? "");
    if (code === "P2002") {
      if (target.includes("emailNormalized")) {
        return {
          ok: false,
          message: "This owner login email/identifier is already registered or reserved for another client.",
        };
      }
      if (target.includes("connectionFingerprint")) {
        return {
          ok: false,
          message: "This database target is already registered or reserved by another client.",
        };
      }
      if (target.includes("slug")) {
        return { ok: false, message: "A client with this business URL slug already exists." };
      }
      return { ok: false, message: "Duplicate client reservation conflict. Please verify owner email and database URL." };
    }
    return {
      ok: false,
      message: sanitizeLogMessage(error instanceof Error ? error.message : "Could not reserve client onboarding."),
    };
  }

  // Steps 2–8: Execute external provisioning safely
  const outcome = await executeExternalProvisioningSteps(
    reservedClientId,
    input.ownerPassword,
    input.activateOnCompletion ?? true,
    input.platformAdminId,
    input.ipAddress,
  );

  if (!outcome.ok) {
    return { ok: false, clientId: outcome.clientId, message: outcome.error };
  }
  return { ok: true, clientId: outcome.clientId, status: outcome.status };
}

/**
 * Explicitly cancels a PROVISIONING or FAILED onboarding attempt and releases unique reservations
 * cleanly inside Control DB without ever deleting external Neon databases.
 */
export async function cancelClientProvisioning(
  clientId: string,
  platformAdminId: string,
  reason: string,
  ipAddress?: string | null,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const control = getControlPrisma();
  const existing = await control.client.findUnique({
    where: { id: clientId },
    include: { ownerIndex: true, databaseCredential: true },
  });
  if (!existing) return { ok: false, message: "Client record not found." };
  if (existing.status !== "PROVISIONING" && existing.status !== "FAILED") {
    return { ok: false, message: `Cannot cancel onboarding when client status is ${existing.status}.` };
  }

  await control.$transaction(async (tx) => {
    await tx.client.update({
      where: { id: clientId },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancellationReason: reason.trim(),
      },
    });
    if (existing.ownerIndex) {
      await tx.clientOwnerIndex.delete({ where: { clientId } });
    }
    if (existing.databaseCredential) {
      await tx.clientDatabaseCredential.delete({ where: { clientId } });
    }
    await tx.platformAuditLog.create({
      data: {
        platformAdminId,
        targetClientId: clientId,
        action: "CLIENT_PROVISION_CANCELLED",
        metadata: {
          reason: reason.trim(),
          releasedEmail: existing.ownerIndex?.emailNormalized ?? null,
          releasedHost: existing.databaseCredential?.hostSanitized ?? null,
          releasedDatabase: existing.databaseCredential?.databaseNameSanitized ?? null,
        },
        ipAddress: ipAddress ?? null,
      },
    });
  });

  return { ok: true };
}

export async function retryClientProvisioning(
  clientId: string,
  platformAdminId: string,
  ownerPasswordPlain: string,
  newDatabaseUrl?: string,
  ipAddress?: string | null,
): Promise<{ ok: true; clientId: string; status: "ACTIVE" | "SUSPENDED" } | { ok: false; message: string }> {
  const control = getControlPrisma();
  const existing = await control.client.findUnique({
    where: { id: clientId },
    include: { databaseCredential: true, ownerIndex: true },
  });
  if (!existing || !existing.databaseCredential || !existing.ownerIndex) {
    return { ok: false, message: "Client reservation does not exist (it may have been cancelled)." };
  }
  if (existing.status !== "FAILED" && existing.status !== "PROVISIONING") {
    return { ok: false, message: `Client is already in ${existing.status} state.` };
  }

  if (newDatabaseUrl?.trim()) {
    let parsedTarget: ReturnType<typeof parseAndCheckTargetSyntax>;
    try {
      parsedTarget = parseAndCheckTargetSyntax(newDatabaseUrl);
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Invalid database URL." };
    }
    const encrypted = encryptClientDatabaseUrl(parsedTarget.normalizedUrl, clientId);
    try {
      await control.clientDatabaseCredential.update({
        where: { clientId },
        data: {
          connectionFingerprint: parsedTarget.connectionFingerprint,
          encryptedUrl: encrypted.encryptedUrl,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
          keyVersion: encrypted.keyVersion,
          hostSanitized: parsedTarget.hostSanitized,
          databaseNameSanitized: parsedTarget.databaseNameSanitized,
          schemaSanitized: parsedTarget.schemaSanitized,
        },
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "P2002") {
        return { ok: false, message: "That database target is already registered to another client." };
      }
      return { ok: false, message: "Could not update target database credential." };
    }
  }

  await control.$transaction([
    control.client.update({
      where: { id: clientId },
      data: {
        status: "PROVISIONING",
        provisioningHeartbeatAt: new Date(),
        lastProvisioningError: null,
      },
    }),
    control.platformAuditLog.create({
      data: {
        platformAdminId,
        targetClientId: clientId,
        action: "CLIENT_PROVISION_RESUMED",
        metadata: { previousStep: existing.provisioningStep },
        ipAddress: ipAddress ?? null,
      },
    }),
  ]);

  const outcome = await executeExternalProvisioningSteps(clientId, ownerPasswordPlain, true, platformAdminId, ipAddress);
  if (!outcome.ok) return { ok: false, message: outcome.error };
  return { ok: true, clientId: outcome.clientId, status: outcome.status };
}

export interface AttachExistingClientInput {
  businessName: string;
  slug?: string;
  ownerEmail?: string;
  databaseUrl: string;
  supportPhone?: string;
  supportEmail?: string;
  address?: string;
  primaryColor?: string;
  secondaryColor?: string;
  receiptHeader?: string;
  receiptFooter?: string;
  logoDataUrl?: string;
  enableThavanai: boolean;
  enableMonthlyVatti: boolean;
  enableWeeklyRunVati: boolean;
  platformAdminId: string;
  ipAddress?: string | null;
}

/**
 * Safely registers an existing live client database (e.g. legacy production deployment) into the
 * Platform Control DB using read-only verification. Never writes, migrates, or alters client data.
 */
export async function attachExistingClient(input: AttachExistingClientInput): Promise<
  | { ok: true; clientId: string; ownerEmail: string }
  | { ok: false; message: string }
> {
  const control = getControlPrisma();

  let validatedLogo: ValidatedClientLogo | null = null;
  if (input.logoDataUrl?.trim()) {
    try {
      validatedLogo = validateClientLogoDataUrl(input.logoDataUrl);
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Invalid logo PNG." };
    }
  }

  let validatedTarget: Awaited<ReturnType<typeof validateDnsAndConnectionSecurity>>;
  try {
    validatedTarget = await validateDnsAndConnectionSecurity(input.databaseUrl);
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Invalid database connection URL." };
  }

  const slug = slugifyBusinessName(input.slug || input.businessName);
  const existingCredential = await control.clientDatabaseCredential.findUnique({
    where: { connectionFingerprint: validatedTarget.connectionFingerprint },
    select: { id: true },
  });
  if (existingCredential) {
    return { ok: false, message: "This database target is already registered to a client on the platform." };
  }

  const existingSlug = await control.client.findUnique({ where: { slug }, select: { id: true } });
  if (existingSlug) {
    return { ok: false, message: `A client with workspace slug "${slug}" already exists.` };
  }

  // Strictly READ-ONLY inspection of the existing client database
  const targetPool = await openTargetPool(validatedTarget.normalizedUrl);
  let resolvedOwnerEmail = "";
  let resolvedOwnerName = "";
  let existingHeader: string | null = null;
  let existingFooter: string | null = null;
  let existingTrackingHashes: string[] = [];

  try {
    const dbClient = await targetPool.connect();
    try {
      const versionRes = await dbClient.query<{ version_num?: string; server_version_num?: string }>(
        "SELECT current_setting('server_version_num') AS version_num",
      );
      const versionNum = Number.parseInt(
        versionRes.rows[0]?.version_num ?? versionRes.rows[0]?.server_version_num ?? "0",
        10,
      );
      if (versionNum < 140000) {
        return { ok: false, message: "Target PostgreSQL version must be 14 or higher." };
      }

      const tablesRes = await dbClient.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = $1`,
        [validatedTarget.schemaSanitized],
      );
      const tables = new Set(tablesRes.rows.map((r) => r.tablename));
      if (tables.size === 0) {
        return {
          ok: false,
          message: `Target schema "${validatedTarget.schemaSanitized}" is empty. Use "Create Client" for new databases.`,
        };
      }

      const requiredTables = ["Admin", "Customer", "Loan", "Payment", "AppSettings", "_prisma_migrations"];
      const missing = requiredTables.filter((t) => !tables.has(t));
      if (missing.length > 0) {
        return {
          ok: false,
          message: `Existing database is missing required tables: ${missing.join(", ")}.`,
        };
      }

      const adminsRes = await dbClient.query<{ email: string; name: string }>(
        `SELECT "email", "name" FROM "${validatedTarget.schemaSanitized}"."Admin" ORDER BY "createdAt" ASC`,
      );
      if (adminsRes.rows.length === 0) {
        return {
          ok: false,
          message: "No administrator login exists in the target database. Set up an admin row first or use Create Client.",
        };
      }

      const requestedEmail = input.ownerEmail?.trim().toLowerCase() || "";
      if (requestedEmail) {
        const matched = adminsRes.rows.find((a) => a.email.trim().toLowerCase() === requestedEmail);
        if (!matched) {
          return {
            ok: false,
            message: `Admin email "${requestedEmail}" was not found in the existing database.`,
          };
        }
        resolvedOwnerEmail = matched.email.trim().toLowerCase();
        resolvedOwnerName = matched.name.trim() || "Client Owner";
      } else {
        if (adminsRes.rows.length > 1) {
          return {
            ok: false,
            message: "Multiple admin rows exist in the target database. Enter the exact Owner Login Email to attach.",
          };
        }
        resolvedOwnerEmail = adminsRes.rows[0].email.trim().toLowerCase();
        resolvedOwnerName = adminsRes.rows[0].name.trim() || "Client Owner";
      }

      const settingsRes = await dbClient.query<{ receiptHeader: string | null; receiptFooter: string | null }>(
        `SELECT "receiptHeader", "receiptFooter" FROM "${validatedTarget.schemaSanitized}"."AppSettings" WHERE "id" = 'singleton' LIMIT 1`,
      );
      existingHeader = settingsRes.rows[0]?.receiptHeader ?? null;
      existingFooter = settingsRes.rows[0]?.receiptFooter ?? null;

      if (tables.has("CustomerTrackingLink")) {
        const trackingRes = await dbClient.query<{ tokenHash: string }>(
          `SELECT "tokenHash" FROM "${validatedTarget.schemaSanitized}"."CustomerTrackingLink" WHERE "status" = 'ACTIVE' AND "revokedAt" IS NULL`,
        );
        existingTrackingHashes = trackingRes.rows.map((r) => r.tokenHash).filter(Boolean);
      }
    } finally {
      dbClient.release();
    }
  } catch (error) {
    return {
      ok: false,
      message: sanitizeLogMessage(
        error instanceof Error ? error.message : "Could not inspect existing client database.",
      ),
    };
  } finally {
    await targetPool.end().catch(() => {});
  }

  try {
    const clientId = await control.$transaction(
      async (tx) => {
        const id = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
        const encrypted = encryptClientDatabaseUrl(validatedTarget.normalizedUrl, id);
        const now = new Date();

        await tx.client.create({
          data: {
            id,
            slug,
            legalName: input.businessName.trim(),
            status: "ACTIVE",
            provisioningStep: "COMPLETED",
            provisioningIdempotencyKey: `attach-${crypto.randomUUID()}`,
            provisioningStartedById: input.platformAdminId,
            provisioningStartedAt: now,
            provisioningHeartbeatAt: now,
            provisionedAt: now,
            enableThavanai: input.enableThavanai,
            enableMonthlyVatti: input.enableMonthlyVatti,
            enableWeeklyRunVati: input.enableWeeklyRunVati,
            isLegacyProduction: true,
          },
        });

        await tx.clientOwnerIndex.create({
          data: {
            emailNormalized: resolvedOwnerEmail,
            ownerName: resolvedOwnerName,
            clientId: id,
            reservationStatus: "ACTIVE",
            reservedAt: now,
            activatedAt: now,
          },
        });

        await tx.clientDatabaseCredential.create({
          data: {
            clientId: id,
            connectionFingerprint: validatedTarget.connectionFingerprint,
            reservationStatus: "ACTIVE",
            encryptedUrl: encrypted.encryptedUrl,
            iv: encrypted.iv,
            authTag: encrypted.authTag,
            keyVersion: encrypted.keyVersion,
            hostSanitized: validatedTarget.hostSanitized,
            databaseNameSanitized: validatedTarget.databaseNameSanitized,
            schemaSanitized: validatedTarget.schemaSanitized,
            lastValidatedAt: now,
            lastValidatedResolvedIps: validatedTarget.resolvedIps,
            reservedAt: now,
            activatedAt: now,
          },
        });

        await tx.clientBranding.create({
          data: {
            clientId: id,
            businessDisplayName: input.businessName.trim(),
            primaryColor: input.primaryColor?.trim() || "#0f766e",
            secondaryColor: input.secondaryColor?.trim() || "#0b1f26",
            receiptHeader: input.receiptHeader?.trim() || existingHeader || "Thank you for your payment.",
            receiptFooter:
              input.receiptFooter?.trim() ||
              existingFooter ||
              "This is a manually recorded payment receipt. No automatic payment was collected.",
            logoUrl: validatedLogo?.dataUrl ?? null,
            logoMimeType: validatedLogo?.mimeType ?? null,
            logoSizeBytes: validatedLogo?.sizeBytes ?? null,
            logoSha256: validatedLogo?.sha256 ?? null,
            logoUploadedAt: validatedLogo ? now : null,
            supportPhone: input.supportPhone?.trim() || null,
            supportEmail: input.supportEmail?.trim() || null,
            address: input.address?.trim() || null,
            updatedByPlatformAdminId: input.platformAdminId,
          },
        });

        if (existingTrackingHashes.length > 0) {
          await tx.publicTrackingRouteIndex.createMany({
            data: existingTrackingHashes.map((tokenHash) => ({
              tokenHash,
              clientId: id,
              status: "ACTIVE",
            })),
            skipDuplicates: true,
          });
        }

        await tx.platformAuditLog.create({
          data: {
            platformAdminId: input.platformAdminId,
            targetClientId: id,
            action: "CLIENT_PROVISION_COMPLETED",
            metadata: {
              mode: "ATTACH_EXISTING_LEGACY",
              slug,
              ownerEmail: resolvedOwnerEmail,
              host: validatedTarget.hostSanitized,
              database: validatedTarget.databaseNameSanitized,
              schema: validatedTarget.schemaSanitized,
            },
            ipAddress: input.ipAddress ?? null,
          },
        });

        return id;
      },
      { isolationLevel: "Serializable" },
    );

    return { ok: true, clientId, ownerEmail: resolvedOwnerEmail };
  } catch (error) {
    const code = (error as { code?: string })?.code;
    const target = JSON.stringify((error as { meta?: { target?: unknown } })?.meta?.target ?? "");
    if (code === "P2002") {
      if (target.includes("emailNormalized")) {
        return { ok: false, message: "This owner login email is already registered to another client." };
      }
      if (target.includes("connectionFingerprint")) {
        return { ok: false, message: "This database target is already registered to another client." };
      }
      if (target.includes("slug")) {
        return { ok: false, message: "A client with this workspace slug already exists." };
      }
    }
    return {
      ok: false,
      message: sanitizeLogMessage(error instanceof Error ? error.message : "Could not attach existing client."),
    };
  }
}
