import { parseResolveResponse, type ClientErrorCode, type ClientSuccess } from "./resolve-response.ts";
import { validateUrlSyntax } from "../security/url.ts";

export const CLIENT_TIMEOUT_MS = 12_000;

export type ResolverViewState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "local_error" | "offline" | "network_error"; message: string }>
  | Readonly<{ status: "submitting" }>
  | Readonly<{ status: "success"; result: ClientSuccess }>
  | Readonly<{ status: "error"; code: ClientErrorCode; message: string }>;

export const initialResolverState: ResolverViewState = { status: "idle" };

export const ERROR_MESSAGES: Readonly<Record<ClientErrorCode, string>> = {
  invalid_request: "The request could not be processed.",
  invalid_url: "Enter a valid NASA video or audio details link.",
  request_too_large: "The request is too large.",
  unsupported_source: "This source is not supported. Use an official NASA details link.",
  protected_content: "This item cannot be offered for download.",
  source_unavailable: "NASA is currently unavailable. Please try again.",
  request_timeout: "The request took too long. Please try again.",
  invalid_response: "The source returned an unexpected response.",
};

export function canSubmit(state: ResolverViewState): boolean {
  return state.status !== "submitting";
}

export function isInputInvalid(state: ResolverViewState): boolean {
  return (
    (state.status === "local_error" && state.message === ERROR_MESSAGES.invalid_url) ||
    (state.status === "error" && state.code === "invalid_url")
  );
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type ResolverManagerOptions = Readonly<{
  fetcher?: FetchLike;
  isOnline?: () => boolean;
  timeoutMs?: number;
}>;

export class ResolverRequestManager {
  private active: AbortController | null = null;
  private sequence = 0;
  private readonly fetcher: FetchLike;
  private readonly isOnline: () => boolean;
  private readonly timeoutMs: number;

  constructor(options: ResolverManagerOptions = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.isOnline = options.isOnline ?? (() => navigator.onLine);
    this.timeoutMs = options.timeoutMs ?? CLIENT_TIMEOUT_MS;
  }

  cancel(): void {
    this.sequence += 1;
    this.active?.abort();
    this.active = null;
  }

  async submit(url: string, update: (state: ResolverViewState) => void): Promise<void> {
    this.cancel();
    const validation = validateUrlSyntax(url);
    if (!validation.ok) {
      update({ status: "local_error", message: ERROR_MESSAGES.invalid_url });
      return;
    }
    if (!this.isOnline()) {
      update({ status: "offline", message: "You appear to be offline. Check your connection and retry." });
      return;
    }

    const requestSequence = ++this.sequence;
    const controller = new AbortController();
    this.active = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    update({ status: "submitting" });

    try {
      const response = await this.fetcher("/api/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal,
      });
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        if (requestSequence === this.sequence) {
          update({ status: "error", code: "invalid_response", message: ERROR_MESSAGES.invalid_response });
        }
        return;
      }
      if (requestSequence !== this.sequence) return;
      const parsed = parseResolveResponse(body);
      if (parsed.ok) update({ status: "success", result: parsed });
      else update({ status: "error", code: parsed.code, message: ERROR_MESSAGES[parsed.code] });
    } catch {
      if (requestSequence !== this.sequence) return;
      if (timedOut) update({ status: "error", code: "request_timeout", message: ERROR_MESSAGES.request_timeout });
      else if (!this.isOnline()) update({ status: "offline", message: "You appear to be offline. Check your connection and retry." });
      else update({ status: "network_error", message: "The request could not be completed. Please try again." });
    } finally {
      clearTimeout(timer);
      if (requestSequence === this.sequence) this.active = null;
    }
  }
}

export type ClipboardWriter = Readonly<{ writeText(value: string): Promise<void> }>;

export async function copyMediaLink(url: string, clipboard: ClipboardWriter): Promise<"copied" | "denied"> {
  const parsed = parseResolveResponse({
    ok: true,
    source: "nasa-images",
    title: null,
    mediaType: "video/mp4",
    fileName: null,
    fileSize: null,
    variants: [{ label: "Link", url, mediaType: "video/mp4", fileSize: null }],
  });
  if (!parsed.ok) return "denied";
  try {
    await clipboard.writeText(parsed.variants[0].url);
    return "copied";
  } catch {
    return "denied";
  }
}
