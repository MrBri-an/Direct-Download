import "server-only";

import { lookup } from "node:dns/promises";
import type { DnsResolver } from "../security/destination.server.ts";
import type { ResolverDependencies, ResolverResponse } from "./contract.ts";
import { resolveUrl } from "./orchestrator.server.ts";
import { productionAdapters } from "./registry.server.ts";
import { failure } from "./response.ts";

export const MAX_REQUEST_BODY_BYTES = 4_096;

export const RESPONSE_HEADERS = Object.freeze({
  "Cache-Control": "no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  Pragma: "no-cache",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
});

const defaultDnsResolver: DnsResolver = async (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

const productionDependencies: ResolverDependencies = {
  adapters: productionAdapters,
  resolveDns: defaultDnsResolver,
};

function json(response: ResolverResponse, status: number): Response {
  return Response.json(response, { status, headers: { ...RESPONSE_HEADERS, Vary: "Origin, Sec-Fetch-Site" } });
}

function isSameOriginBrowserRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).origin !== new URL(request.url).origin) return false;
    } catch {
      return false;
    }
  }
  const fetchSite = request.headers.get("sec-fetch-site");
  return fetchSite === null || fetchSite === "same-origin" || fetchSite === "none";
}

function statusFor(response: ResolverResponse): number {
  if (response.ok) return 200;
  switch (response.error.code) {
    case "invalid_request":
    case "invalid_url": return 400;
    case "request_too_large": return 413;
    case "unsupported_source":
    case "protected_content": return 422;
    case "invalid_response": return 502;
    case "source_unavailable": return 503;
    case "request_timeout": return 504;
  }
}

function acceptsJson(contentType: string | null): boolean {
  if (!contentType) return false;
  const parts = contentType.split(";").map((part) => part.trim());
  if (parts.shift()?.toLowerCase() !== "application/json") return false;
  return parts.every((parameter) => /^charset=(?:"?utf-8"?)$/i.test(parameter));
}

async function readBoundedBody(request: Request): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_REQUEST_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function parseContentLength(value: string | null): number | null {
  if (value === null) return null;
  if (!/^\d+$/.test(value)) return Number.NaN;
  return Number(value);
}

function isExactResolveRequest(value: unknown): value is { url: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === "url" && typeof (value as { url?: unknown }).url === "string";
}

export async function handleResolveRequest(
  request: Request,
  dependencies: ResolverDependencies = productionDependencies,
): Promise<Response> {
  try {
    if (!isSameOriginBrowserRequest(request)) return json(failure("invalid_request"), 400);
    if (!acceptsJson(request.headers.get("content-type"))) return json(failure("invalid_request"), 415);

    const contentLength = parseContentLength(request.headers.get("content-length"));
    if (contentLength !== null && (Number.isNaN(contentLength) || contentLength < 0)) {
      return json(failure("invalid_request"), 400);
    }
    if (contentLength !== null && contentLength > MAX_REQUEST_BODY_BYTES) {
      return json(failure("request_too_large"), 413);
    }

    const bytes = await readBoundedBody(request);
    if (bytes === null) return json(failure("request_too_large"), 413);
    if (bytes.byteLength === 0) return json(failure("invalid_request"), 400);

    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return json(failure("invalid_request"), 400);
    }
    if (!isExactResolveRequest(body)) return json(failure("invalid_request"), 400);

    const result = await resolveUrl(body.url, request.signal, dependencies);
    return json(result, statusFor(result));
  } catch {
    return json(failure("invalid_response"), 500);
  }
}
