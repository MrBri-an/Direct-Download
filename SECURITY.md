# Security policy

## Supported boundary

Permitted Media is a stateless resolver for authorized, non-DRM media. NASA's Image and Video Library is the only supported source. Input URLs must be HTTPS `images.nasa.gov/details/{nasa_id}` links; all other sources fail closed. Successful responses contain metadata and validated direct `images-assets.nasa.gov` links only.

The application does not proxy, cache, inspect, or store media. It has no accounts, database, cookies, analytics, or download history. Request and response values exist only in memory for the current operation. NASA and hosting providers may nevertheless retain ordinary infrastructure access logs.

## Application controls

- URL parsing is default-deny and rejects non-HTTPS URLs, credentials, fragments, unsupported ports, IP literals, malformed hostnames, and hosts outside exact NASA allowlists.
- Every outbound hop performs fresh DNS resolution. All returned addresses must be public; private, loopback, link-local, reserved, documentation, multicast, and metadata ranges fail closed.
- HTTPS connects through a fresh, non-pooled socket pinned to one validated IP while preserving the original hostname for the Host header, SNI, and certificate verification. TLS 1.2 is the minimum.
- Redirects are HTTPS-only, revalidated and repinned, limited to three, and subject to a 2 KiB Location limit.
- Resolver bodies are limited to 4 KiB. Upstream JSON is limited to 256 KiB with a 16 KiB header limit, a 3-second connection timeout, and an 8-second total deadline covering redirects and body reads.
- Outbound headers are fixed. User headers, credentials, cookies, referrers, forwarding headers, and proxy settings are not forwarded.
- Security-sensitive destination, resolver, adapter, and network modules are server-only.
- Browser documents use a unique request nonce, strict-dynamic CSP, no-store caching, restrictive permissions, cross-origin isolation headers, clickjacking protections, and production-only HSTS.
- `POST /api/resolve` checks Origin and Fetch Metadata when browsers provide them and emits no CORS permission.

## Known limitations

Nonce CSP requires dynamic rendering and prevents CDN caching of HTML. Production nonce attachment and hosting-header behavior must be verified after deployment because repository policy prohibits production builds and this phase does not authorize deployment. Application controls do not replace platform-level TLS, DDoS protection, patching, or access-log governance. DNS and certificate security ultimately depend on the runtime, DNS resolver, certificate authorities, and hosting platform. Direct downloads are governed by NASA and browser behavior.

## Reporting a vulnerability

Do not include secrets, user-submitted links, signed media URLs, captured provider responses, or personal data in a report. Use the repository's private vulnerability-reporting feature if enabled; otherwise contact the repository owner through the repository's established contact channel. Describe the affected version, impact, and minimal reproduction steps. Do not perform destructive testing or access data that is not yours.

## Deployment security checklist

- Use a supported Node.js release and install exactly from the committed lockfile without approving unexpected lifecycle scripts.
- Review runtime and development dependency audits; remediate reachable vulnerabilities through an explicitly reviewed exact-version update.
- Verify HTTPS redirection and `Strict-Transport-Security: max-age=31536000` on the production domain. Do not add subdomain coverage or preload without domain-level approval.
- Verify one CSP header per HTML response, unique matching script/style nonces, no `unsafe-inline` or `unsafe-eval` in production, and `Cache-Control: no-store`.
- Verify static browser headers and that API/static asset routes do not receive document nonce processing.
- Verify resolver responses retain all no-store headers, same-origin checks, and no CORS allow-origin header.
- Confirm no analytics, trackers, cookies, third-party scripts/fonts, storage, media proxy, or additional source adapters are enabled.
- Configure hosting log retention and access controls consistently with the privacy notice; never log request bodies or resolved URLs.
- Run tests, lint, type-check, and a permitted production runtime header check before release.
