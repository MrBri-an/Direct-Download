export const MAX_URL_LENGTH = 2_048;

export type UrlValidationErrorCode =
  | "invalid_type"
  | "empty_url"
  | "url_too_long"
  | "invalid_url"
  | "invalid_protocol"
  | "credentials_not_allowed"
  | "fragment_not_allowed"
  | "port_not_allowed"
  | "invalid_hostname"
  | "ip_literal_not_allowed";

export type UrlValidationResult =
  | {
      ok: true;
      value: {
        normalizedUrl: string;
        hostname: string;
      };
    }
  | {
      ok: false;
      error: {
        code: UrlValidationErrorCode;
        message: string;
      };
    };

const messages: Record<UrlValidationErrorCode, string> = {
  invalid_type: "Enter a URL as text.",
  empty_url: "Enter a media URL to continue.",
  url_too_long: "The URL is too long.",
  invalid_url: "Enter a complete, valid URL.",
  invalid_protocol: "Use a secure URL that begins with https://.",
  credentials_not_allowed: "URLs containing sign-in details are not accepted.",
  fragment_not_allowed: "Remove the URL fragment before continuing.",
  port_not_allowed: "Only the standard HTTPS port is accepted.",
  invalid_hostname: "The URL hostname is invalid.",
  ip_literal_not_allowed: "IP-address URLs are not accepted.",
};

function failure(code: UrlValidationErrorCode): UrlValidationResult {
  return { ok: false, error: { code, message: messages[code] } };
}

function isCanonicalIpv4(hostname: string): boolean {
  const parts = hostname.split(".");
  return (
    parts.length === 4 &&
    parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)
  );
}

function isValidDnsHostname(hostname: string): boolean {
  if (!hostname || hostname.length > 253 || hostname.includes(":")) return false;

  return hostname.split(".").every(
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
  );
}

export function validateUrlSyntax(input: unknown): UrlValidationResult {
  if (typeof input !== "string") return failure("invalid_type");

  const trimmed = input.trim();
  if (!trimmed) return failure("empty_url");
  if (trimmed.length > MAX_URL_LENGTH) return failure("url_too_long");

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return failure("invalid_url");
  }

  if (parsed.protocol !== "https:") return failure("invalid_protocol");
  if (parsed.username || parsed.password) return failure("credentials_not_allowed");
  if (parsed.hash) return failure("fragment_not_allowed");
  if (parsed.port && parsed.port !== "443") return failure("port_not_allowed");

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!hostname) return failure("invalid_hostname");
  if (isCanonicalIpv4(hostname) || hostname.includes(":")) {
    return failure("ip_literal_not_allowed");
  }
  if (!isValidDnsHostname(hostname)) return failure("invalid_hostname");

  parsed.hostname = hostname;
  return {
    ok: true,
    value: {
      normalizedUrl: parsed.toString(),
      hostname,
    },
  };
}
