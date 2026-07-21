import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_JSON_BODY_BYTES,
  OUTBOUND_HEADERS,
  SafeJsonClientError,
  getJson,
  type HttpsTransport,
  type HttpsTransportResponse,
  type PinnedHttpsRequest,
} from "../lib/network/json-client.server.ts";

const rules = [{ type: "exact", hostname: "images-api.nasa.gov" }] as const;
const publicDns = async () => [{ address: "93.184.216.34", family: 4 }] as const;

async function* body(value: string | Uint8Array): AsyncGenerator<Uint8Array> {
  yield typeof value === "string" ? new TextEncoder().encode(value) : value;
}

function response(status: number, headers: Record<string, string> = {}, value: string | Uint8Array = ""): HttpsTransportResponse {
  return { status, headers, body: body(value) };
}

test("pins the connection while preserving TLS hostname and fixed headers", async () => {
  let plan: PinnedHttpsRequest | undefined;
  const transport: HttpsTransport = async (request) => {
    plan = request;
    return response(200, { "content-type": "application/json" }, '{"ok":true}');
  };
  assert.deepEqual(await getJson("https://images-api.nasa.gov/search?nasa_id=ABC", rules, new AbortController().signal, {
    resolveDns: publicDns,
    transport,
  }), { ok: true });
  assert.equal(plan?.connectAddress, "93.184.216.34");
  assert.equal(plan?.hostname, "images-api.nasa.gov");
  assert.equal(plan?.servername, "images-api.nasa.gov");
  assert.equal(plan?.method, "GET");
  assert.equal(plan?.agent, false);
  assert.equal(plan?.minVersion, "TLSv1.2");
  assert.deepEqual(plan?.headers, OUTBOUND_HEADERS);
  for (const forbidden of ["Cookie", "Authorization", "Referer", "Origin", "Forwarded", "X-Forwarded-For"]) {
    assert.equal(forbidden in (plan?.headers ?? {}), false);
  }
});

test("accepts JSON and structured JSON but rejects invalid type, encoding, UTF-8, and JSON", async () => {
  for (const contentType of ["application/json", "application/collection+json"]) {
    const result = await getJson("https://images-api.nasa.gov/search", rules, new AbortController().signal, {
      resolveDns: publicDns,
      transport: async () => response(200, { "content-type": contentType }, "{}"),
    });
    assert.deepEqual(result, {});
  }
  const cases = [
    response(200, { "content-type": "text/html" }, "<html>"),
    response(200, { "content-type": "application/json", "content-encoding": "gzip" }, "{}"),
    response(200, { "content-type": "application/json" }, "{"),
    response(200, { "content-type": "application/json" }, new Uint8Array([0xff])),
  ];
  for (const fixture of cases) {
    await assert.rejects(
      getJson("https://images-api.nasa.gov/search", rules, new AbortController().signal, {
        resolveDns: publicDns,
        transport: async () => fixture,
      }),
      (error: unknown) => error instanceof SafeJsonClientError && error.code === "invalid_response",
    );
  }
});

test("enforces declared and streamed 256 KB body limits", async () => {
  for (const fixture of [
    response(200, { "content-type": "application/json", "content-length": String(MAX_JSON_BODY_BYTES + 1) }, "{}"),
    response(200, { "content-type": "application/json" }, new Uint8Array(MAX_JSON_BODY_BYTES + 1)),
  ]) {
    await assert.rejects(getJson("https://images-api.nasa.gov/search", rules, new AbortController().signal, {
      resolveDns: publicDns,
      transport: async () => fixture,
    }), SafeJsonClientError);
  }
  for (const fixture of [
    { status: 200, headers: { "content-type": "application/json", "content-length": ["2", "3"] }, body: body("{}") },
    response(200, { "content-type": "application/json", "content-length": "3" }, "{}"),
  ] satisfies HttpsTransportResponse[]) {
    await assert.rejects(getJson("https://images-api.nasa.gov/search", rules, new AbortController().signal, {
      resolveDns: publicDns, transport: async () => fixture,
    }), SafeJsonClientError);
  }
});

test("revalidates and repins redirects and enforces redirect limit", async () => {
  let dnsCalls = 0;
  const plans: PinnedHttpsRequest[] = [];
  const transport: HttpsTransport = async (plan) => {
    plans.push(plan);
    return plans.length === 1
      ? response(302, { location: "/next" })
      : response(200, { "content-type": "application/json" }, "{}");
  };
  await getJson("https://images-api.nasa.gov/start", rules, new AbortController().signal, {
    resolveDns: async () => { dnsCalls += 1; return publicDns(); }, transport,
  });
  assert.equal(dnsCalls, 2);
  assert.equal(plans.length, 2);
  assert.equal(plans.every((plan) => plan.agent === false), true);

  await assert.rejects(getJson("https://images-api.nasa.gov/start", rules, new AbortController().signal, {
    resolveDns: publicDns,
    transport: async () => response(302, { location: "/again" }),
  }), SafeJsonClientError);
});

test("rejects oversized and malformed redirect locations", async () => {
  for (const location of ["/" + "a".repeat(2_049), ["/one", "/two"]]) {
    await assert.rejects(getJson("https://images-api.nasa.gov/start", rules, new AbortController().signal, {
      resolveDns: publicDns,
      transport: async () => ({ status: 302, headers: { location }, body: body("") }),
    }), SafeJsonClientError);
  }
});

test("rejects redirects to other hosts or unsafe DNS before connecting", async () => {
  let calls = 0;
  await assert.rejects(getJson("https://images-api.nasa.gov/start", rules, new AbortController().signal, {
    resolveDns: async (hostname) => hostname === "images-api.nasa.gov"
      ? (calls++ === 0 ? publicDns() : [{ address: "127.0.0.1", family: 4 }] as const)
      : publicDns(),
    transport: async () => response(302, { location: "https://images-api.nasa.gov/unsafe" }),
  }), SafeJsonClientError);

  let transports = 0;
  await assert.rejects(getJson("https://images-api.nasa.gov/start", rules, new AbortController().signal, {
    resolveDns: publicDns,
    transport: async () => {
      transports += 1;
      return response(302, { location: "https://evil.example/next" });
    },
  }), SafeJsonClientError);
  assert.equal(transports, 1);
});

test("maps transport timeout and cancellation without retries", async () => {
  let calls = 0;
  await assert.rejects(getJson("https://images-api.nasa.gov/search", rules, new AbortController().signal, {
    resolveDns: publicDns,
    transport: async () => {
      calls += 1;
      throw new SafeJsonClientError("request_timeout");
    },
  }), (error: unknown) => error instanceof SafeJsonClientError && error.code === "request_timeout");
  assert.equal(calls, 1);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(getJson("https://images-api.nasa.gov/search", rules, controller.signal, {
    resolveDns: publicDns,
    transport: async () => response(200, { "content-type": "application/json" }, "{}"),
  }), (error: unknown) => error instanceof SafeJsonClientError && error.code === "request_timeout");
});
