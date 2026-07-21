import { hostnameMatchesAllowlist, type HostnameAllowlistRule } from "../security/destination.server.ts";
import { validateUrlSyntax } from "../security/url.ts";
import type { ResolveErrorCode, ResolverResponse, SuccessfulResolverResponse } from "./contract.ts";

const MAX_SOURCE_LENGTH = 64;
const MAX_TITLE_LENGTH = 200;
const MAX_LABEL_LENGTH = 80;
const MAX_FILENAME_LENGTH = 180;
const MAX_VARIANTS = 8;

const messages: Record<ResolveErrorCode, string> = {
  invalid_request: "Send a valid JSON request.",
  invalid_url: "Enter a valid HTTPS URL.",
  request_too_large: "The request is too large.",
  unsupported_source: "This source cannot be downloaded through the tool.",
  source_unavailable: "The source is temporarily unavailable.",
  protected_content: "This content cannot be downloaded through the tool.",
  request_timeout: "The source took too long to respond.",
  invalid_response: "The source returned an invalid response.",
};

export function failure(code: ResolveErrorCode): ResolverResponse {
  return { ok: false, error: { code, message: messages[code] } };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && actual.every((key, index) => key === [...keys].sort()[index]);
}

function isNullableSize(value: unknown): value is number | null {
  return value === null || (Number.isSafeInteger(value) && (value as number) >= 0);
}

function isMediaType(value: unknown): value is string {
  return typeof value === "string" && /^(?:audio|video)\/[a-z0-9][a-z0-9.+-]*$/i.test(value);
}

function isSafeFileName(value: unknown): value is string | null {
  return value === null || (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_FILENAME_LENGTH &&
    !/[\x00-\x1f\x7f/\\]/.test(value) &&
    value !== "." &&
    value !== ".." &&
    !value.includes("..")
  );
}

export function validateSuccessfulResponse(
  candidate: unknown,
  mediaHostnames: readonly HostnameAllowlistRule[],
): SuccessfulResolverResponse | null {
  if (!isPlainObject(candidate) || !hasExactKeys(candidate, [
    "fileName", "fileSize", "mediaType", "ok", "source", "title", "variants",
  ])) return null;
  if (
    candidate.ok !== true ||
    typeof candidate.source !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(candidate.source) ||
    candidate.source.length > MAX_SOURCE_LENGTH ||
    !(candidate.title === null || (typeof candidate.title === "string" && candidate.title.length > 0 && candidate.title.length <= MAX_TITLE_LENGTH)) ||
    !isMediaType(candidate.mediaType) ||
    !isSafeFileName(candidate.fileName) ||
    !isNullableSize(candidate.fileSize) ||
    !Array.isArray(candidate.variants) ||
    candidate.variants.length === 0 ||
    candidate.variants.length > MAX_VARIANTS
  ) return null;

  const urls = new Set<string>();
  for (const variant of candidate.variants) {
    if (!isPlainObject(variant) || !hasExactKeys(variant, ["fileSize", "label", "mediaType", "url"])) return null;
    if (
      typeof variant.label !== "string" || variant.label.length === 0 || variant.label.length > MAX_LABEL_LENGTH ||
      !isMediaType(variant.mediaType) || !isNullableSize(variant.fileSize) || typeof variant.url !== "string"
    ) return null;
    const url = validateUrlSyntax(variant.url);
    if (!url.ok || !hostnameMatchesAllowlist(url.value.hostname, mediaHostnames)) return null;
    if (urls.has(url.value.normalizedUrl)) return null;
    urls.add(url.value.normalizedUrl);
  }

  return candidate as unknown as SuccessfulResolverResponse;
}

export function normalizeInternalResult(
  candidate: unknown,
  mediaHostnames: readonly HostnameAllowlistRule[],
): ResolverResponse {
  if (isPlainObject(candidate) && candidate.ok === false && hasExactKeys(candidate, ["error", "ok"])) {
    const error = candidate.error;
    if (isPlainObject(error) && hasExactKeys(error, ["code", "message"]) && typeof error.code === "string" && error.code in messages) {
      return failure(error.code as ResolveErrorCode);
    }
  }
  const success = validateSuccessfulResponse(candidate, mediaHostnames);
  return success ?? failure("invalid_response");
}
