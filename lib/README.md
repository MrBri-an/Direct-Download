# Library boundary

The library contains the shared security boundary, resolver foundation, NASA adapter, browser workflow, Phase 6 hardening, and Phase 7 QA corrections:

- `security/url.ts` provides browser-safe URL syntax validation and normalization. It accepts only HTTPS URLs and rejects credentials, fragments, unsupported ports, invalid hostnames, and IP-literal destinations.
- `security/destination.server.ts` is explicitly guarded by `server-only`. It applies exact-hostname or safe-subdomain allowlist rules, resolves hostnames through an injectable DNS resolver, rejects unsafe IPv4 and IPv6 results, and revalidates redirect destinations through the same checks.

- `resolver/contract.ts` defines strict request, response, media-variant, internal-result, and future source-adapter contracts.
- `security/csp.ts` builds unique cryptographic nonces and environment-specific strict CSP values for document requests.
- `resolver/handler.server.ts` enforces browser same-origin metadata before bounded JSON body processing for stateless `POST /api/resolve` requests and attaches no-store and privacy headers to every response.
- `resolver/orchestrator.server.ts` enforces syntax validation, adapter selection, destination validation, redirect revalidation, and adapter-output validation in that order.
- `network/json-client.server.ts` is the bounded server-only JSON client. It validates DNS immediately before every hop, creates an isolated non-pooled connection pinned to one validated public address, preserves the hostname for Host/SNI/certificate checks, requires TLS 1.2+, rejects malformed response framing, and revalidates bounded HTTPS redirects within one total deadline.
- `adapters/nasa.server.ts` accepts only official `images.nasa.gov/details/{nasa_id}` inputs, uses the official `images-api.nasa.gov` JSON API, and returns validated direct URLs from `images-assets.nasa.gov`.
- `resolver/registry.server.ts` contains exactly the `nasa-images` production adapter.
- `client/resolve-response.ts` strictly validates normalized API responses in the browser without importing server-only modules.
- `client/resolve-workflow.ts` provides local URL validation, POST-only resolver requests, cancellation, a 12-second client timeout, safe error mapping, and temporary in-memory state transitions.

The browser form calls `POST /api/resolve` with JSON and keeps input and results only in current component memory. Clearing or refreshing removes this state, and no download history is stored. Phase 7 limits `aria-invalid` to URL failures, exposes form busy state, preserves final/reset focus, and safely contains long text and narrow layouts. The NASA adapter performs no HTML scraping and rejects image-only records and records with identified third-party copyright information. Users must follow NASA's usage and attribution guidelines. Direct NASA links let media transfer from NASA to the browser; the application cannot guarantee whether a browser downloads immediately or opens the file for saving. Mobile users may need their browser's Share, Save, or Download option. No sources or dependencies changed in Phase 7. Runtime HTTP, physical-device, live NASA, production CSP, and production performance checks remain documented in `QA.md`. Phase 8 requires explicit approval.
