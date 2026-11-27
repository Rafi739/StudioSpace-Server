import dns from "node:dns";
import { isIP } from "node:net";
import mongoose from "mongoose";
import { MongoClient } from "mongodb";

const mongoUri = process.env.MONGODB_URI ?? "";

if (!mongoUri) {
  throw new Error("MONGODB_URI must be set.");
}

const configuredDnsServers = process.env.MONGODB_DNS_SERVERS?.trim();
if (configuredDnsServers) {
  const dnsServers = configuredDnsServers.split(",").map((server) => server.trim());
  if (dnsServers.some((server) => isIP(server) === 0)) {
    throw new Error("MONGODB_DNS_SERVERS must contain comma-separated DNS server IP addresses.");
  }
  dns.setServers(dnsServers);
}

export const mongoClient = new MongoClient(mongoUri);

export const databaseName =
  process.env.MONGODB_DATABASE ?? "studiospace";

function getNestedErrors(error: unknown): Error[] {
  const pending: unknown[] = [error];
  const seen = new Set<Error>();
  const errors: Error[] = [];

  while (pending.length > 0) {
    const current = pending.shift();
    if (!(current instanceof Error) || seen.has(current)) continue;
    seen.add(current);
    errors.push(current);

    if (current.cause !== undefined) pending.push(current.cause);
    if ("reason" in current && typeof current.reason === "object" && current.reason !== null) {
      if (current.reason instanceof Error) pending.push(current.reason);
      if (
        "servers" in current.reason &&
        current.reason.servers instanceof Map
      ) {
        for (const server of current.reason.servers.values()) {
          if (typeof server === "object" && server !== null && "error" in server) {
            pending.push(server.error);
          }
        }
      }
    }
  }
  return errors;
}

function getErrorCode(error: unknown): string | undefined {
  for (const nested of getNestedErrors(error)) {
    if ("code" in nested && typeof nested.code === "string") return nested.code;
  }
  return undefined;
}

function isSrvDnsRefused(error: unknown): boolean {
  for (const current of getNestedErrors(error)) {
    if (
      "code" in current &&
      current.code === "ECONNREFUSED" &&
      "hostname" in current &&
      typeof current.hostname === "string" &&
      current.hostname.startsWith("_mongodb._tcp.")
    ) {
      return true;
    }
  }
  return false;
}

function connectionError(stage: string, error: unknown): Error {
  if (isSrvDnsRefused(error)) {
    return new Error(
      `MongoDB ${stage} failed: Node.js could not reach its DNS resolver for the Atlas SRV record. ` +
      "Check the system DNS resolver, or set MONGODB_DNS_SERVERS to comma-separated DNS server IPs. " +
      "Connection details are omitted to protect credentials.",
    );
  }

  const code = getErrorCode(error);
  if (code?.startsWith("ERR_SSL_")) {
    return new Error(
      `MongoDB ${stage} failed (${code}): the TLS handshake to MongoDB failed. ` +
      "Check outbound network or proxy TLS handling, then verify Atlas Network Access. " +
      "Connection details are omitted to protect credentials.",
    );
  }

  const detail = code ?? (error instanceof Error ? error.name : undefined);
  return new Error(
    `MongoDB ${stage} failed${detail ? ` (${detail})` : ""}. ` +
    "Check MONGODB_URI, Atlas Network Access, and DNS connectivity. " +
    "Connection details are omitted to protect credentials.",
  );
}

export async function connectDatabase(): Promise<void> {
  try {
    await mongoose.connect(mongoUri, {
      dbName: databaseName,
    });
  } catch (error) {
    throw connectionError("Mongoose connection", error);
  }

  try {
    await mongoClient.connect();
  } catch (error) {
    throw connectionError("authentication database connection", error);
  }
}

export function getDatabase() {
  return mongoClient.db(databaseName);
}