import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  NASA_API_HOSTNAMES,
  NASA_INPUT_HOSTNAMES,
  NASA_MEDIA_HOSTNAMES,
  NASA_SOURCE,
  createNasaAdapter,
  parseNasaDetailsUrl,
} from "../lib/adapters/nasa.server.ts";
import type { InternalResolverResult } from "../lib/resolver/contract.ts";
import { productionAdapters } from "../lib/resolver/registry.server.ts";
import type { DnsResolver } from "../lib/security/destination.server.ts";

const nasaId = "NASA_Example-01";
const detailsUrl = `https://images.nasa.gov/details/${nasaId}`;
const publicDns = async () => [{ address: "93.184.216.34", family: 4 }] as const;

function destination(url = detailsUrl) {
  return {
    normalizedUrl: url,
    hostname: "images.nasa.gov",
    addresses: [{ address: "93.184.216.34", family: 4 }] as const,
  };
}

function metadata(mediaType: string = "video", copyright?: unknown, id = nasaId): unknown {
  const datum: Record<string, unknown> = { nasa_id: id, media_type: mediaType, title: "Synthetic NASA record" };
  if (copyright !== undefined) datum.copyright = copyright;
  return { collection: { items: [{ data: [datum] }] } };
}

function assets(...hrefs: string[]): unknown {
  return { collection: { items: hrefs.map((href) => ({ href })) } };
}

async function runAdapter(responses: unknown[], mediaDnsResolver: DnsResolver = publicDns): Promise<{ result: InternalResolverResult; urls: string[] }> {
  const urls: string[] = [];
  const adapter = createNasaAdapter({
    jsonClient: async (url) => {
      urls.push(url);
      const response = responses.shift();
      if (response === undefined) throw new Error("unexpected synthetic request");
      return response;
    },
    mediaDnsResolver,
  });
  const result = await adapter.resolve(destination(), new AbortController().signal, async () => ({
    ok: false,
    error: { code: "invalid_url", message: "synthetic" },
  }));
  return { result, urls };
}

test("accepts only exact NASA details URLs and conservative identifiers", () => {
  assert.equal(parseNasaDetailsUrl(detailsUrl), nasaId);
  for (const url of [
    "https://images.nasa.gov.evil.example/details/ABC",
    "https://evilimages.nasa.gov/details/ABC",
    "https://images.nasa.gov/detail/ABC",
    "https://images.nasa.gov/details/ABC/extra",
    "https://images.nasa.gov/details/",
    "https://images.nasa.gov/details/ABC?x=1",
    "https://images.nasa.gov/details/ABC#fragment",
    "https://images.nasa.gov/details/bad%20id",
    "https://images.nasa.gov/details/double%252Dencoded",
    "https://images.nasa.gov/details/%2F",
  ]) assert.equal(parseNasaDetailsUrl(url), null, url);
});

test("declares only the three exact approved NASA hostnames", () => {
  assert.deepEqual(NASA_INPUT_HOSTNAMES, [{ type: "exact", hostname: "images.nasa.gov" }]);
  assert.deepEqual(NASA_API_HOSTNAMES, [{ type: "exact", hostname: "images-api.nasa.gov" }]);
  assert.deepEqual(NASA_MEDIA_HOSTNAMES, [{ type: "exact", hostname: "images-assets.nasa.gov" }]);
});

test("requires one exact metadata match and rejects empty or ambiguous results", async () => {
  for (const first of [
    { collection: { items: [] } },
    metadata("video", undefined, "OTHER_ID"),
    { collection: { items: [
      { data: [{ nasa_id: nasaId, media_type: "video", title: "One" }] },
      { data: [{ nasa_id: nasaId, media_type: "video", title: "Two" }] },
    ] } },
  ]) {
    const { result, urls } = await runAdapter([first]);
    assert.equal(result.ok, false);
    assert.equal(urls.length, 1);
  }
});

test("accepts video and audio through official search then asset endpoints", async () => {
  for (const [recordType, href, expectedType] of [
    ["video", "https://images-assets.nasa.gov/video/example~orig.mp4", "video/mp4"],
    ["audio", "https://images-assets.nasa.gov/audio/example~orig.mp3", "audio/mpeg"],
  ]) {
    const { result, urls } = await runAdapter([metadata(recordType), assets(href)]);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.source, NASA_SOURCE);
      assert.equal(result.mediaType, expectedType);
      assert.equal(result.variants[0].url, href);
    }
    assert.equal(urls.length, 2);
    assert.match(urls[0], /^https:\/\/images-api\.nasa\.gov\/search\?nasa_id=/);
    assert.equal(urls[1], `https://images-api.nasa.gov/asset/${nasaId}`);
    assert.equal(urls.some((url) => url.includes(detailsUrl)), false);
  }
});

test("rejects images, third-party copyright, and malformed metadata before asset lookup", async () => {
  const cases = [
    [metadata("image"), "unsupported_source"],
    [metadata("video", "Third Party Owner"), "protected_content"],
    [{ collection: { items: [{ data: [{ nasa_id: nasaId, media_type: "video" }] }] } }, "invalid_response"],
    [{ malformed: true }, "invalid_response"],
  ] as const;
  for (const [fixture, code] of cases) {
    const { result, urls } = await runAdapter([fixture]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, code);
    assert.equal(urls.length, 1);
  }
});

test("rejects malformed asset collections and unsafe or unsupported asset URLs", async () => {
  const invalidAssets = [
    { collection: { items: [{ nope: true }] } },
    assets("https://other.nasa.gov/file.mp4"),
    assets("http://images-assets.nasa.gov/file.mp4"),
    assets("https://127.0.0.1/file.mp4"),
    assets("https://images-assets.nasa.gov/file.jpg"),
    assets("https://images-assets.nasa.gov/file.m3u8"),
    assets("https://images-assets.nasa.gov/file.mpd"),
    assets("https://images-assets.nasa.gov/file.json"),
  ];
  for (const fixture of invalidAssets) {
    const { result } = await runAdapter([metadata(), fixture]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "invalid_response");
  }
});

test("deduplicates variants, caps them at eight, and prefers source-marked originals", async () => {
  const hrefs = [
    "https://images-assets.nasa.gov/video/example~small.mp4",
    "https://images-assets.nasa.gov/video/example~orig.mp4",
    "https://IMAGES-ASSETS.NASA.GOV:443/video/example~orig.mp4",
    ...Array.from({ length: 10 }, (_, index) => `https://images-assets.nasa.gov/video/example-${index}.webm`),
  ];
  const { result } = await runAdapter([metadata(), assets(...hrefs)]);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.variants.length, 8);
    assert.equal(result.variants[0].url, "https://images-assets.nasa.gov/video/example~orig.mp4");
    assert.equal(result.fileName, "example~orig.mp4");
    assert.equal(result.variants[0].label, "example~orig.mp4");
  }
});

test("generates safe filenames and rejects unsafe media DNS without fetching media", async () => {
  const safe = await runAdapter([
    metadata(),
    assets("https://images-assets.nasa.gov/video/NASA%20Example~orig.mp4"),
  ]);
  assert.equal(safe.result.ok, true);
  if (safe.result.ok) assert.equal(safe.result.fileName, "NASA Example~orig.mp4");
  assert.equal(safe.urls.every((url) => url.startsWith("https://images-api.nasa.gov/")), true);

  const unsafe = await runAdapter(
    [metadata(), assets("https://images-assets.nasa.gov/video/example.mp4")],
    async () => [{ address: "127.0.0.1", family: 4 }],
  );
  assert.equal(unsafe.result.ok, false);
});

test("NASA adapter and production registry remain server-only and exclusive", async () => {
  const source = await readFile(new URL("../lib/adapters/nasa.server.ts", import.meta.url), "utf8");
  assert.match(source, /^import "server-only";\r?\n/);
  assert.deepEqual(productionAdapters.map((item) => item.source), [NASA_SOURCE]);
});
