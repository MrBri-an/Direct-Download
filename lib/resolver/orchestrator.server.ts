import "server-only";

import {
  hostnameMatchesAllowlist,
  validateDestination,
  validateRedirectDestination,
} from "../security/destination.server.ts";
import { validateUrlSyntax } from "../security/url.ts";
import type { ResolverDependencies, ResolverResponse, SourceAdapter } from "./contract.ts";
import { failure, normalizeInternalResult } from "./response.ts";

function selectAdapter(hostname: string, adapters: readonly SourceAdapter[]): SourceAdapter | undefined {
  return adapters.find((adapter) => hostnameMatchesAllowlist(hostname, adapter.inputHostnames));
}

export async function resolveUrl(
  input: unknown,
  signal: AbortSignal,
  dependencies: ResolverDependencies,
): Promise<ResolverResponse> {
  const syntax = validateUrlSyntax(input);
  if (!syntax.ok) return failure("invalid_url");

  const adapter = selectAdapter(syntax.value.hostname, dependencies.adapters);
  if (!adapter) return failure("unsupported_source");
  if (adapter.acceptsInput && !adapter.acceptsInput(syntax.value.normalizedUrl)) {
    return failure("invalid_url");
  }

  const destination = await validateDestination(
    syntax.value.normalizedUrl,
    adapter.inputHostnames,
    dependencies.resolveDns,
  );
  if (!destination.ok) return failure("invalid_url");

  const validateRedirect = (target: unknown) =>
    validateRedirectDestination(target, adapter.inputHostnames, dependencies.resolveDns);

  try {
    const result = await adapter.resolve(destination.value, signal, validateRedirect);
    return normalizeInternalResult(result, adapter.mediaHostnames);
  } catch {
    return failure("source_unavailable");
  }
}
