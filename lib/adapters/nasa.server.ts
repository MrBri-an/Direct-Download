import "server-only";

import { lookup } from "node:dns/promises";
import {
  getJson,
  SafeJsonClientError,
  type SafeJsonClientOptions,
} from "../network/json-client.server.ts";
import type { InternalResolverResult, SourceAdapter } from "../resolver/contract.ts";
import { failure } from "../resolver/response.ts";
import { validateDestination, type DnsResolver } from "../security/destination.server.ts";
import { validateUrlSyntax } from "../security/url.ts";

export const NASA_SOURCE = "nasa-images";
export const NASA_INPUT_HOSTNAMES = [{ type: "exact", hostname: "images.nasa.gov" }] as const;
export const NASA_API_HOSTNAMES = [{ type: "exact", hostname: "images-api.nasa.gov" }] as const;
export const NASA_MEDIA_HOSTNAMES = [{ type: "exact", hostname: "images-assets.nasa.gov" }] as const;

const MAX_NASA_ID_LENGTH = 100;
const MAX_SEARCH_ITEMS = 25;
const MAX_DATA_ITEMS = 8;
const MAX_ASSET_ITEMS = 100;
const MAX_VARIANTS = 8;
const MAX_TITLE_LENGTH = 200;

type JsonClient = (
  url: string,
  rules: typeof NASA_API_HOSTNAMES,
  signal: AbortSignal,
) => Promise<unknown>;

export type NasaAdapterOptions = Readonly<{
  jsonClient?: JsonClient;
  mediaDnsResolver?: DnsResolver;
}>;

const defaultDnsResolver: DnsResolver = async (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBoundedJson(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (value === null || typeof value === "boolean" || typeof value === "number") return true;
  if (typeof value === "string") return value.length <= 2_048;
  if (Array.isArray(value)) return value.length <= MAX_ASSET_ITEMS && value.every((item) => isBoundedJson(item, depth + 1));
  if (!isObject(value) || Object.keys(value).length > 32) return false;
  return Object.values(value).every((item) => isBoundedJson(item, depth + 1));
}

export function parseNasaDetailsUrl(normalizedUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(normalizedUrl);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" || url.hostname !== "images.nasa.gov" || url.port ||
    url.username || url.password || url.search || url.hash
  ) return null;
  const match = /^\/details\/([^/]+)$/.exec(url.pathname);
  if (!match) return null;
  const raw = match[1];
  let identifier: string;
  try {
    identifier = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (
    identifier.length === 0 || identifier.length > MAX_NASA_ID_LENGTH ||
    identifier.includes("%") || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(identifier)
  ) return null;
  return identifier;
}

type Metadata = Readonly<{ title: string; mediaType: "video" | "audio" }>;

function parseMetadata(value: unknown, nasaId: string): Metadata | InternalResolverResult {
  if (!isBoundedJson(value) || !isObject(value) || !isObject(value.collection) || !Array.isArray(value.collection.items)) {
    return failure("invalid_response");
  }
  const items = value.collection.items;
  if (items.length === 0) return failure("source_unavailable");
  if (items.length > MAX_SEARCH_ITEMS) return failure("invalid_response");

  const matches: Record<string, unknown>[] = [];
  for (const item of items) {
    if (!isObject(item) || !Array.isArray(item.data) || item.data.length === 0 || item.data.length > MAX_DATA_ITEMS) {
      return failure("invalid_response");
    }
    for (const datum of item.data) {
      if (!isObject(datum) || typeof datum.nasa_id !== "string") return failure("invalid_response");
      if (datum.nasa_id === nasaId) matches.push(datum);
    }
  }
  if (matches.length === 0) return failure("source_unavailable");
  if (matches.length !== 1) return failure("invalid_response");
  const match = matches[0];
  if (match.media_type !== "video" && match.media_type !== "audio") {
    return match.media_type === "image" ? failure("unsupported_source") : failure("invalid_response");
  }
  if (typeof match.title !== "string" || match.title.trim().length === 0 || match.title.length > MAX_TITLE_LENGTH) {
    return failure("invalid_response");
  }
  if (match.copyright !== undefined && match.copyright !== null) {
    if (typeof match.copyright !== "string") return failure("invalid_response");
    if (match.copyright.trim()) return failure("protected_content");
  }
  return { title: match.title.trim(), mediaType: match.media_type };
}

const mediaTypes = new Map<string, string>([
  ["mp4", "video/mp4"], ["webm", "video/webm"], ["mov", "video/quicktime"],
  ["ogv", "video/ogg"], ["mp3", "audio/mpeg"], ["m4a", "audio/mp4"],
  ["ogg", "audio/ogg"], ["wav", "audio/wav"],
]);

function assetFile(url: URL): { fileName: string; mediaType: string; original: boolean } | null {
  let rawName: string;
  try {
    rawName = decodeURIComponent(url.pathname.split("/").pop() ?? "");
  } catch {
    return null;
  }
  if (!rawName || rawName.length > 180 || /[\x00-\x1f\x7f/\\]/.test(rawName) || rawName.includes("..")) return null;
  const extension = rawName.split(".").pop()?.toLowerCase() ?? "";
  const mediaType = mediaTypes.get(extension);
  if (!mediaType) return null;
  return {
    fileName: rawName,
    mediaType,
    original: /(?:^|[~_.-])(?:orig|original)(?:[~_.-]|$)/i.test(rawName),
  };
}

type AssetCandidate = Readonly<{
  normalizedUrl: string;
  fileName: string;
  mediaType: string;
  original: boolean;
}>;

function parseAssetCandidates(value: unknown): AssetCandidate[] | null {
  if (!isBoundedJson(value) || !isObject(value) || !isObject(value.collection) || !Array.isArray(value.collection.items)) return null;
  if (value.collection.items.length === 0 || value.collection.items.length > MAX_ASSET_ITEMS) return null;
  const deduplicated = new Map<string, AssetCandidate>();
  for (const item of value.collection.items) {
    if (!isObject(item) || typeof item.href !== "string") return null;
    const syntax = validateUrlSyntax(item.href);
    if (!syntax.ok || syntax.value.hostname !== "images-assets.nasa.gov") continue;
    const file = assetFile(new URL(syntax.value.normalizedUrl));
    if (!file) continue;
    deduplicated.set(syntax.value.normalizedUrl, { normalizedUrl: syntax.value.normalizedUrl, ...file });
  }
  return [...deduplicated.values()].sort((left, right) => Number(right.original) - Number(left.original));
}

function clientFailure(error: unknown): InternalResolverResult {
  if (error instanceof SafeJsonClientError) return failure(error.code);
  return failure("source_unavailable");
}

export function createNasaAdapter(options: NasaAdapterOptions = {}): SourceAdapter {
  const jsonClient = options.jsonClient ?? ((url, rules, signal) => getJson(url, rules, signal));
  const resolveMediaDns = options.mediaDnsResolver ?? defaultDnsResolver;

  return {
    source: NASA_SOURCE,
    inputHostnames: NASA_INPUT_HOSTNAMES,
    mediaHostnames: NASA_MEDIA_HOSTNAMES,
    acceptsInput: (url) => parseNasaDetailsUrl(url) !== null,
    async resolve(destination, signal) {
      const nasaId = parseNasaDetailsUrl(destination.normalizedUrl);
      if (!nasaId) return failure("invalid_url");

      let metadataJson: unknown;
      try {
        const search = new URL("https://images-api.nasa.gov/search");
        search.searchParams.set("nasa_id", nasaId);
        metadataJson = await jsonClient(search.toString(), NASA_API_HOSTNAMES, signal);
      } catch (error) {
        return clientFailure(error);
      }
      const metadata = parseMetadata(metadataJson, nasaId);
      if ("ok" in metadata) return metadata;

      let assetsJson: unknown;
      try {
        assetsJson = await jsonClient(
          `https://images-api.nasa.gov/asset/${encodeURIComponent(nasaId)}`,
          NASA_API_HOSTNAMES,
          signal,
        );
      } catch (error) {
        return clientFailure(error);
      }
      const parsedCandidates = parseAssetCandidates(assetsJson);
      if (!parsedCandidates) return failure("invalid_response");
      const candidates = parsedCandidates.filter((candidate) => candidate.mediaType.startsWith(`${metadata.mediaType}/`));
      if (candidates.length === 0) return failure("invalid_response");

      const variants = [];
      for (const candidate of candidates) {
        if (variants.length === MAX_VARIANTS) break;
        const destinationResult = await validateDestination(
          candidate.normalizedUrl,
          NASA_MEDIA_HOSTNAMES,
          resolveMediaDns,
        );
        if (!destinationResult.ok) return failure("invalid_response");
        variants.push({
          label: candidate.fileName.slice(0, 80),
          url: candidate.normalizedUrl,
          mediaType: candidate.mediaType,
          fileSize: null,
        });
      }
      if (variants.length === 0) return failure("invalid_response");
      const first = variants[0];
      return {
        ok: true,
        source: NASA_SOURCE,
        title: metadata.title,
        mediaType: first.mediaType,
        fileName: candidates[0].fileName,
        fileSize: null,
        variants,
      };
    },
  };
}

export const nasaAdapter = createNasaAdapter();

export function createNasaJsonClient(options: SafeJsonClientOptions): JsonClient {
  return (url, rules, signal) => getJson(url, rules, signal, options);
}
