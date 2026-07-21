import type {
  DestinationValidationResult,
  DnsResolver,
  HostnameAllowlistRule,
} from "../security/destination.server.ts";

export type ResolveRequest = Readonly<{ url: string }>;

export type ResolveErrorCode =
  | "invalid_request"
  | "invalid_url"
  | "request_too_large"
  | "unsupported_source"
  | "source_unavailable"
  | "protected_content"
  | "request_timeout"
  | "invalid_response";

export type MediaVariant = Readonly<{
  label: string;
  url: string;
  mediaType: string;
  fileSize: number | null;
}>;

export type SuccessfulResolverResponse = Readonly<{
  ok: true;
  source: string;
  title: string | null;
  mediaType: string;
  fileName: string | null;
  fileSize: number | null;
  variants: readonly MediaVariant[];
}>;

export type FailedResolverResponse = Readonly<{
  ok: false;
  error: Readonly<{ code: ResolveErrorCode; message: string }>;
}>;

export type ResolverResponse = SuccessfulResolverResponse | FailedResolverResponse;
export type InternalResolverResult = ResolverResponse;

export type RedirectValidator = (target: unknown) => Promise<DestinationValidationResult>;

export interface SourceAdapter {
  readonly source: string;
  readonly inputHostnames: readonly HostnameAllowlistRule[];
  readonly mediaHostnames: readonly HostnameAllowlistRule[];
  acceptsInput?(normalizedUrl: string): boolean;
  resolve(
    destination: Extract<DestinationValidationResult, { ok: true }>["value"],
    signal: AbortSignal,
    validateRedirect: RedirectValidator,
  ): Promise<InternalResolverResult>;
}

export type ResolverDependencies = Readonly<{
  adapters: readonly SourceAdapter[];
  resolveDns: DnsResolver;
}>;
