import dns from "node:dns/promises";
import net from "node:net";
import { computeConnectionFingerprint } from "@/lib/crypto/client-credentials";
import { sanitizeLogMessage } from "@/lib/errors";

export interface ValidatedDatabaseTarget {
  normalizedUrl: string;
  hostSanitized: string;
  portSanitized: string;
  databaseNameSanitized: string;
  schemaSanitized: string;
  connectionFingerprint: string;
  resolvedIps: string[];
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return -1;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inIpv4Cidr(ipInt: number, base: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (ipInt < 0 || baseInt < 0) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isForbiddenIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return (
      inIpv4Cidr(n, "0.0.0.0", 8) || // "This" network
      inIpv4Cidr(n, "10.0.0.0", 8) || // RFC1918 private
      inIpv4Cidr(n, "100.64.0.0", 10) || // CGNAT
      inIpv4Cidr(n, "127.0.0.0", 8) || // Loopback
      inIpv4Cidr(n, "169.254.0.0", 16) || // Link-local / cloud metadata
      inIpv4Cidr(n, "172.16.0.0", 12) || // RFC1918 private
      inIpv4Cidr(n, "192.0.0.0", 24) || // IETF protocol assignments
      inIpv4Cidr(n, "192.0.2.0", 24) || // TEST-NET-1
      inIpv4Cidr(n, "192.168.0.0", 16) || // RFC1918 private
      inIpv4Cidr(n, "198.18.0.0", 15) || // Benchmarking
      inIpv4Cidr(n, "198.51.100.0", 24) || // TEST-NET-2
      inIpv4Cidr(n, "203.0.113.0", 24) || // TEST-NET-3
      inIpv4Cidr(n, "224.0.0.0", 4) || // Multicast
      inIpv4Cidr(n, "240.0.0.0", 4) // Reserved
    );
  }

  if (net.isIPv6(ip)) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("::ffff:")) {
      return isForbiddenIpAddress(ip.slice("::ffff:".length));
    }
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // ULA fc00::/7
    if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) return true; // fe80::/10
    if (ip.startsWith("ff")) return true; // Multicast ff00::/8
    if (ip.startsWith("2001:db8:")) return true; // Documentation
    return false;
  }

  return true;
}

export function parseAndCheckTargetSyntax(rawUrl: string): Omit<ValidatedDatabaseTarget, "resolvedIps"> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid PostgreSQL connection URL format.");
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error("Only postgresql:// or postgres:// connections are permitted.");
  }
  if (!parsed.hostname || parsed.hostname.includes(",")) {
    throw new Error("A single valid database hostname is required.");
  }
  if (!parsed.username || !parsed.password) {
    throw new Error("Database credentials (username and password) are required in the connection URL.");
  }

  const dbName = parsed.pathname.replace(/^\/+/, "");
  if (!dbName || dbName.includes("/")) {
    throw new Error("A valid PostgreSQL database name path is required.");
  }

  const schemaParam = parsed.searchParams.get("schema")?.trim() || "public";
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(schemaParam)) {
    throw new Error("Database schema parameter contains invalid characters.");
  }

  const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
  if (sslMode === "disable" || sslMode === "allow" || sslMode === "prefer") {
    throw new Error("TLS/SSL is mandatory (sslmode=require or sslmode=verify-full).");
  }
  if (!sslMode) {
    parsed.searchParams.set("sslmode", "require");
  }

  const hostnameLower = parsed.hostname.toLowerCase();
  if (hostnameLower === "localhost" || hostnameLower.endsWith(".localhost") || hostnameLower.endsWith(".local")) {
    throw new Error("Loopback and local-network hostnames are blocked.");
  }
  if (net.isIP(hostnameLower) && isForbiddenIpAddress(hostnameLower)) {
    throw new Error("Private, loopback, link-local, or reserved database IP addresses are blocked.");
  }

  const port = parsed.port || "5432";
  if (!parsed.searchParams.has("connect_timeout")) parsed.searchParams.set("connect_timeout", "10");
  if (!parsed.searchParams.has("pool_timeout")) parsed.searchParams.set("pool_timeout", "20");
  if (!parsed.searchParams.has("connection_limit")) parsed.searchParams.set("connection_limit", "3");
  if ((hostnameLower.includes("-pooler.") || hostnameLower.includes(".pooler.")) && !parsed.searchParams.has("pgbouncer")) {
    parsed.searchParams.set("pgbouncer", "true");
  }

  // Prevent silently registering Control DB or Demo DB public schema as a real client database
  for (const [label, forbiddenRaw] of [
    ["CONTROL_DATABASE_URL", process.env.CONTROL_DATABASE_URL?.trim()],
    ["DEMO_DATABASE_URL", process.env.DEMO_DATABASE_URL?.trim()],
  ] as const) {
    if (!forbiddenRaw) continue;
    try {
      const f = new URL(forbiddenRaw);
      const fDb = f.pathname.replace(/^\/+/, "");
      const fSchema = f.searchParams.get("schema")?.trim() || "public";
      if (f.hostname.toLowerCase() === hostnameLower && fDb === dbName && fSchema === schemaParam) {
        throw new Error(`Target database cannot match ${label} (${fSchema} schema).`);
      }
      if (label === "DEMO_DATABASE_URL" && f.hostname.toLowerCase() === hostnameLower && schemaParam === "public") {
        throw new Error("Demo DB public schema cannot be registered as a live client database.");
      }
    } catch (err) {
      if (err instanceof Error && (err.message.includes("Target database") || err.message.includes("Demo DB"))) {
        throw err;
      }
    }
  }

  const connectionFingerprint = computeConnectionFingerprint({
    host: hostnameLower,
    port,
    database: dbName,
    schema: schemaParam,
  });

  return {
    normalizedUrl: parsed.toString(),
    hostSanitized: hostnameLower,
    portSanitized: port,
    databaseNameSanitized: dbName,
    schemaSanitized: schemaParam,
    connectionFingerprint,
  };
}

/**
 * Resolves DNS A/AAAA records for the target database host and verifies every returned IP
 * is public (blocking SSRF and private/metadata ranges).
 */
export async function validateDnsAndConnectionSecurity(rawUrl: string): Promise<ValidatedDatabaseTarget> {
  const base = parseAndCheckTargetSyntax(rawUrl);

  if (net.isIP(base.hostSanitized)) {
    if (isForbiddenIpAddress(base.hostSanitized)) {
      throw new Error("Blocked non-public database IP address.");
    }
    return { ...base, resolvedIps: [base.hostSanitized] };
  }

  let records: { address: string; family: number }[];
  try {
    records = await dns.lookup(base.hostSanitized, { all: true, verbatim: true });
  } catch (err) {
    throw new Error(
      `Could not resolve database hostname (${sanitizeLogMessage(err instanceof Error ? err.message : "DNS error")}).`,
    );
  }

  if (!records || records.length === 0) {
    throw new Error("Database hostname resolved to zero IP addresses.");
  }

  const resolvedIps: string[] = [];
  for (const record of records) {
    if (isForbiddenIpAddress(record.address)) {
      throw new Error("Database hostname resolved to a forbidden private or reserved IP range.");
    }
    resolvedIps.push(record.address);
  }

  return { ...base, resolvedIps };
}
