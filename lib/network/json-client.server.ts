import "server-only";

import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { checkServerIdentity, type PeerCertificate } from "node:tls";
import {
  MAX_REDIRECTS,
  validateDestination,
  type DnsResolver,
  type HostnameAllowlistRule,
} from "../security/destination.server.ts";

export const MAX_JSON_BODY_BYTES = 256 * 1_024;
export const MAX_RESPONSE_HEADER_BYTES = 16 * 1_024;
export const CONNECTION_TIMEOUT_MS = 3_000;
export const TOTAL_TIMEOUT_MS = 8_000;
export const MAX_REDIRECT_LOCATION_BYTES = 2_048;

export const OUTBOUND_HEADERS = Object.freeze({
  Accept: "application/json",
  "Accept-Encoding": "identity",
  "User-Agent": "permitted-media/0.1",
});

export type PinnedHttpsRequest = Readonly<{
  url: string;
  hostname: string;
  connectAddress: string;
  family: 4 | 6;
  servername: string;
  method: "GET";
  headers: typeof OUTBOUND_HEADERS;
  signal: AbortSignal;
  agent: false;
  minVersion: "TLSv1.2";
}>;

export type HttpsTransportResponse = Readonly<{
  status: number;
  headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  body: AsyncIterable<Uint8Array>;
  cancel?: () => void;
}>;

export type HttpsTransport = (request: PinnedHttpsRequest) => Promise<HttpsTransportResponse>;

export class SafeJsonClientError extends Error {
  readonly code: "invalid_response" | "source_unavailable" | "request_timeout";

  constructor(code: "invalid_response" | "source_unavailable" | "request_timeout") {
    super(code);
    this.code = code;
    this.name = "SafeJsonClientError";
  }
}

const defaultDnsResolver: DnsResolver = async (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

const defaultTransport: HttpsTransport = (plan) => new Promise((resolve, reject) => {
  let settled = false;
  let timedOut = false;
  const fail = (error: Error) => {
    if (settled) return;
    settled = true;
    reject(error);
  };
  const totalTimer = setTimeout(() => {
    timedOut = true;
    const error = new SafeJsonClientError("request_timeout");
    fail(error);
    outbound.destroy(error);
  }, TOTAL_TIMEOUT_MS);

  const outbound = httpsRequest(plan.url, {
    method: "GET",
    hostname: plan.hostname,
    servername: plan.servername,
    headers: { ...plan.headers, Host: plan.hostname },
    agent: plan.agent,
    minVersion: plan.minVersion,
    family: plan.family,
    lookup: (_hostname, _options, callback) => callback(null, plan.connectAddress, plan.family),
    rejectUnauthorized: true,
    checkServerIdentity: (_hostname: string, certificate: PeerCertificate) =>
      checkServerIdentity(plan.hostname, certificate),
    maxHeaderSize: MAX_RESPONSE_HEADER_BYTES,
    signal: plan.signal,
  }, (response) => {
    if (settled) {
      response.destroy();
      return;
    }
    settled = true;
    resolve({
      status: response.statusCode ?? 0,
      headers: response.headers,
      body: (async function* () {
        try {
          for await (const chunk of response) yield chunk;
        } catch (error) {
          if (timedOut) throw new SafeJsonClientError("request_timeout");
          throw error;
        } finally {
          clearTimeout(totalTimer);
        }
      })(),
      cancel: () => {
        clearTimeout(totalTimer);
        response.destroy();
      },
    });
  });
  outbound.setTimeout(CONNECTION_TIMEOUT_MS, () => {
    fail(new SafeJsonClientError("request_timeout"));
    outbound.destroy();
  });
  outbound.once("error", (error) => {
    clearTimeout(totalTimer);
    fail(error instanceof SafeJsonClientError ? error : new SafeJsonClientError("source_unavailable"));
  });
  outbound.end();
});

function singleHeader(headers: HttpsTransportResponse["headers"], name: string): string | null {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (value === undefined) return null;
  if (typeof value !== "string" || value.includes("\r") || value.includes("\n")) {
    throw new SafeJsonClientError("invalid_response");
  }
  return value;
}

function isJsonContentType(value: string | null): boolean {
  if (!value) return false;
  const mediaType = value.split(";", 1)[0].trim().toLowerCase();
  return mediaType === "application/json" || /^application\/[a-z0-9!#$&^_.+-]+\+json$/.test(mediaType);
}

async function readJsonBody(response: HttpsTransportResponse): Promise<unknown> {
  const encoding = singleHeader(response.headers, "content-encoding");
  if (encoding && encoding.toLowerCase() !== "identity") throw new SafeJsonClientError("invalid_response");
  if (!isJsonContentType(singleHeader(response.headers, "content-type"))) {
    throw new SafeJsonClientError("invalid_response");
  }
  const declared = singleHeader(response.headers, "content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_JSON_BODY_BYTES)) {
    throw new SafeJsonClientError("invalid_response");
  }

  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > MAX_JSON_BODY_BYTES) throw new SafeJsonClientError("invalid_response");
      chunks.push(chunk);
    }
  } catch (error) {
    response.cancel?.();
    throw error;
  }
  if (declared !== null && Number(declared) !== length) throw new SafeJsonClientError("invalid_response");
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new SafeJsonClientError("invalid_response");
  }
}

const redirectStatuses = new Set([301, 302, 303, 307, 308]);

export type SafeJsonClientOptions = Readonly<{
  resolveDns?: DnsResolver;
  transport?: HttpsTransport;
}>;

export async function getJson(
  initialUrl: string,
  hostnameRules: readonly HostnameAllowlistRule[],
  signal: AbortSignal,
  options: SafeJsonClientOptions = {},
): Promise<unknown> {
  const resolveDns = options.resolveDns ?? defaultDnsResolver;
  const transport = options.transport ?? defaultTransport;
  let currentUrl = initialUrl;
  const deadline = new AbortController();
  const deadlineTimer = setTimeout(() => deadline.abort(), TOTAL_TIMEOUT_MS);
  const requestSignal = AbortSignal.any([signal, deadline.signal]);

  try {
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    if (requestSignal.aborted) throw new SafeJsonClientError("request_timeout");
    const destination = await validateDestination(currentUrl, hostnameRules, resolveDns);
    if (!destination.ok) throw new SafeJsonClientError("invalid_response");
    const pinned = destination.value.addresses[0];
    if (!pinned || (pinned.family !== 4 && pinned.family !== 6)) {
      throw new SafeJsonClientError("invalid_response");
    }

    let response: HttpsTransportResponse;
    try {
      response = await transport({
        url: destination.value.normalizedUrl,
        hostname: destination.value.hostname,
        connectAddress: pinned.address,
        family: pinned.family,
        servername: destination.value.hostname,
        method: "GET",
        headers: OUTBOUND_HEADERS,
        signal: requestSignal,
        agent: false,
        minVersion: "TLSv1.2",
      });
    } catch (error) {
      if (error instanceof SafeJsonClientError) throw error;
      throw new SafeJsonClientError(requestSignal.aborted ? "request_timeout" : "source_unavailable");
    }

    if (redirectStatuses.has(response.status)) {
      response.cancel?.();
      if (redirects === MAX_REDIRECTS) throw new SafeJsonClientError("invalid_response");
      const location = singleHeader(response.headers, "location");
      if (!location || Buffer.byteLength(location, "utf8") > MAX_REDIRECT_LOCATION_BYTES) {
        throw new SafeJsonClientError("invalid_response");
      }
      try {
        currentUrl = new URL(location, destination.value.normalizedUrl).toString();
      } catch {
        throw new SafeJsonClientError("invalid_response");
      }
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new SafeJsonClientError("source_unavailable");
    }
    return await readJsonBody(response);
  }
  throw new SafeJsonClientError("invalid_response");
  } finally {
    clearTimeout(deadlineTimer);
  }
}
