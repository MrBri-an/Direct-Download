import "server-only";

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { validateUrlSyntax } from "./url.ts";

export const MAX_REDIRECTS = 3;

export type HostnameAllowlistRule =
  | { type: "exact"; hostname: string }
  | { type: "subdomains"; hostname: string };

export type DnsAddress = Readonly<{
  address: string;
  family: number;
}>;

export type DnsResolver = (hostname: string) => Promise<readonly DnsAddress[]>;

export type DestinationValidationErrorCode =
  | "invalid_url"
  | "hostname_not_allowed"
  | "dns_resolution_failed"
  | "dns_answer_empty"
  | "unsafe_address"
  | "invalid_dns_answer";

export type DestinationValidationResult =
  | {
      ok: true;
      value: {
        normalizedUrl: string;
        hostname: string;
        addresses: readonly DnsAddress[];
      };
    }
  | {
      ok: false;
      error: {
        code: DestinationValidationErrorCode;
        message: string;
      };
    };

const destinationMessages: Record<DestinationValidationErrorCode, string> = {
  invalid_url: "The destination URL is invalid.",
  hostname_not_allowed: "This destination is not allowed.",
  dns_resolution_failed: "The destination could not be resolved safely.",
  dns_answer_empty: "The destination did not resolve to an address.",
  unsafe_address: "The destination resolved to a blocked address.",
  invalid_dns_answer: "The destination returned an invalid address.",
};

function destinationFailure(code: DestinationValidationErrorCode): DestinationValidationResult {
  return { ok: false, error: { code, message: destinationMessages[code] } };
}

function canonicalizeAllowlistHostname(hostname: string): string | null {
  const result = validateUrlSyntax(`https://${hostname}/`);
  return result.ok ? result.value.hostname : null;
}

export function hostnameMatchesAllowlist(
  hostname: string,
  rules: readonly HostnameAllowlistRule[],
): boolean {
  return rules.some((rule) => {
    const allowedHostname = canonicalizeAllowlistHostname(rule.hostname);
    if (!allowedHostname) return false;
    if (rule.type === "exact") return hostname === allowedHostname;
    return hostname.endsWith(`.${allowedHostname}`);
  });
}

function ipv4ToNumber(address: string): number | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    result = result * 256 + octet;
  }
  return result;
}

function ipv4InCidr(address: number, base: string, prefix: number): boolean {
  const baseNumber = ipv4ToNumber(base);
  if (baseNumber === null) return false;
  const blockSize = 2 ** (32 - prefix);
  return Math.floor(address / blockSize) === Math.floor(baseNumber / blockSize);
}

const blockedIpv4Cidrs: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.31.196.0", 24],
  ["192.52.193.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["192.175.48.0", 24],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

const blockedCloudMetadataIpv4 = new Set(["100.100.100.200", "168.63.129.16"]);

function isPublicIpv4(address: string): boolean {
  const numericAddress = ipv4ToNumber(address);
  if (numericAddress === null || blockedCloudMetadataIpv4.has(address)) return false;
  return !blockedIpv4Cidrs.some(([base, prefix]) => ipv4InCidr(numericAddress, base, prefix));
}

function expandIpv6(address: string): bigint | null {
  const lower = address.toLowerCase().split("%")[0];
  if (!lower || lower.includes(".")) return null;
  const halves = lower.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.reduce(
    (value, group) => (value << BigInt(16)) + BigInt(`0x${group}`),
    BigInt(0),
  );
}

function ipv6InCidr(address: bigint, base: string, prefix: number): boolean {
  const baseNumber = expandIpv6(base);
  if (baseNumber === null) return false;
  const shift = BigInt(128 - prefix);
  return address >> shift === baseNumber >> shift;
}

const blockedIpv6Cidrs: ReadonlyArray<readonly [string, number]> = [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
];

function isPublicIpv6(address: string): boolean {
  const numericAddress = expandIpv6(address);
  if (numericAddress === null) return false;
  if (!ipv6InCidr(numericAddress, "2000::", 3)) return false;
  return !blockedIpv6Cidrs.some(([base, prefix]) => ipv6InCidr(numericAddress, base, prefix));
}

export function isPublicAddress(address: string, family: number): boolean {
  if (family === 4 && isIP(address) === 4) return isPublicIpv4(address);
  if (family === 6 && isIP(address) === 6) return isPublicIpv6(address);
  return false;
}

const defaultDnsResolver: DnsResolver = async (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

export async function validateDestination(
  input: unknown,
  allowlist: readonly HostnameAllowlistRule[],
  resolveDns: DnsResolver = defaultDnsResolver,
): Promise<DestinationValidationResult> {
  const syntaxResult = validateUrlSyntax(input);
  if (!syntaxResult.ok) return destinationFailure("invalid_url");

  const { hostname, normalizedUrl } = syntaxResult.value;
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    !hostnameMatchesAllowlist(hostname, allowlist)
  ) {
    return destinationFailure("hostname_not_allowed");
  }

  let answers: readonly DnsAddress[];
  try {
    answers = await resolveDns(hostname);
  } catch {
    return destinationFailure("dns_resolution_failed");
  }
  if (!Array.isArray(answers) || answers.length === 0) {
    return destinationFailure("dns_answer_empty");
  }

  const addresses: DnsAddress[] = [];
  for (const answer of answers) {
    if (
      typeof answer !== "object" ||
      answer === null ||
      typeof answer.address !== "string" ||
      (answer.family !== 4 && answer.family !== 6) ||
      isIP(answer.address) !== answer.family
    ) {
      return destinationFailure("invalid_dns_answer");
    }
    if (!isPublicAddress(answer.address, answer.family)) {
      return destinationFailure("unsafe_address");
    }
    addresses.push({ address: answer.address, family: answer.family });
  }

  return { ok: true, value: { normalizedUrl, hostname, addresses } };
}

export function validateRedirectDestination(
  redirectTarget: unknown,
  allowlist: readonly HostnameAllowlistRule[],
  resolveDns: DnsResolver = defaultDnsResolver,
): Promise<DestinationValidationResult> {
  return validateDestination(redirectTarget, allowlist, resolveDns);
}
