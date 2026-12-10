import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";

const WEBHOOK_TIMEOUT_MS = 3_000;

const METADATA_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.goog",
]);

export type IpFamily = 4 | 6;

export type ResolvedAddress = {
  address: string;
  family: IpFamily;
};

export type PublicWebhookTarget = {
  href: string;
  addresses: readonly ResolvedAddress[];
};

export type VetWebhookResult =
  | { ok: true; target: PublicWebhookTarget }
  | { ok: false; reason: "invalid" | "blocked" };

export type AddressLookup = (hostname: string) => Promise<readonly ResolvedAddress[]>;

export async function lookupPublicAddresses(hostname: string): Promise<ResolvedAddress[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.flatMap((record) => {
    if (record.family !== 4 && record.family !== 6) return [];
    return [{ address: record.address, family: record.family }];
  });
}

export const webhookRuntime: {
  lookup: AddressLookup;
  request: (
    target: PublicWebhookTarget,
    body: string,
    signal?: AbortSignal,
  ) => Promise<{ status: number }>;
} = {
  lookup: lookupPublicAddresses,
  request: sendWebhookRequest,
};

export function isBlockedAddress(address: string): boolean {
  const bare = address.split("%", 1)[0] ?? "";
  if (isIP(bare) === 4) return blockedIpv4(bare);
  if (isIP(bare) === 6) return blockedIpv6(bare);
  return true;
}

export async function vetWebhookUrl(
  raw: string,
  resolve: AddressLookup = webhookRuntime.lookup,
  signal?: AbortSignal,
): Promise<VetWebhookResult> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "invalid" };
  }

  const literal = literalAddress(url.hostname);
  if (literal) {
    const family = isIP(literal);
    if (family !== 4 && family !== 6) return { ok: false, reason: "blocked" };
    if (isBlockedAddress(literal)) return { ok: false, reason: "blocked" };
    return {
      ok: true,
      target: { href: url.href, addresses: [{ address: literal, family }] },
    };
  }

  if (blockedHostname(url.hostname)) return { ok: false, reason: "blocked" };

  let addresses: readonly ResolvedAddress[];
  try {
    addresses = await resolveWithin(resolve, url.hostname, signal);
  } catch {
    return { ok: false, reason: "blocked" };
  }
  if (addresses.length === 0 || addresses.some((entry) => isBlockedAddress(entry.address))) {
    return { ok: false, reason: "blocked" };
  }
  return { ok: true, target: { href: url.href, addresses } };
}

export function sendWebhookRequest(
  target: PublicWebhookTarget,
  body: string,
  signal: AbortSignal = AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
): Promise<{ status: number }> {
  if (target.addresses.length === 0) {
    return Promise.reject(new Error("Webhook target has no address."));
  }
  const url = new URL(target.href);
  const bodyBuffer = Buffer.from(body);
  const transport = url.protocol === "https:" ? https : http;
  const hostname = bracketless(url.hostname);
  const options: https.RequestOptions = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": bodyBuffer.length,
    },
    lookup: pinnedLookup(target.addresses),
    signal,
  };
  if (isIP(hostname) === 0) options.servername = hostname;

  return new Promise((resolve, reject) => {
    const request = transport.request(url, options, (response) => {
      response.resume();
      resolve({ status: response.statusCode ?? 0 });
    });
    request.on("error", reject);
    request.write(bodyBuffer);
    request.end();
  });
}

export function webhookLogMessage(
  outcome: { delivered: true; url: string } | { delivered: false; status?: number },
): Record<string, unknown> {
  if (outcome.delivered) return { success: true, url: outcome.url };
  if (outcome.status === undefined) return { error: "Webhook request failed." };
  return { error: "Webhook request failed.", status: outcome.status };
}

function resolveWithin(
  resolve: AddressLookup,
  hostname: string,
  signal?: AbortSignal,
): Promise<readonly ResolvedAddress[]> {
  if (!signal) return Promise.resolve(resolve(hostname));
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolvePromise, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(resolve(hostname)).then(
      (addresses) => {
        signal.removeEventListener("abort", onAbort);
        resolvePromise(addresses);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function pinnedLookup(addresses: readonly ResolvedAddress[]): LookupFunction {
  const listed = addresses.map((entry) => ({
    address: entry.address,
    family: entry.family,
  }));
  return (_hostname, options, callback) => {
    if (options.all) {
      callback(null, listed);
      return;
    }
    callback(null, listed[0].address, listed[0].family);
  };
}

function literalAddress(hostname: string): string | null {
  const bare = bracketless(hostname);
  return isIP(bare) === 0 ? null : bare;
}

function bracketless(hostname: string): string {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function blockedHostname(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.$/, "");
  if (!name || name === "localhost" || METADATA_HOSTS.has(name)) return true;
  if (name.endsWith(".localhost") || name.endsWith(".local") || name.endsWith(".internal")) {
    return true;
  }
  return !name.includes(".");
}

function blockedIpv4(address: string): boolean {
  const octets = ipv4Octets(address);
  if (!octets) return true;
  const [first, second] = octets;
  if (first === 0 || first === 10 || first === 127) return true;
  if (first === 169 && second === 254) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 192 && second === 168) return true;
  if (first === 100 && (second & 0xc0) === 64) return true;
  return first >= 224;
}

function blockedIpv6(address: string): boolean {
  const bytes = ipv6ToBytes(address);
  if (!bytes) return true;
  if (bytes.every((byte) => byte === 0)) return true;
  if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) return true;
  if (isPrefix(bytes, [0x00, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0])) return true;
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes[4] === 0x00 &&
    bytes[5] === 0x01
  ) {
    return true;
  }
  const embedded = embeddedIpv4(bytes);
  if (embedded) return blockedIpv4(embedded);
  if ((bytes[0] & 0xfe) === 0xfc) return true;
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true;
  return bytes[0] === 0xff;
}

function embeddedIpv4(bytes: Uint8Array): string | null {
  if (isPrefix(bytes, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff])) {
    return formatIpv4(bytes.subarray(12, 16));
  }
  if (bytes.subarray(0, 12).every((byte) => byte === 0)) {
    return formatIpv4(bytes.subarray(12, 16));
  }
  if (bytes[0] === 0x20 && bytes[1] === 0x02) {
    return formatIpv4(bytes.subarray(2, 6));
  }
  return null;
}

function isPrefix(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.every((value, index) => bytes[index] === value);
}

function formatIpv4(bytes: Uint8Array): string {
  return `${bytes[0]}.${bytes[1]}.${bytes[2]}.${bytes[3]}`;
}

function ipv4Octets(address: string): [number, number, number, number] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => Number(part));
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null;
  return [octets[0], octets[1], octets[2], octets[3]];
}

function ipv6ToBytes(address: string): Uint8Array | null {
  const pieces = address.toLowerCase().split("::");
  if (pieces.length > 2) return null;
  const head = parseGroups(pieces[0] ? pieces[0].split(":") : []);
  const tail = pieces.length === 2 ? parseGroups(pieces[1] ? pieces[1].split(":") : []) : [];
  if (!head || !tail) return null;
  const compressed = pieces.length === 2;
  const groupCount = head.length + tail.length;
  if (!compressed && groupCount !== 8) return null;
  if (compressed && groupCount >= 8) return null;
  const groups = [
    ...head,
    ...Array<number>(compressed ? 8 - groupCount : 0).fill(0),
    ...tail,
  ];
  if (groups.length !== 8) return null;
  const bytes = new Uint8Array(16);
  groups.forEach((group, index) => {
    bytes[index * 2] = group >> 8;
    bytes[index * 2 + 1] = group & 0xff;
  });
  return bytes;
}

function parseGroups(parts: string[]): number[] | null {
  const groups: number[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part.includes(".")) {
      if (index !== parts.length - 1) return null;
      const octets = ipv4Octets(part);
      if (!octets) return null;
      groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      continue;
    }
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}
