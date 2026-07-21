import assert from "node:assert/strict";
import test from "node:test";
import {
  formatFileSize,
  formatMediaType,
  parseResolveResponse,
} from "../lib/client/resolve-response.ts";

function success(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    source: "nasa-images",
    title: "Synthetic NASA media",
    mediaType: "video/mp4",
    fileName: "example.mp4",
    fileSize: null,
    variants: [{
      label: "example.mp4",
      url: "https://images-assets.nasa.gov/video/example.mp4",
      mediaType: "video/mp4",
      fileSize: null,
    }],
    ...overrides,
  };
}

test("parses a strict NASA success response", () => {
  const parsed = parseResolveResponse(success());
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.source, "nasa-images");
    assert.equal(parsed.variants.length, 1);
  }
});

test("parses valid normalized error responses without trusting their messages", () => {
  const parsed = parseResolveResponse({
    ok: false,
    error: { code: "protected_content", message: "provider detail" },
  });
  assert.deepEqual(parsed, { ok: false, code: "protected_content" });
});

test("rejects malformed responses and unexpected properties", () => {
  for (const value of [null, [], {}, { ok: true }, { ...success(), extra: true }, {
    ok: false,
    error: { code: "unsupported_source", message: "x", extra: true },
  }]) assert.deepEqual(parseResolveResponse(value), { ok: false, code: "invalid_response" });
});

test("rejects unsafe, non-NASA, and duplicate variant URLs", () => {
  const variants = [
    "http://images-assets.nasa.gov/video/file.mp4",
    "https://other.example/video/file.mp4",
    "https://127.0.0.1/video/file.mp4",
    "https://user:pass@images-assets.nasa.gov/video/file.mp4",
    "https://images-assets.nasa.gov/video/file.mp4#fragment",
  ];
  for (const url of variants) {
    assert.deepEqual(parseResolveResponse(success({ variants: [{
      label: "File", url, mediaType: "video/mp4", fileSize: null,
    }] })), { ok: false, code: "invalid_response" });
  }
  assert.deepEqual(parseResolveResponse(success({ variants: [
    { label: "One", url: "https://images-assets.nasa.gov/video/file.mp4", mediaType: "video/mp4", fileSize: null },
    { label: "Two", url: "https://IMAGES-ASSETS.NASA.GOV:443/video/file.mp4", mediaType: "video/mp4", fileSize: null },
  ] })), { ok: false, code: "invalid_response" });
});

test("formats file sizes and media types for display", () => {
  assert.equal(formatFileSize(null), null);
  assert.equal(formatFileSize(900), "900 B");
  assert.equal(formatFileSize(1_536), "1.5 KB");
  assert.equal(formatFileSize(5 * 1_024 * 1_024), "5.0 MB");
  assert.equal(formatMediaType("video/quicktime"), "Video · QuickTime");
  assert.equal(formatMediaType("audio/mpeg"), "Audio · MP3");
});

test("accepts bounded long titles and labels but rejects overflow", () => {
  const title = "T".repeat(200);
  const label = "L".repeat(80);
  const bounded = success({ title, variants: [{
    label, url: "https://images-assets.nasa.gov/video/example.mp4", mediaType: "video/mp4", fileSize: null,
  }] });
  assert.equal(parseResolveResponse(bounded).ok, true);
  assert.equal(parseResolveResponse({ ...bounded, title: title + "T" }).ok, false);
  assert.equal(parseResolveResponse({ ...bounded, variants: [{
    label: label + "L", url: "https://images-assets.nasa.gov/video/example.mp4", mediaType: "video/mp4", fileSize: null,
  }] }).ok, false);
});

test("accepts multiple safe variants and maps unknown error codes safely", () => {
  const variants = [
    { label: "MP4", url: "https://images-assets.nasa.gov/video/example.mp4", mediaType: "video/mp4", fileSize: null },
    { label: "WebM", url: "https://images-assets.nasa.gov/video/example.webm", mediaType: "video/webm", fileSize: null },
  ];
  const parsed = parseResolveResponse(success({ variants }));
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.variants.length, 2);
  assert.deepEqual(parseResolveResponse({
    ok: false, error: { code: "unexpected_provider_code", message: "untrusted detail" },
  }), { ok: false, code: "invalid_response" });
});
