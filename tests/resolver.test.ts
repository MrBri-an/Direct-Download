import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  MAX_REQUEST_BODY_BYTES,
  RESPONSE_HEADERS,
  handleResolveRequest,
} from "../lib/resolver/handler.server.ts";
import type { DnsResolver } from "../lib/security/destination.server.ts";
import type {
  InternalResolverResult,
  ResolverDependencies,
  SourceAdapter,
} from "../lib/resolver/contract.ts";
import { productionAdapters } from "../lib/resolver/registry.server.ts";

const endpoint = "https://app.example/api/resolve";
const inputRules = [{ type: "exact", hostname: "allowed.example" }] as const;
const mediaRules = [{ type: "exact", hostname: "media.example" }] as const;
const publicDns = async () => [{ address: "93.184.216.34", family: 4 }] as const;

function request(body: BodyInit | null, contentType = "application/json", headers?: HeadersInit): Request {
  const allHeaders = new Headers(headers);
  if (contentType) allHeaders.set("content-type", contentType);
  return new Request(endpoint, { method: "POST", headers: allHeaders, body });
}

async function payload(response: Response): Promise<unknown> {
  return response.json();
}

function success(overrides: Record<string, unknown> = {}): InternalResolverResult {
  return {
    ok: true,
    source: "synthetic-source",
    title: "Synthetic media",
    mediaType: "video/mp4",
    fileName: "synthetic.mp4",
    fileSize: null,
    variants: [{
      label: "Synthetic quality",
      url: "https://media.example/file.mp4",
      mediaType: "video/mp4",
      fileSize: null,
    }],
    ...overrides,
  } as InternalResolverResult;
}

function adapter(result: unknown, called = { count: 0 }): SourceAdapter {
  return {
    source: "synthetic-source",
    inputHostnames: inputRules,
    mediaHostnames: mediaRules,
    async resolve() {
      called.count += 1;
      return result as InternalResolverResult;
    },
  };
}

function dependencies(sourceAdapter: SourceAdapter, resolveDns: DnsResolver = publicDns): ResolverDependencies {
  return { adapters: [sourceAdapter], resolveDns };
}

test("accepts JSON and JSON with a UTF-8 charset", async () => {
  for (const contentType of ["application/json", "application/json; charset=utf-8", "application/json; charset=\"UTF-8\""]) {
    const response = await handleResolveRequest(request('{"url":"https://allowed.example"}', contentType));
    assert.equal(response.status, 422);
    assert.deepEqual(await payload(response), {
      ok: false,
      error: { code: "unsupported_source", message: "This source cannot be downloaded through the tool." },
    });
  }
});

test("enforces same-origin browser request metadata before reading the body", async () => {
  const validBody = '{"url":"https://allowed.example"}';
  for (const headers of [
    { Origin: "https://app.example" },
    { "Sec-Fetch-Site": "same-origin" },
    { "Sec-Fetch-Site": "none" },
    {},
  ] as HeadersInit[]) assert.notEqual((await handleResolveRequest(request(validBody, "application/json", headers))).status, 400);

  for (const headers of [
    { Origin: "https://evil.example" },
    { "Sec-Fetch-Site": "cross-site" },
    { "Sec-Fetch-Site": "same-site" },
  ] as HeadersInit[]) {
    const response = await handleResolveRequest(request(validBody, "application/json", headers));
    assert.equal(response.status, 400);
    assert.equal((await payload(response) as { error: { code: string } }).error.code, "invalid_request");
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("vary"), "Origin, Sec-Fetch-Site");
  }
});

test("rejects missing or unsupported content types", async () => {
  for (const contentType of ["", "text/plain", "application/json; charset=iso-8859-1", "application/json; extra=value"]) {
    const response = await handleResolveRequest(request("{}", contentType));
    assert.equal(response.status, 415);
  }
});

test("rejects empty and malformed JSON bodies", async () => {
  for (const body of [null, "", " ", "{"]) {
    const response = await handleResolveRequest(request(body));
    assert.equal(response.status, 400);
    assert.equal((await payload(response) as { error: { code: string } }).error.code, "invalid_request");
  }
});

test("requires a plain object containing exactly one string url", async () => {
  for (const body of ["null", "[]", "{}", '{"url":42}', '{"url":"https://allowed.example","extra":true}']) {
    const response = await handleResolveRequest(request(body));
    assert.equal(response.status, 400, body);
    assert.equal((await payload(response) as { error: { code: string } }).error.code, "invalid_request");
  }
});

test("rejects invalid URLs without echoing submitted values", async () => {
  const secret = "http://user:secret@allowed.example/private#token";
  const response = await handleResolveRequest(request(JSON.stringify({ url: secret })));
  assert.equal(response.status, 400);
  assert.equal(JSON.stringify(await payload(response)).includes(secret), false);
});

test("rejects oversized declared and streamed bodies", async () => {
  const declared = await handleResolveRequest(request("{}", "application/json", {
    "content-length": String(MAX_REQUEST_BODY_BYTES + 1),
  }));
  assert.equal(declared.status, 413);

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("x".repeat(MAX_REQUEST_BODY_BYTES + 1)));
      controller.close();
    },
  });
  const streamed = await handleResolveRequest(new Request(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: stream,
    duplex: "half",
  } as RequestInit & { duplex: "half" }));
  assert.equal(streamed.status, 413);
});

test("unsupported production hostname rejects before DNS resolution", async () => {
  let dnsCalls = 0;
  const response = await handleResolveRequest(request('{"url":"https://allowed.example"}'), {
    adapters: productionAdapters,
    resolveDns: async () => { dnsCalls += 1; return publicDns(); },
  });
  assert.equal(response.status, 422);
  assert.equal(dnsCalls, 0);
  assert.equal(productionAdapters.length, 1);
});

test("returns a strictly validated synthetic success", async () => {
  const response = await handleResolveRequest(
    request('{"url":"https://allowed.example/path"}'),
    dependencies(adapter(success())),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await payload(response), success());
});

test("malformed output and unsafe filenames become invalid_response", async () => {
  for (const result of [
    { ok: true, source: "synthetic-source" },
    success({ fileName: "../unsafe.mp4" }),
    success({ fileName: "unsafe\r\nname.mp4" }),
    { ...success(), unexpected: true },
  ]) {
    const response = await handleResolveRequest(request('{"url":"https://allowed.example"}'), dependencies(adapter(result)));
    assert.equal(response.status, 502);
    assert.equal((await payload(response) as { error: { code: string } }).error.code, "invalid_response");
  }
});

test("rejects non-HTTPS, unapproved-host, and duplicate variant URLs", async () => {
  const badVariants = [
    [{ label: "One", url: "http://media.example/file.mp4", mediaType: "video/mp4", fileSize: null }],
    [{ label: "One", url: "https://other.example/file.mp4", mediaType: "video/mp4", fileSize: null }],
    [
      { label: "One", url: "https://media.example/file.mp4", mediaType: "video/mp4", fileSize: null },
      { label: "Two", url: "https://MEDIA.example:443/file.mp4", mediaType: "video/mp4", fileSize: null },
    ],
  ];
  for (const variants of badVariants) {
    const response = await handleResolveRequest(request('{"url":"https://allowed.example"}'), dependencies(adapter(success({ variants }))));
    assert.equal(response.status, 502);
  }
});

test("rejects HTML, JSON, HLS, and DASH media types", async () => {
  for (const mediaType of ["text/html", "application/json", "application/vnd.apple.mpegurl", "application/dash+xml"]) {
    const variants = [{ label: "One", url: "https://media.example/file", mediaType, fileSize: null }];
    const response = await handleResolveRequest(request('{"url":"https://allowed.example"}'), dependencies(adapter(success({ mediaType, variants }))));
    assert.equal(response.status, 502, mediaType);
  }
});

test("mixed public and unsafe DNS answers reject before adapter execution", async () => {
  const called = { count: 0 };
  const mixedDns = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "127.0.0.1", family: 4 },
  ] as const;
  const response = await handleResolveRequest(
    request('{"url":"https://allowed.example"}'),
    dependencies(adapter(success(), called), mixedDns),
  );
  assert.equal(response.status, 400);
  assert.equal(called.count, 0);
});

test("redirect targets use Phase 2 validation", async () => {
  let safe = false;
  let unsafe = true;
  const redirecting: SourceAdapter = {
    source: "synthetic-source",
    inputHostnames: inputRules,
    mediaHostnames: mediaRules,
    async resolve(_destination, _signal, validateRedirect) {
      safe = (await validateRedirect("https://allowed.example/next")).ok;
      unsafe = (await validateRedirect("https://127.0.0.1/next")).ok;
      return success();
    },
  };
  const response = await handleResolveRequest(request('{"url":"https://allowed.example"}'), dependencies(redirecting));
  assert.equal(response.status, 200);
  assert.equal(safe, true);
  assert.equal(unsafe, false);
});

test("every response category carries privacy and no-store headers", async () => {
  const cases: Array<Promise<Response>> = [
    handleResolveRequest(request("{}", "text/plain")),
    handleResolveRequest(request("{}")),
    handleResolveRequest(request('{"url":"https://allowed.example"}')),
    handleResolveRequest(request('{"url":"https://allowed.example"}'), dependencies(adapter(success()))),
    handleResolveRequest(request('{"url":"https://allowed.example"}'), dependencies(adapter(success({ fileName: "../bad" })))),
  ];
  for (const responsePromise of cases) {
    const response = await responsePromise;
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
    for (const [name, value] of Object.entries(RESPONSE_HEADERS)) assert.equal(response.headers.get(name), value);
  }
});

test("normalized adapter failures use stable status codes and messages", async () => {
  const cases = [
    ["protected_content", 422], ["source_unavailable", 503], ["request_timeout", 504],
  ] as const;
  for (const [code, status] of cases) {
    const response = await handleResolveRequest(request('{"url":"https://allowed.example"}'), dependencies(adapter({
      ok: false,
      error: { code, message: "sensitive adapter detail" },
    })));
    assert.equal(response.status, status);
    assert.equal(JSON.stringify(await payload(response)).includes("sensitive adapter detail"), false);
  }
});

test("server-only guards, POST-only route, and no outbound client remain enforced", async () => {
  for (const relative of [
    "../lib/security/destination.server.ts",
    "../lib/resolver/handler.server.ts",
    "../lib/resolver/orchestrator.server.ts",
    "../lib/resolver/registry.server.ts",
  ]) {
    const source = await readFile(new URL(relative, import.meta.url), "utf8");
    assert.match(source, /^import "server-only";\r?\n/, relative);
  }
  const route = await readFile(new URL("../app/api/resolve/route.ts", import.meta.url), "utf8");
  assert.match(route, /export function POST\(request: Request\): Promise<Response>/);
  assert.doesNotMatch(route, /export (?:async function|const) (?:GET|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/);

  for (const relative of [
    "../lib/resolver/handler.server.ts",
    "../lib/resolver/orchestrator.server.ts",
    "../lib/resolver/registry.server.ts",
  ]) {
    const source = await readFile(new URL(relative, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bfetch\s*\(|node:https|node:http/);
  }
});
