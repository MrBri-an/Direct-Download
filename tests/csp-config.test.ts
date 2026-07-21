import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import nextConfig, { createSecurityHeaders } from "../next.config.ts";
import { createContentSecurityPolicy, createNonce, createNonceCspHeaders } from "../lib/security/csp.ts";

const required = [
  "default-src 'self'", "style-src 'self' 'nonce-test-nonce'", "img-src 'self' data: blob:",
  "font-src 'self'", "connect-src 'self'", "object-src 'none'", "media-src 'none'",
  "frame-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
  "manifest-src 'self'", "worker-src 'self' blob:",
];

test("nonce generation is unpredictable per invocation", () => {
  const first = createNonce();
  const second = createNonce();
  assert.notEqual(first, second);
  assert.match(first, /^[A-Za-z0-9+/]{24}$/);
});

test("production CSP is nonce-based, strict, and complete", () => {
  const policy = createContentSecurityPolicy("test-nonce", "production");
  assert.match(policy, /script-src 'self' 'nonce-test-nonce' 'strict-dynamic'/);
  assert.doesNotMatch(policy, /'unsafe-inline'|'unsafe-eval'/);
  assert.match(policy, /upgrade-insecure-requests/);
  for (const directive of required) assert.equal(policy.includes(directive), true, directive);
});

test("development adds only debugging and websocket allowances", () => {
  const policy = createContentSecurityPolicy("test-nonce", "development");
  assert.match(policy, /script-src[^;]*'unsafe-eval'/);
  assert.doesNotMatch(policy, /'unsafe-inline'|upgrade-insecure-requests/);
  assert.match(policy, /connect-src 'self' ws: wss:/);
});

test("proxy preparation replaces incoming nonce and matches request and response policies", () => {
  const prepared = createNonceCspHeaders(new Headers({ "x-nonce": "browser-value" }), "production", "server-value");
  assert.equal(prepared.nonce, "server-value");
  assert.equal(prepared.requestHeaders.get("x-nonce"), "server-value");
  assert.equal(prepared.requestHeaders.get("content-security-policy"), prepared.policy);
  assert.match(prepared.policy, /'nonce-server-value'/);
});

test("proxy emits one public CSP, no-store, no nonce header, and excludes non-documents", async () => {
  const source = await readFile(new URL("../proxy.ts", import.meta.url), "utf8");
  assert.equal((source.match(/response\.headers\.set\("Content-Security-Policy"/g) ?? []).length, 1);
  assert.match(source, /response\.headers\.set\("Cache-Control", "no-store, max-age=0"\)/);
  assert.doesNotMatch(source, /response\.headers\.set\("x-nonce"/i);
  for (const path of ["api", "_next/static", "_next/image", "favicon.ico", "robots.txt"]) assert.equal(source.includes(path), true, path);
});

test("static browser headers are centralized and HSTS is production-only", async () => {
  const production = createSecurityHeaders("production");
  const development = createSecurityHeaders("development");
  const values = new Map(production.map(({ key, value }) => [key, value]));
  assert.equal(values.get("X-Content-Type-Options"), "nosniff");
  assert.equal(values.get("Referrer-Policy"), "no-referrer");
  assert.equal(values.get("X-Frame-Options"), "DENY");
  assert.equal(values.get("Cross-Origin-Opener-Policy"), "same-origin");
  assert.equal(values.get("Cross-Origin-Resource-Policy"), "same-origin");
  assert.equal(values.get("Origin-Agent-Cluster"), "?1");
  assert.equal(values.get("Strict-Transport-Security"), "max-age=31536000");
  assert.equal(development.some(({ key }) => key === "Strict-Transport-Security"), false);
  const permissions = values.get("Permissions-Policy") ?? "";
  for (const feature of ["camera", "microphone", "geolocation", "payment", "usb", "serial", "bluetooth", "accelerometer", "gyroscope", "magnetometer", "fullscreen", "picture-in-picture", "clipboard-read"]) assert.match(permissions, new RegExp(`${feature}=\\(\\)`));
  assert.match(permissions, /clipboard-write=\(self\)/);
  assert.equal(typeof nextConfig.headers, "function");
  const rules = typeof nextConfig.headers === "function" ? await nextConfig.headers() : [];
  assert.equal(rules.flatMap((rule) => rule.headers).some((header) => header.key.toLowerCase() === "content-security-policy"), false);
});
