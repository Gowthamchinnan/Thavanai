import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { getControlPrisma, isControlDbConfigured } from "@/lib/control-db";
import {
  decryptClientDatabaseUrl,
  encryptClientDatabaseUrl,
  computeConnectionFingerprint,
} from "@/lib/crypto/client-credentials";
import { evictClientPrismaPool, getClientPrisma } from "@/lib/client-db-manager";
import { productionPrisma } from "@/lib/db";
import { invalidateSettingsCache } from "@/lib/services/settings";
import { validateDemoDatabaseUrl } from "@/lib/demo/demo-engine";
import { sanitizeLogMessage } from "@/lib/errors";
import { parseAndCheckTargetSyntax, validateDnsAndConnectionSecurity } from "@/lib/provisioning/url-validator";
import {
  classifyHealthLatency,
  computeSubscriptionStatus,
  DEFAULT_CLIENT_HEALTH,
  formatNeonStorageMb,
  getClientControlConfig,
  getClientErrorLogs,
  getClientHealthSnapshot,
  getGlobalBroadcastBanner,
  getPlatformAdminActivityTrail,
  invalidateClientHealthCaches,
  maskDatabaseHost,
  maskDatabaseUrl,
  PRIMARY_VIRTUAL_CLIENT_ID,
  recordClientErrorSafe,
  recordPlatformAdminActivity,
  resolvePrimaryDisplayName,
  saveClientHealthSnapshot,
  saveDbConnectionTestProof,
  updateClientControlConfig,
  verifyDbConnectionTestProof,
  type ClientControlConfig,
  type ClientErrorLogEntry,
  type ClientHealthSnapshot,
  type GlobalBroadcastBanner,
  type PlatformAdminActivityEntry,
} from "@/lib/platform-control";

if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

export const DEMO_VIRTUAL_CLIENT_ID = "__demo__";
const PING_TIMEOUT_MS = 4_500;
const TELEMETRY_CACHE_TTL_MS = 30_000;
// Capture module load timestamp and clear in-memory health caches so HMR/reloads probe fresh counts immediately.
const MODULE_BOOT_AT = Date.now();
invalidateClientHealthCaches();

export interface FleetClientCardData {
  id: string;
  slug: string;
  name: string;
  isPrimaryEnvClient?: boolean;
  isDemoSandbox: boolean;
  status: string;
  ownerEmail: string | null;
  ownerName: string | null;
  maskedHost: string;
  maskedUrl: string;
  databaseName: string;
  schemaName: string;
  enableThavanai: boolean;
  enableMonthlyVatti: boolean;
  enableWeeklyRunVati: boolean;
  smartVoiceEnabled: boolean;
  controls: ClientControlConfig;
  health: ClientHealthSnapshot;
  storage: ReturnType<typeof formatNeonStorageMb>;
  subscription: ReturnType<typeof computeSubscriptionStatus>;
  errorLogs: ClientErrorLogEntry[];
}

export interface PlatformSuperControlPayload {
  fleetSummary: {
    totalClients: number;
    healthyDbs: number;
    activeAlerts: number;
    billingHolds: number;
  };
  broadcast: GlobalBroadcastBanner;
  clients: FleetClientCardData[];
  demoSandbox: FleetClientCardData | null;
  recentActivity: PlatformAdminActivityEntry[];
}

function safeSchemaIdentifier(raw: string | null | undefined): string {
  const candidate = raw?.trim() || "public";
  return /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(candidate) ? candidate : "public";
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function querySafeMetric<TRow>(
  client: { query: <T>(sql: string) => Promise<{ rows: T[] }> },
  sql: string,
  metricLabel: string,
  diagnostics: string[],
  extract: (rows: TRow[]) => void,
): Promise<void> {
  try {
    const res = await client.query<TRow>(sql);
    extract(res.rows);
  } catch (err) {
    const safeMsg = sanitizeLogMessage(err instanceof Error ? err.message : "Query failed");
    diagnostics.push(`${metricLabel}: ${safeMsg}`);
  }
}

async function runReadOnlyClientProbe(
  connectionString: string,
  schemaRaw: string,
  isDemoSandbox: boolean,
  clientId?: string,
): Promise<ClientHealthSnapshot> {
  const schema = safeSchemaIdentifier(schemaRaw);
  const startedAt = Date.now();
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: PING_TIMEOUT_MS,
  });

  try {
    const metricDiagnostics: string[] = [];
    const result = await withTimeout(
      (async () => {
        const client = await pool.connect();
        try {
          try {
            await client.query(`SET statement_timeout = ${PING_TIMEOUT_MS}`);
          } catch {
            // PgBouncer transaction poolers may reject session SET
          }
          await client.query("SELECT 1 AS ping");
          const latencyMs = Math.max(1, Date.now() - startedAt);

          let usedBytes: number | null = null;
          await querySafeMetric<{ bytes: string | number }>(
            client,
            "SELECT pg_database_size(current_database())::bigint AS bytes",
            "Storage",
            metricDiagnostics,
            (rows) => {
              const rawBytes = rows[0]?.bytes;
              usedBytes = rawBytes !== undefined ? Number(rawBytes) : null;
            },
          );

          let customerCount: number | null = null;
          let activeLoanCount: number | null = null;
          let paymentCount: number | null = null;
          let businessName: string | null = null;

          if (isDemoSandbox) {
            await querySafeMetric<{ cnt: string | number }>(
              client,
              `SELECT COUNT(*)::int AS cnt FROM public._demo_session_registry WHERE expires_at > NOW()`,
              "Demo sessions",
              metricDiagnostics,
              (rows) => {
                activeLoanCount = Number(rows[0]?.cnt ?? 0);
              },
            );
          } else {
            const countQueries: Array<{
              label: string;
              sql: string;
              assign: (count: number) => void;
            }> = [
              {
                label: "Customer count",
                sql: `SELECT COUNT(*)::int AS cnt FROM "${schema}"."Customer" WHERE "archivedAt" IS NULL`,
                assign: (count) => {
                  customerCount = count;
                },
              },
              {
                label: "Active Loan count",
                sql: `SELECT COUNT(*)::int AS cnt FROM "${schema}"."Loan" WHERE "status" = 'ACTIVE'`,
                assign: (count) => {
                  activeLoanCount = count;
                },
              },
              {
                label: "Payment count",
                sql: `SELECT COUNT(*)::int AS cnt FROM "${schema}"."Payment" WHERE "status" = 'POSTED'`,
                assign: (count) => {
                  paymentCount = count;
                },
              },
            ];

            for (const q of countQueries) {
              await querySafeMetric<{ cnt: string | number }>(
                client,
                q.sql,
                q.label,
                metricDiagnostics,
                (rows) => {
                  q.assign(Number(rows[0]?.cnt ?? 0));
                },
              );
            }

            await querySafeMetric<{ businessName?: string | null }>(
              client,
              `SELECT "businessName" FROM "${schema}"."AppSettings" WHERE "id" = 'singleton' LIMIT 1`,
              "AppSettings",
              metricDiagnostics,
              (rows) => {
                const rawName = rows[0]?.businessName;
                if (typeof rawName === "string" && rawName.trim()) {
                  businessName = rawName.trim();
                }
              },
            );
          }

          return {
            status: classifyHealthLatency(latencyMs, true),
            latencyMs,
            checkedAt: new Date().toISOString(),
            usedBytes,
            customerCount,
            activeLoanCount,
            paymentCount,
            businessName,
            errorSummary: metricDiagnostics.length > 0 ? metricDiagnostics.join(" | ").slice(0, 180) : null,
          } satisfies ClientHealthSnapshot;
        } finally {
          client.release();
        }
      })(),
      PING_TIMEOUT_MS + 500,
      "Database health ping",
    );

    if (metricDiagnostics.length > 0 && clientId) {
      await recordClientErrorSafe(clientId, "telemetry-probe", metricDiagnostics.join(" | "));
    }

    return result;
  } finally {
    await pool.end().catch(() => {});
  }
}

interface ResolvedPrimaryEnvTarget {
  rawUrl: string;
  hostname: string;
  port: string;
  databaseName: string;
  schema: string;
  fingerprint: string;
}

const PRIMARY_DATABASE_ENV_KEYS = [
  "DATABASE_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL",
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING",
] as const;

export function resolvePrimaryEnvDatabaseTarget(): ResolvedPrimaryEnvTarget | null {
  let rawUrl = "";
  for (const key of PRIMARY_DATABASE_ENV_KEYS) {
    const val = process.env[key]?.trim();
    if (val) {
      rawUrl = val;
      break;
    }
  }
  if (!rawUrl) return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") return null;

  const hostname = parsed.hostname.trim().toLowerCase();
  const databaseName = parsed.pathname.replace(/^\/+|\/+$/g, "");
  const schema = safeSchemaIdentifier(parsed.searchParams.get("schema"));
  const port = parsed.port || "5432";

  if (!hostname || !databaseName) return null;
  if (hostname === "127.0.0.1" && databaseName === "test") return null;

  // Avoid confusing Control DB or Demo public schema as the primary tenant DB
  for (const [envRaw, rejectSamePublicOnly] of [
    [process.env.CONTROL_DATABASE_URL?.trim(), false],
    [process.env.DEMO_DATABASE_URL?.trim(), true],
  ] as const) {
    if (!envRaw) continue;
    try {
      const other = new URL(envRaw);
      const otherHost = other.hostname.trim().toLowerCase();
      const otherDb = other.pathname.replace(/^\/+|\/+$/g, "");
      const otherSchema = safeSchemaIdentifier(other.searchParams.get("schema"));
      if (otherHost === hostname && otherDb === databaseName && otherSchema === schema) {
        if (!rejectSamePublicOnly || schema === "public") return null;
      }
    } catch {}
  }

  let fingerprint = "";
  try {
    fingerprint = computeConnectionFingerprint({ host: hostname, port, database: databaseName, schema });
  } catch {
    fingerprint = `${hostname}:${port}/${databaseName}?schema=${schema}`;
  }

  return { rawUrl, hostname, port, databaseName, schema, fingerprint };
}

function isTelemetryStale(health: ClientHealthSnapshot, forceRefresh?: boolean): boolean {
  if (forceRefresh) return true;
  if (!health.checkedAt) return true;
  const checkedMs = Date.parse(health.checkedAt);
  if (Number.isNaN(checkedMs)) return true;
  if (checkedMs < MODULE_BOOT_AT) return true;
  if (
    health.status !== "OFFLINE" &&
    (health.customerCount === null || health.activeLoanCount === null || health.paymentCount === null)
  ) {
    return true;
  }
  return Date.now() - checkedMs > TELEMETRY_CACHE_TTL_MS;
}

export async function getPlatformSuperControlData(options?: {
  includeLiveTelemetry?: boolean;
  forceRefresh?: boolean;
}): Promise<PlatformSuperControlPayload> {
  const includeLiveTelemetry = options?.includeLiveTelemetry ?? true;
  const forceRefresh = options?.forceRefresh ?? false;

  const [broadcast, recentActivity] = await Promise.all([
    getGlobalBroadcastBanner(),
    getPlatformAdminActivityTrail(),
  ]);

  const cards: FleetClientCardData[] = [];
  const probeTargets = new Map<string, { url: string; schema: string }>();
  const primaryTarget = resolvePrimaryEnvDatabaseTarget();
  let primaryAlreadyInControlDb = false;

  if (isControlDbConfigured()) {
    const control = getControlPrisma();
    const dbClients = await control.client.findMany({
      orderBy: [{ isLegacyProduction: "desc" }, { createdAt: "asc" }],
      select: {
        id: true,
        slug: true,
        legalName: true,
        status: true,
        isLegacyProduction: true,
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
        smartVoiceEnabled: true,
        ownerIndex: { select: { emailNormalized: true, ownerName: true } },
        branding: { select: { businessDisplayName: true } },
        databaseCredential: {
          select: {
            connectionFingerprint: true,
            encryptedUrl: true,
            iv: true,
            authTag: true,
            keyVersion: true,
            hostSanitized: true,
            databaseNameSanitized: true,
            schemaSanitized: true,
            lastValidatedAt: true,
          },
        },
      },
    });

    const enriched = await Promise.all(
      dbClients.map(async (c) => {
        const [controls, health, errorLogs] = await Promise.all([
          getClientControlConfig(c.id),
          getClientHealthSnapshot(c.id),
          getClientErrorLogs(c.id),
        ]);
        const host = c.databaseCredential?.hostSanitized ?? "ep-****.neon.tech";
        const dbName = c.databaseCredential?.databaseNameSanitized ?? "neondb";
        const schemaName = c.databaseCredential?.schemaSanitized ?? "public";

        const isPrimaryMatch =
          c.isLegacyProduction ||
          c.slug === "siva-client-1" ||
          c.slug === "siva-thul-finance" ||
          Boolean(
            primaryTarget &&
              (c.databaseCredential?.connectionFingerprint === primaryTarget.fingerprint ||
                (host.toLowerCase() === primaryTarget.hostname &&
                  dbName === primaryTarget.databaseName &&
                  schemaName === primaryTarget.schema)),
          );

        if (isPrimaryMatch) {
          primaryAlreadyInControlDb = true;
        }

        if (c.databaseCredential?.encryptedUrl && c.databaseCredential.iv && c.databaseCredential.authTag) {
          try {
            const decryptedUrl = decryptClientDatabaseUrl(
              {
                encryptedUrl: c.databaseCredential.encryptedUrl,
                iv: c.databaseCredential.iv,
                authTag: c.databaseCredential.authTag,
                keyVersion: c.databaseCredential.keyVersion,
              },
              c.id,
            );
            probeTargets.set(c.id, { url: decryptedUrl, schema: schemaName });
          } catch {
            // Credential unavailable for auto-ping; will surface when pinged
          }
        }

        const baseName = c.branding?.businessDisplayName || c.legalName;
        const resolvedName = controls.displayNameOverride?.trim()
          ? controls.displayNameOverride.trim()
          : isPrimaryMatch
            ? resolvePrimaryDisplayName(null, health.businessName || baseName)
            : baseName;

        return {
          id: c.id,
          slug: c.slug,
          name: resolvedName,
          isPrimaryEnvClient: isPrimaryMatch,
          isDemoSandbox: false,
          status: c.status,
          ownerEmail: c.ownerIndex?.emailNormalized ?? null,
          ownerName: c.ownerIndex?.ownerName ?? null,
          maskedHost: maskDatabaseHost(host),
          maskedUrl: `postgresql://****:****@${maskDatabaseHost(host)}/${dbName}?schema=${schemaName}&sslmode=require`,
          databaseName: dbName,
          schemaName,
          enableThavanai: c.enableThavanai,
          enableMonthlyVatti: c.enableMonthlyVatti,
          enableWeeklyRunVati: c.enableWeeklyRunVati,
          smartVoiceEnabled: Boolean(c.smartVoiceEnabled),
          controls,
          health,
          storage: formatNeonStorageMb(health.usedBytes),
          subscription: computeSubscriptionStatus(controls),
          errorLogs,
        } satisfies FleetClientCardData;
      }),
    );

    cards.push(...enriched);
  }

  // Ensure primary DATABASE_URL tenant is always visible & governable even if not attached into Control DB
  if (primaryTarget && !primaryAlreadyInControlDb) {
    const [primaryControls, primaryHealth, primaryErrors] = await Promise.all([
      getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID),
      getClientHealthSnapshot(PRIMARY_VIRTUAL_CLIENT_ID),
      getClientErrorLogs(PRIMARY_VIRTUAL_CLIENT_ID),
    ]);
    probeTargets.set(PRIMARY_VIRTUAL_CLIENT_ID, {
      url: primaryTarget.rawUrl,
      schema: primaryTarget.schema,
    });
    cards.unshift({
      id: PRIMARY_VIRTUAL_CLIENT_ID,
      slug: "siva-thul-finance",
      name: resolvePrimaryDisplayName(primaryControls.displayNameOverride, primaryHealth.businessName),
      isPrimaryEnvClient: true,
      isDemoSandbox: false,
      status: "ACTIVE",
      ownerEmail: "Primary DATABASE_URL",
      ownerName: "Primary Tenant",
      maskedHost: maskDatabaseHost(primaryTarget.hostname),
      maskedUrl: maskDatabaseUrl(primaryTarget.rawUrl),
      databaseName: primaryTarget.databaseName,
      schemaName: primaryTarget.schema,
      enableThavanai: primaryControls.enableThavanai ?? true,
      enableMonthlyVatti: primaryControls.enableMonthlyVatti ?? true,
      enableWeeklyRunVati: primaryControls.enableWeeklyRunVati ?? true,
      smartVoiceEnabled: Boolean(primaryControls.smartVoiceEnabled),
      controls: primaryControls,
      health: primaryHealth,
      storage: formatNeonStorageMb(primaryHealth.usedBytes),
      subscription: computeSubscriptionStatus(primaryControls),
      errorLogs: primaryErrors,
    });
  }

  // Auto-load live read-only telemetry in parallel across all real production clients
  if (includeLiveTelemetry && cards.length > 0) {
    await Promise.allSettled(
      cards.map(async (card) => {
        const target = probeTargets.get(card.id);
        if (!target || !isTelemetryStale(card.health, forceRefresh)) return;
        try {
          const fresh = await runReadOnlyClientProbe(target.url, target.schema, false, card.id);
          card.health = fresh;
          card.storage = formatNeonStorageMb(fresh.usedBytes);
          if (card.id === PRIMARY_VIRTUAL_CLIENT_ID) {
            card.name = resolvePrimaryDisplayName(card.controls.displayNameOverride, fresh.businessName);
          }
          await saveClientHealthSnapshot(card.id, fresh);
          if (fresh.errorSummary) {
            card.errorLogs = await getClientErrorLogs(card.id);
          }
        } catch (err) {
          const safeMsg = sanitizeLogMessage(err instanceof Error ? err.message : "Database ping failed");
          const offline: ClientHealthSnapshot = {
            ...card.health,
            status: "OFFLINE",
            checkedAt: new Date().toISOString(),
            errorSummary: safeMsg.slice(0, 180),
          };
          card.health = offline;
          card.storage = formatNeonStorageMb(offline.usedBytes);
          await saveClientHealthSnapshot(card.id, offline);
        }
      }),
    );
  }

  // Build isolated Demo Sandbox card separately (never counted in production Total Clients)
  let demoSandbox: FleetClientCardData | null = null;
  try {
    const demoUrl = validateDemoDatabaseUrl();
    const parsedDemo = new URL(demoUrl);
    const [demoControls, demoHealth, demoErrors] = await Promise.all([
      getClientControlConfig(DEMO_VIRTUAL_CLIENT_ID),
      getClientHealthSnapshot(DEMO_VIRTUAL_CLIENT_ID),
      getClientErrorLogs(DEMO_VIRTUAL_CLIENT_ID),
    ]);
    demoSandbox = {
      id: DEMO_VIRTUAL_CLIENT_ID,
      slug: "demo",
      name: "Demo Workspace (Isolated)",
      isDemoSandbox: true,
      status: "ACTIVE",
      ownerEmail: "demo@thavanai.local",
      ownerName: "Anonymous Demo Sandbox",
      maskedHost: maskDatabaseHost(parsedDemo.hostname),
      maskedUrl: maskDatabaseUrl(demoUrl),
      databaseName: parsedDemo.pathname.replace(/^\/+/, "") || "neondb",
      schemaName: "public",
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      smartVoiceEnabled: true,
      controls: demoControls,
      health: demoHealth,
      storage: formatNeonStorageMb(demoHealth.usedBytes),
      subscription: { status: "ACTIVE", daysLeft: null, label: "Sandbox" },
      errorLogs: demoErrors,
    };
  } catch {
    // Demo DB not configured in this environment
  }

  const healthyDbs = cards.filter((c) => c.health.status === "HEALTHY").length;
  const activeAlerts = cards.filter(
    (c) => c.health.status === "OFFLINE" || c.errorLogs.length > 0 || c.controls.maintenanceMode,
  ).length;
  const billingHolds = cards.filter((c) => c.controls.billingHold).length;

  return {
    fleetSummary: {
      totalClients: cards.length,
      healthyDbs,
      activeAlerts,
      billingHolds,
    },
    broadcast,
    clients: cards,
    demoSandbox,
    recentActivity,
  };
}

export async function pingAndRefreshClientHealth(
  clientId: string,
  actor: { id: string; email: string; name: string },
  ipAddress?: string | null,
): Promise<{
  ok: boolean;
  health: ClientHealthSnapshot;
  storage: ReturnType<typeof formatNeonStorageMb>;
  errorLogs: ClientErrorLogEntry[];
  resolvedName?: string;
}> {
  let targetUrl: string;
  let schemaName = "public";
  let targetName = "Demo Workspace";
  const isDemo = clientId === DEMO_VIRTUAL_CLIENT_ID;
  const isPrimary = clientId === PRIMARY_VIRTUAL_CLIENT_ID;

  if (isDemo) {
    targetUrl = validateDemoDatabaseUrl();
  } else if (isPrimary) {
    const primary = resolvePrimaryEnvDatabaseTarget();
    if (!primary) {
      throw new Error("Primary DATABASE_URL is not configured.");
    }
    targetUrl = primary.rawUrl;
    schemaName = primary.schema;
    const controls = await getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID);
    const cachedHealth = await getClientHealthSnapshot(PRIMARY_VIRTUAL_CLIENT_ID);
    targetName = resolvePrimaryDisplayName(controls.displayNameOverride, cachedHealth.businessName);
  } else {
    const control = getControlPrisma();
    const row = await control.client.findUnique({
      where: { id: clientId },
      select: {
        id: true,
        legalName: true,
        branding: { select: { businessDisplayName: true } },
        databaseCredential: {
          select: {
            encryptedUrl: true,
            iv: true,
            authTag: true,
            keyVersion: true,
            schemaSanitized: true,
          },
        },
      },
    });
    if (!row || !row.databaseCredential) {
      throw new Error("Client database credential not found.");
    }
    targetName = row.branding?.businessDisplayName || row.legalName;
    schemaName = row.databaseCredential.schemaSanitized;
    targetUrl = decryptClientDatabaseUrl(row.databaseCredential, row.id);
    evictClientPrismaPool(clientId);
    invalidateSettingsCache(clientId);
  }

  try {
    const health = await runReadOnlyClientProbe(targetUrl, schemaName, isDemo, clientId);
    await saveClientHealthSnapshot(clientId, health);
    let resolvedName: string | undefined;
    if (isPrimary) {
      const controls = await getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID);
      resolvedName = resolvePrimaryDisplayName(controls.displayNameOverride, health.businessName);
      targetName = resolvedName;
    }
    await recordPlatformAdminActivity({
      actorEmail: actor.email,
      actorName: actor.name,
      targetClientId: isDemo || isPrimary ? null : clientId,
      targetClientName: targetName,
      action: "CLIENT_HEALTH_PING",
      summary: `Wake & health ping: ${health.status} (${health.latencyMs ?? 0}ms)`,
    });
    const errorLogs = await getClientErrorLogs(clientId);
    return { ok: true, health, storage: formatNeonStorageMb(health.usedBytes), errorLogs, resolvedName };
  } catch (err) {
    const safeMsg = sanitizeLogMessage(err instanceof Error ? err.message : "Database ping failed");
    const offline: ClientHealthSnapshot = {
      ...DEFAULT_CLIENT_HEALTH,
      status: "OFFLINE",
      checkedAt: new Date().toISOString(),
      errorSummary: safeMsg.slice(0, 180),
    };
    await saveClientHealthSnapshot(clientId, offline);
    await recordClientErrorSafe(clientId, "health-ping", safeMsg);
    if (!isDemo && !isPrimary && isControlDbConfigured()) {
      await getControlPrisma()
        .platformAuditLog.create({
          data: {
            platformAdminId: actor.id,
            targetClientId: clientId,
            action: "CLIENT_PROVISION_STEP_FAILED",
            metadata: { event: "HEALTH_PING_FAILED", summary: safeMsg.slice(0, 180) },
            ipAddress: ipAddress ?? null,
          },
        })
        .catch(() => {});
    }
    const errorLogs = await getClientErrorLogs(clientId);
    return { ok: false, health: offline, storage: formatNeonStorageMb(null), errorLogs };
  }
}

export async function testClientDatabaseConnection(
  clientId: string,
  rawUrl: string,
): Promise<{
  ok: boolean;
  message: string;
  latencyMs?: number;
  maskedHost?: string;
}> {
  const validated = await validateDnsAndConnectionSecurity(rawUrl);

  const control = getControlPrisma();
  const duplicate = await control.clientDatabaseCredential.findUnique({
    where: { connectionFingerprint: validated.connectionFingerprint },
    select: { clientId: true },
  });
  if (duplicate && duplicate.clientId !== clientId) {
    return {
      ok: false,
      message: "This database target is already attached to another client workspace.",
    };
  }

  const startedAt = Date.now();
  const pool = new Pool({
    connectionString: validated.normalizedUrl,
    connectionTimeoutMillis: 5_000,
  });

  try {
    const latencyMs = await withTimeout(
      (async () => {
        const client = await pool.connect();
        try {
          await client.query("SET statement_timeout = 4500");
          await client.query("SELECT 1 AS ok");
          const schema = safeSchemaIdentifier(validated.schemaSanitized);
          const tblCheck = await client.query<{ cnt: string | number }>(
            `SELECT COUNT(*)::int AS cnt FROM pg_tables WHERE schemaname = $1 AND tablename IN ('Customer', 'Loan', 'Payment')`,
            [schema],
          );
          if (Number(tblCheck.rows[0]?.cnt ?? 0) < 3) {
            throw new Error(`Schema "${schema}" does not contain the required finance tables.`);
          }
          return Math.max(1, Date.now() - startedAt);
        } finally {
          client.release();
        }
      })(),
      5_500,
      "Connection test",
    );

    const maskedHost = maskDatabaseHost(validated.hostSanitized);
    await saveDbConnectionTestProof(clientId, validated.normalizedUrl, latencyMs, maskedHost);
    return {
      ok: true,
      message: `Connection verified (${latencyMs}ms) on ${maskedHost}. You can now save the new DB URL.`,
      latencyMs,
      maskedHost,
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function rotateClientDatabaseUrl(
  clientId: string,
  rawUrl: string,
  actor: { id: string; email: string; name: string },
  ipAddress?: string | null,
): Promise<{ ok: boolean; message: string; maskedUrl?: string; lastDbRotatedAt?: string }> {
  if (clientId === PRIMARY_VIRTUAL_CLIENT_ID) {
    return {
      ok: false,
      message:
        "SIVA_Client 1 uses the host DATABASE_URL environment variable. Update DATABASE_URL in hosting settings or attach it via Attach Existing DB.",
    };
  }
  const validated = parseAndCheckTargetSyntax(rawUrl);
  const tested = await verifyDbConnectionTestProof(clientId, validated.normalizedUrl);
  if (!tested) {
    return {
      ok: false,
      message: "Run a passing 'Test Connection' check for this exact database URL before saving.",
    };
  }

  const control = getControlPrisma();
  const clientRow = await control.client.findUnique({
    where: { id: clientId },
    select: {
      id: true,
      legalName: true,
      branding: { select: { businessDisplayName: true } },
    },
  });
  if (!clientRow) {
    return { ok: false, message: "Client not found." };
  }

  const duplicate = await control.clientDatabaseCredential.findUnique({
    where: { connectionFingerprint: validated.connectionFingerprint },
    select: { clientId: true },
  });
  if (duplicate && duplicate.clientId !== clientId) {
    return { ok: false, message: "Database target is already registered to a different client." };
  }

  const dnsValidated = await validateDnsAndConnectionSecurity(rawUrl);
  const encrypted = encryptClientDatabaseUrl(dnsValidated.normalizedUrl, clientId);
  const nowIso = new Date().toISOString();

  await control.$transaction([
    control.clientDatabaseCredential.update({
      where: { clientId },
      data: {
        connectionFingerprint: dnsValidated.connectionFingerprint,
        encryptedUrl: encrypted.encryptedUrl,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        keyVersion: encrypted.keyVersion,
        hostSanitized: dnsValidated.hostSanitized,
        databaseNameSanitized: dnsValidated.databaseNameSanitized,
        schemaSanitized: dnsValidated.schemaSanitized,
        lastValidatedAt: new Date(),
        lastValidatedResolvedIps: dnsValidated.resolvedIps,
      },
    }),
    control.platformAuditLog.create({
      data: {
        platformAdminId: actor.id,
        targetClientId: clientId,
        action: "CLIENT_DB_ROTATED",
        metadata: {
          hostMasked: maskDatabaseHost(dnsValidated.hostSanitized),
          database: dnsValidated.databaseNameSanitized,
          schema: dnsValidated.schemaSanitized,
        },
        ipAddress: ipAddress ?? null,
      },
    }),
  ]);

  await updateClientControlConfig(clientId, { lastDbRotatedAt: nowIso });
  evictClientPrismaPool(clientId);
  invalidateSettingsCache(clientId);

  const clientName = clientRow.branding?.businessDisplayName || clientRow.legalName;
  await recordPlatformAdminActivity({
    actorEmail: actor.email,
    actorName: actor.name,
    targetClientId: clientId,
    targetClientName: clientName,
    action: "CLIENT_DB_ROTATED",
    summary: `Rotated DB connection to ${maskDatabaseHost(dnsValidated.hostSanitized)}`,
  });

  return {
    ok: true,
    message: "Database URL rotated securely and connection pool refreshed.",
    maskedUrl: maskDatabaseUrl(dnsValidated.normalizedUrl),
    lastDbRotatedAt: nowIso,
  };
}

export async function exportSafeClientSnapshot(clientId: string) {
  let clientMeta: {
    id: string;
    slug: string;
    name: string;
    status: string;
    features: {
      enableThavanai: boolean;
      enableMonthlyVatti: boolean;
      enableWeeklyRunVati: boolean;
      smartVoiceEnabled: boolean;
    };
  };
  let tenantPrisma: typeof productionPrisma;

  if (clientId === PRIMARY_VIRTUAL_CLIENT_ID) {
    const primary = resolvePrimaryEnvDatabaseTarget();
    if (!primary) return null;
    const [controls, cachedHealth] = await Promise.all([
      getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID),
      getClientHealthSnapshot(PRIMARY_VIRTUAL_CLIENT_ID),
    ]);
    clientMeta = {
      id: PRIMARY_VIRTUAL_CLIENT_ID,
      slug: "siva-thul-finance",
      name: resolvePrimaryDisplayName(controls.displayNameOverride, cachedHealth.businessName),
      status: "ACTIVE",
      features: {
        enableThavanai: controls.enableThavanai ?? true,
        enableMonthlyVatti: controls.enableMonthlyVatti ?? true,
        enableWeeklyRunVati: controls.enableWeeklyRunVati ?? true,
        smartVoiceEnabled: Boolean(controls.smartVoiceEnabled),
      },
    };
    tenantPrisma = productionPrisma;
  } else {
    const control = getControlPrisma();
    const clientRow = await control.client.findUnique({
      where: { id: clientId },
      select: {
        id: true,
        slug: true,
        legalName: true,
        status: true,
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
        smartVoiceEnabled: true,
        branding: { select: { businessDisplayName: true } },
      },
    });
    if (!clientRow) return null;
    clientMeta = {
      id: clientRow.id,
      slug: clientRow.slug,
      name: clientRow.branding?.businessDisplayName || clientRow.legalName,
      status: clientRow.status,
      features: {
        enableThavanai: clientRow.enableThavanai,
        enableMonthlyVatti: clientRow.enableMonthlyVatti,
        enableWeeklyRunVati: clientRow.enableWeeklyRunVati,
        smartVoiceEnabled: Boolean(clientRow.smartVoiceEnabled),
      },
    };
    tenantPrisma = await getClientPrisma(clientId);
  }

  // Strictly read-only SELECT queries; never query Admin, passwordHash, or tracking tokens.
  const [customerCount, activeLoanCount, totalLoanCount, postedPaymentCount, customers, loans, payments, settings] =
    await Promise.all([
      tenantPrisma.customer.count(),
      tenantPrisma.loan.count({ where: { status: "ACTIVE" } }),
      tenantPrisma.loan.count(),
      tenantPrisma.payment.count({ where: { status: "POSTED" } }),
      tenantPrisma.customer.findMany({
        orderBy: { createdAt: "desc" },
        take: 1000,
        select: {
          id: true,
          code: true,
          fullName: true,
          mobile: true,
          alternateMobile: true,
          address: true,
          archivedAt: true,
          createdAt: true,
        },
      }),
      tenantPrisma.loan.findMany({
        orderBy: { createdAt: "desc" },
        take: 1000,
        select: {
          id: true,
          reference: true,
          customerId: true,
          category: true,
          status: true,
          frequency: true,
          nominalAmount: true,
          deductionAmount: true,
          netDisbursed: true,
          totalRepayment: true,
          installmentAmount: true,
          installmentCount: true,
          interestRate: true,
          interestType: true,
          startDate: true,
          firstDueDate: true,
          createdAt: true,
        },
      }),
      tenantPrisma.payment.findMany({
        orderBy: { paidAt: "desc" },
        take: 1000,
        select: {
          id: true,
          receiptNumber: true,
          loanId: true,
          customerId: true,
          amount: true,
          principalAmount: true,
          interestAmount: true,
          mode: true,
          status: true,
          paidAt: true,
        },
      }),
      tenantPrisma.appSettings.findUnique({
        where: { id: "singleton" },
        select: { businessName: true, currency: true, timezone: true },
      }),
    ]);

  return {
    exportedAt: new Date().toISOString(),
    readOnlySnapshot: true,
    client: clientMeta,
    settings,
    counts: {
      customers: customerCount,
      activeLoans: activeLoanCount,
      totalLoans: totalLoanCount,
      postedPayments: postedPaymentCount,
    },
    records: {
      customers,
      loans: loans.map((l) => ({
        ...l,
        nominalAmount: l.nominalAmount.toString(),
        deductionAmount: l.deductionAmount.toString(),
        netDisbursed: l.netDisbursed.toString(),
        totalRepayment: l.totalRepayment.toString(),
        installmentAmount: l.installmentAmount.toString(),
        interestRate: l.interestRate ? l.interestRate.toString() : null,
      })),
      payments: payments.map((p) => ({
        ...p,
        amount: p.amount.toString(),
        principalAmount: p.principalAmount.toString(),
        interestAmount: p.interestAmount.toString(),
      })),
    },
  };
}
