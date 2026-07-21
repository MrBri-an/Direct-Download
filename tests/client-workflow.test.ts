import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  canSubmit,
  copyMediaLink,
  ERROR_MESSAGES,
  isInputInvalid,
  ResolverRequestManager,
  type ResolverViewState,
} from "../lib/client/resolve-workflow.ts";

const inputUrl = "https://images.nasa.gov/details/NASA_TEST";
const successPayload = {
  ok: true,
  source: "nasa-images",
  title: "Synthetic NASA media",
  mediaType: "video/mp4",
  fileName: "file.mp4",
  fileSize: null,
  variants: [{
    label: "file.mp4",
    url: "https://images-assets.nasa.gov/video/file.mp4",
    mediaType: "video/mp4",
    fileSize: null,
  }],
};

function jsonResponse(value: unknown): Response {
  return Response.json(value);
}

test("uses POST JSON, no-store, omitted credentials, and no URL path persistence", async () => {
  let requestInput = "";
  let requestInit: RequestInit | undefined;
  const states: ResolverViewState[] = [];
  const manager = new ResolverRequestManager({
    isOnline: () => true,
    fetcher: async (input, init) => {
      requestInput = input;
      requestInit = init;
      return jsonResponse(successPayload);
    },
  });
  await manager.submit(inputUrl, (state) => states.push(state));
  assert.equal(requestInput, "/api/resolve");
  assert.equal(requestInput.includes("?"), false);
  assert.equal(requestInit?.method, "POST");
  assert.deepEqual(requestInit?.headers, { "Content-Type": "application/json" });
  assert.equal(requestInit?.body, JSON.stringify({ url: inputUrl }));
  assert.equal(requestInit?.cache, "no-store");
  assert.equal(requestInit?.credentials, "omit");
  assert.deepEqual(states.map((state) => state.status), ["submitting", "success"]);
});

test("local validation, offline, API errors, and malformed JSON map to safe states", async () => {
  for (const input of ["", "not a url"]) {
    const local: ResolverViewState[] = [];
    await new ResolverRequestManager({ isOnline: () => true }).submit(input, (state) => local.push(state));
    assert.equal(local[0].status, "local_error");
    assert.equal(JSON.stringify(local).includes(input || "not a url"), false);
  }

  const offline: ResolverViewState[] = [];
  await new ResolverRequestManager({ isOnline: () => false }).submit(inputUrl, (state) => offline.push(state));
  assert.equal(offline[0].status, "offline");

  for (const code of ["unsupported_source", "protected_content", "source_unavailable", "request_timeout"] as const) {
    const states: ResolverViewState[] = [];
    const manager = new ResolverRequestManager({
      isOnline: () => true,
      fetcher: async () => jsonResponse({ ok: false, error: { code, message: "sensitive" } }),
    });
    await manager.submit(inputUrl, (state) => states.push(state));
    const final = states.at(-1);
    assert.equal(final?.status, "error");
    if (final?.status === "error") assert.equal(final.message, ERROR_MESSAGES[code]);
  }

  const malformed: ResolverViewState[] = [];
  await new ResolverRequestManager({
    isOnline: () => true,
    fetcher: async () => new Response("not json"),
  }).submit(inputUrl, (state) => malformed.push(state));
  assert.equal(malformed.at(-1)?.status, "error");
});

test("a failed request can be retried successfully", async () => {
  let attempt = 0;
  const manager = new ResolverRequestManager({
    isOnline: () => true,
    fetcher: async () => {
      attempt += 1;
      return jsonResponse(attempt === 1
        ? { ok: false, error: { code: "source_unavailable", message: "untrusted" } }
        : successPayload);
    },
  });
  const first: ResolverViewState[] = [];
  const second: ResolverViewState[] = [];
  await manager.submit(inputUrl, (state) => first.push(state));
  await manager.submit(inputUrl, (state) => second.push(state));
  assert.equal(first.at(-1)?.status, "error");
  assert.equal(second.at(-1)?.status, "success");
});

test("submitting state prevents duplicate UI submission", () => {
  assert.equal(canSubmit({ status: "submitting" }), false);
  assert.equal(canSubmit({ status: "idle" }), true);
});

test("only URL validation failures mark the input invalid", () => {
  assert.equal(isInputInvalid({ status: "local_error", message: ERROR_MESSAGES.invalid_url }), true);
  assert.equal(isInputInvalid({ status: "error", code: "invalid_url", message: ERROR_MESSAGES.invalid_url }), true);
  assert.equal(isInputInvalid({ status: "offline", message: "Offline" }), false);
  assert.equal(isInputInvalid({ status: "network_error", message: "Network" }), false);
  assert.equal(isInputInvalid({ status: "error", code: "source_unavailable", message: ERROR_MESSAGES.source_unavailable }), false);
  assert.equal(isInputInvalid({ status: "local_error", message: "Clipboard permission was not granted." }), false);
});

test("times out with a bounded abort and does not display raw errors", async () => {
  const states: ResolverViewState[] = [];
  const manager = new ResolverRequestManager({
    isOnline: () => true,
    timeoutMs: 5,
    fetcher: async (_input, init) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("secret raw failure")));
    }),
  });
  await manager.submit(inputUrl, (state) => states.push(state));
  const final = states.at(-1);
  assert.equal(final?.status, "error");
  if (final?.status === "error") assert.equal(final.code, "request_timeout");
  assert.equal(JSON.stringify(states).includes("secret raw failure"), false);
});

test("cancels previous requests and ignores stale responses", async () => {
  let finishFirst: ((response: Response) => void) | undefined;
  let call = 0;
  const firstStates: ResolverViewState[] = [];
  const secondStates: ResolverViewState[] = [];
  const manager = new ResolverRequestManager({
    isOnline: () => true,
    fetcher: async () => {
      call += 1;
      if (call === 1) return new Promise<Response>((resolve) => { finishFirst = resolve; });
      return jsonResponse(successPayload);
    },
  });
  const first = manager.submit(inputUrl, (state) => firstStates.push(state));
  const second = manager.submit(inputUrl, (state) => secondStates.push(state));
  await second;
  finishFirst?.(jsonResponse({ ok: false, error: { code: "source_unavailable", message: "x" } }));
  await first;
  assert.deepEqual(secondStates.map((state) => state.status), ["submitting", "success"]);
  assert.deepEqual(firstStates.map((state) => state.status), ["submitting"]);
});

test("clipboard helper reports success and denial without persistence", async () => {
  let copied = "";
  assert.equal(await copyMediaLink(successPayload.variants[0].url, {
    async writeText(value) { copied = value; },
  }), "copied");
  assert.equal(copied, successPayload.variants[0].url);
  assert.equal(await copyMediaLink(successPayload.variants[0].url, {
    async writeText() { throw new Error("denied"); },
  }), "denied");
});

test("component uses safe direct anchors, accessible semantics, and no media buffering", async () => {
  const component = await readFile(new URL("../components/link-analyzer.tsx", import.meta.url), "utf8");
  assert.match(component, /<label htmlFor="media-url">/);
  assert.match(component, /aria-live="polite"/);
  assert.match(component, /aria-busy=\{submitting\}/);
  assert.match(component, /aria-invalid=/);
  assert.match(component, /aria-describedby="url-hint form-status"/);
  assert.match(component, /opens in a new tab/);
  assert.match(component, /target="_blank"/);
  assert.match(component, /rel="noopener noreferrer"/);
  assert.match(component, /referrerPolicy="no-referrer"/);
  assert.doesNotMatch(component, /\bdownload=/);
  assert.doesNotMatch(component, /\bBlob\b|URL\.createObjectURL|window\.open|localStorage|sessionStorage|indexedDB/i);
  assert.match(component, /function reset\(\)[\s\S]*setUrl\(""\);[\s\S]*setState\(initialResolverState\);/);
  assert.match(component, /useEffect\(\(\) => \(\) => managerRef\.current\?\.cancel\(\), \[\]\)/);
});

test("responsive and focus styles preserve narrow layouts and target sizes", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.site-header\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.card-heading\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.result-heading > div\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /\.result-heading h3\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /button, input\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.brand\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(css, /min-width:\s*\d{3,}px|width:\s*\d{3,}px/);
});
