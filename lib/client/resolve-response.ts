import { validateUrlSyntax } from "../security/url.ts";

export const CLIENT_MAX_VARIANTS = 8;

export type ClientErrorCode =
  | "invalid_request"
  | "invalid_url"
  | "request_too_large"
  | "unsupported_source"
  | "source_unavailable"
  | "protected_content"
  | "request_timeout"
  | "invalid_response";

export type ClientVariant = Readonly<{
  label: string;
  url: string;
  mediaType: string;
  fileSize: number | null;
}>;

export type ClientSuccess = Readonly<{
  ok: true;
  source: "nasa-images";
  title: string | null;
  mediaType: string;
  fileName: string | null;
  fileSize: number | null;
  variants: readonly ClientVariant[];
}>;

export type ClientFailure = Readonly<{ ok: false; code: ClientErrorCode }>;
export type ClientResolveResponse = ClientSuccess | ClientFailure;

const errorCodes = new Set<ClientErrorCode>([
  "invalid_request", "invalid_url", "request_too_large", "unsupported_source",
  "source_unavailable", "protected_content", "request_timeout", "invalid_response",
]);

function isErrorCode(value: unknown): value is ClientErrorCode {
  if (typeof value !== "string") return false;
  switch (value) {
    case "invalid_request":
    case "invalid_url":
    case "request_too_large":
    case "unsupported_source":
    case "source_unavailable":
    case "protected_content":
    case "request_timeout":
    case "invalid_response": return true;
    default: return false;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return actual.length === sortedExpected.length && actual.every((key, index) => key === sortedExpected[index]);
}

function isSize(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

function isMediaType(value: unknown): value is string {
  return typeof value === "string" && /^(?:video\/(?:mp4|webm|quicktime|ogg)|audio\/(?:mpeg|mp4|ogg|wav))$/.test(value);
}

function isFileName(value: unknown): value is string | null {
  return value === null || (
    typeof value === "string" && value.length > 0 && value.length <= 180 &&
    !/[\x00-\x1f\x7f/\\]/.test(value) && !value.includes("..")
  );
}

function parseVariant(value: unknown): ClientVariant | null {
  if (!isObject(value) || !hasKeys(value, ["fileSize", "label", "mediaType", "url"])) return null;
  if (
    typeof value.label !== "string" || value.label.length === 0 || value.label.length > 80 ||
    !isMediaType(value.mediaType) || !isSize(value.fileSize) || typeof value.url !== "string"
  ) return null;
  const url = validateUrlSyntax(value.url);
  if (!url.ok || url.value.hostname !== "images-assets.nasa.gov") return null;
  return {
    label: value.label,
    url: url.value.normalizedUrl,
    mediaType: value.mediaType,
    fileSize: value.fileSize,
  };
}

export function parseResolveResponse(value: unknown): ClientResolveResponse {
  if (!isObject(value) || typeof value.ok !== "boolean") return { ok: false, code: "invalid_response" };
  if (value.ok === false) {
    if (!hasKeys(value, ["error", "ok"]) || !isObject(value.error) || !hasKeys(value.error, ["code", "message"])) {
      return { ok: false, code: "invalid_response" };
    }
    if (!isErrorCode(value.error.code) || !errorCodes.has(value.error.code) || typeof value.error.message !== "string") {
      return { ok: false, code: "invalid_response" };
    }
    return { ok: false, code: value.error.code };
  }
  if (!hasKeys(value, ["fileName", "fileSize", "mediaType", "ok", "source", "title", "variants"])) {
    return { ok: false, code: "invalid_response" };
  }
  if (
    value.source !== "nasa-images" ||
    !(value.title === null || (typeof value.title === "string" && value.title.length > 0 && value.title.length <= 200)) ||
    !isMediaType(value.mediaType) || !isFileName(value.fileName) || !isSize(value.fileSize) ||
    !Array.isArray(value.variants) || value.variants.length === 0 || value.variants.length > CLIENT_MAX_VARIANTS
  ) return { ok: false, code: "invalid_response" };

  const variants: ClientVariant[] = [];
  const urls = new Set<string>();
  for (const candidate of value.variants) {
    const variant = parseVariant(candidate);
    if (!variant || urls.has(variant.url)) return { ok: false, code: "invalid_response" };
    urls.add(variant.url);
    variants.push(variant);
  }
  return {
    ok: true,
    source: "nasa-images",
    title: value.title,
    mediaType: value.mediaType,
    fileName: value.fileName,
    fileSize: value.fileSize,
    variants,
  };
}

export function formatFileSize(bytes: number | null): string | null {
  if (bytes === null) return null;
  if (bytes < 1_024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1_024;
  let unit = 0;
  while (value >= 1_024 && unit < units.length - 1) {
    value /= 1_024;
    unit += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function formatMediaType(mediaType: string): string {
  const [kind, format] = mediaType.split("/");
  const names: Record<string, string> = {
    mp4: "MP4", webm: "WebM", quicktime: "QuickTime", ogg: "Ogg",
    mpeg: "MP3", wav: "WAV",
  };
  return `${kind === "audio" ? "Audio" : "Video"} · ${names[format] ?? format.toUpperCase()}`;
}
