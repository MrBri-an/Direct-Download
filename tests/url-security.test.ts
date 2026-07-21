import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  MAX_REDIRECTS,
  type DnsResolver,
  isPublicAddress,
  validateDestination,
  validateRedirectDestination,
} from "../lib/security/destination.server.ts";
import { MAX_URL_LENGTH, validateUrlSyntax } from "../lib/security/url.ts";

const publicIpv4 = "93.184.216.34";
const publicIpv6 = "2606:2800:220:1:248:1893:25c8:1946";
const exactAllowlist = [{ type: "exact", hostname: "allowed.example" }] as const;
const subdomainAllowlist = [{ type: "subdomains", hostname: "allowed.example" }] as const;

const dns = (...answers: ReadonlyArray<readonly [string, 4 | 6]>): DnsResolver =>
  async () => answers.map(([address, family]) => ({ address, family }));

test("destination validation entry point is guarded as server-only", async () => {
  const source = await readFile(
    new URL("../lib/security/destination.server.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /^import "server-only";\r?\n/);
});

test("accepts and normalizes a valid HTTPS URL", () => {
  const result = validateUrlSyntax("  https://EXAMPLE.com.:443/path?q=1  ");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.hostname, "example.com");
    assert.equal(result.value.normalizedUrl, "https://example.com/path?q=1");
  }
});

test("rejects empty, malformed, non-string, and excessively long inputs", () => {
  for (const input of ["", "   ", "not a url", undefined, 42, `https://example.com/${"a".repeat(MAX_URL_LENGTH)}`]) {
    assert.equal(validateUrlSyntax(input).ok, false);
  }
});

test("rejects HTTP and other protocols", () => {
  for (const input of ["http://example.com", "ftp://example.com", "file:///tmp/file"]) {
    assert.equal(validateUrlSyntax(input).ok, false);
  }
});

test("rejects credentials, unsupported ports, and fragments", () => {
  for (const input of [
    "https://user:secret@example.com",
    "https://example.com:444/path",
    "https://example.com/path#section",
  ]) {
    assert.equal(validateUrlSyntax(input).ok, false);
  }
});

test("rejects IPv4, IPv6, and alternate IPv4 URL literals", () => {
  for (const input of [
    "https://127.0.0.1",
    "https://[::1]",
    "https://2130706433",
    "https://0x7f000001",
    "https://0177.0.0.1",
    "https://127.0x0.01",
  ]) {
    const result = validateUrlSyntax(input);
    assert.equal(result.ok, false, input);
    if (!result.ok) assert.equal(result.error.code, "ip_literal_not_allowed");
  }
});

test("supports exact and subdomain rules without suffix bypasses", async () => {
  assert.equal((await validateDestination("https://allowed.example", exactAllowlist, dns([publicIpv4, 4]))).ok, true);
  assert.equal((await validateDestination("https://cdn.allowed.example", subdomainAllowlist, dns([publicIpv4, 4]))).ok, true);
  for (const hostname of ["allowed.example.com.evil.test", "evilallowed.example", "allowed.example"]) {
    assert.equal((await validateDestination(`https://${hostname}`, subdomainAllowlist, dns([publicIpv4, 4]))).ok, false);
  }
});

test("normalizes case, trailing dots, Unicode, and punycode before allowlist comparison", async () => {
  assert.equal((await validateDestination("https://ALLOWED.EXAMPLE./", exactAllowlist, dns([publicIpv4, 4]))).ok, true);
  const unicodeRule = [{ type: "exact", hostname: "bücher.example" }] as const;
  const unicode = await validateDestination("https://BÜCHER.example/", unicodeRule, dns([publicIpv4, 4]));
  assert.equal(unicode.ok, true);
  if (unicode.ok) assert.equal(unicode.value.hostname, "xn--bcher-kva.example");
  assert.equal((await validateDestination("https://xn--bcher-kva.example/", unicodeRule, dns([publicIpv4, 4]))).ok, true);
});

test("rejects blocked IPv4 ranges and cloud metadata addresses", () => {
  const blocked = [
    "0.0.0.0", "10.0.0.1", "100.64.0.1", "127.0.0.1", "169.254.1.1",
    "172.16.0.1", "192.168.1.1", "224.0.0.1", "192.0.2.1", "198.18.0.1",
    "198.51.100.1", "203.0.113.1", "240.0.0.1", "169.254.169.254",
    "100.100.100.200", "168.63.129.16",
  ];
  for (const address of blocked) assert.equal(isPublicAddress(address, 4), false, address);
  assert.equal(isPublicAddress(publicIpv4, 4), true);
});

test("rejects blocked IPv6 ranges including mapped IPv4", () => {
  const blocked = [
    "::", "::1", "::ffff:127.0.0.1", "fe80::1", "fc00::1", "ff02::1",
    "2001:db8::1", "2001:2::1", "3fff::1", "2002::1", "4000::1",
  ];
  for (const address of blocked) assert.equal(isPublicAddress(address, 6), false, address);
  assert.equal(isPublicAddress(publicIpv6, 6), true);
});

test("fails closed for empty, failed, malformed, mixed, and blocked DNS answers", async () => {
  assert.equal((await validateDestination("https://allowed.example", exactAllowlist, dns())).ok, false);
  assert.equal((await validateDestination("https://allowed.example", exactAllowlist, async () => { throw new Error("synthetic DNS failure"); })).ok, false);
  assert.equal((await validateDestination("https://allowed.example", exactAllowlist, async () => [{ address: "bad", family: 4 }])).ok, false);
  assert.equal((await validateDestination("https://allowed.example", exactAllowlist, dns([publicIpv4, 4], ["127.0.0.1", 4]))).ok, false);
  assert.equal((await validateDestination("https://allowed.example", exactAllowlist, dns(["10.0.0.1", 4]))).ok, false);
});

test("returns only normalized destination data for wholly public synthetic DNS answers", async () => {
  const result = await validateDestination("https://allowed.example/path", exactAllowlist, dns([publicIpv4, 4], [publicIpv6, 6]));
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(Object.keys(result.value).sort(), ["addresses", "hostname", "normalizedUrl"]);
    assert.equal(result.value.hostname, "allowed.example");
    assert.equal(result.value.addresses.length, 2);
  }
});

test("revalidates redirect targets through URL, allowlist, DNS, and address checks", async () => {
  assert.equal(MAX_REDIRECTS, 3);
  assert.equal((await validateRedirectDestination("https://allowed.example/next", exactAllowlist, dns([publicIpv4, 4]))).ok, true);
  assert.equal((await validateRedirectDestination("https://evil.test/next", exactAllowlist, dns([publicIpv4, 4]))).ok, false);
  assert.equal((await validateRedirectDestination("https://allowed.example/next", exactAllowlist, dns(["127.0.0.1", 4]))).ok, false);
});

test("errors never expose submitted URLs", async () => {
  const secretUrl = "https://user:secret@allowed.example/private#token";
  const syntax = validateUrlSyntax(secretUrl);
  assert.equal(syntax.ok, false);
  if (!syntax.ok) assert.equal(JSON.stringify(syntax.error).includes(secretUrl), false);
  const destination = await validateDestination(secretUrl, exactAllowlist, dns([publicIpv4, 4]));
  assert.equal(destination.ok, false);
  if (!destination.ok) assert.equal(JSON.stringify(destination.error).includes(secretUrl), false);
});
