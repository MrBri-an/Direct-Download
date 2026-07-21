export function createNonce(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export function createContentSecurityPolicy(nonce: string, environment = process.env.NODE_ENV): string {
  const development = environment === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${development ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "media-src 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    ...(development ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function createNonceCspHeaders(
  incoming: Headers,
  environment = process.env.NODE_ENV,
  nonce = createNonce(),
) {
  const policy = createContentSecurityPolicy(nonce, environment);
  const requestHeaders = new Headers(incoming);
  requestHeaders.delete("x-nonce");
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.delete("content-security-policy");
  requestHeaders.set("content-security-policy", policy);
  return { nonce, policy, requestHeaders } as const;
}
