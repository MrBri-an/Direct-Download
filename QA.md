# Phase 7 QA record

Date: 2026-07-21

Environment: Windows, Node.js test runner, source inspection, and attempted Next.js 16.2.10 development runtime

Boundary: NASA Image and Video Library remains the only source. No live NASA request or media transfer was performed.

## Scope tested

Phase 7 reviewed the existing form and resolver workflow, privacy page, responsive CSS, metadata, CSP and HTTP header configuration, URL/DNS/HTTPS boundaries, NASA adapter, client response validation, cancellation behavior, error normalization, dependency footprint, and application privacy invariants. The review did not add product functionality, sources, storage, telemetry, or dependencies.

## Automated checks

The Node test suite verifies empty and invalid input, unsupported sources, strict NASA URL shape, submitting state, duplicate prevention, cancellation, timeout, offline handling, retry, malformed responses, protected/unavailable errors, synthetic success, multiple variants, clipboard outcomes, reset source behavior, stale-response suppression, bounded long text, safe unknown-error mapping, privacy invariants, CSP environments, same-origin API handling, DNS/SSRF controls, isolated pinned HTTPS, response limits, adapter exclusivity, and no media-body request behavior.

Final verification: **72 tests passed, 0 failed**; ESLint passed with zero warnings; strict TypeScript checking passed. The existing Node `MODULE_TYPELESS_PACKAGE_JSON` warning remains intentionally unchanged.

## Runtime checks

The development server was attempted with Next telemetry disabled. The sandboxed run failed because Next could not spawn its worker (`EPERM`). An approved elevated retry reported Next ready, but the scripted local HTTP probe did not establish a connection before timeout; a previous timed-out job also left a port-3000 process that was explicitly terminated. Ports 3000 and 3217 were subsequently verified to have no listening development server.

Because no HTTP responses were captured, the following remain **unverified at runtime**: `/`, `/privacy`, and API statuses; no-store/CORS/cookie headers; per-document nonce uniqueness; rendered script nonce attachment; static-asset matcher behavior; development CSP console behavior; and runtime security-header presence. Their builders and route behavior remain covered structurally and by unit tests. Production CSP and HSTS remain unverified because production builds and deployment are prohibited.

## Functional workflow audit

| Item | Result | Evidence |
| --- | --- | --- |
| Empty/invalid input | Passed | Client and URL-validation tests |
| Unsupported source | Passed | Resolver rejects before DNS; runtime unit test |
| Valid NASA URL shape | Passed synthetically | Parser and adapter fixtures; no live NASA request |
| Loading and duplicate prevention | Passed | State sequence and `canSubmit` tests |
| Cancellation, timeout, stale response | Passed | Injected fetch/abort tests |
| Offline and retry | Passed | Injected online state and retry test |
| Malformed API response | Passed | Safe `invalid_response` mapping |
| Protected/source unavailable | Passed | Normalized synthetic failures |
| Synthetic success and multiple variants | Passed | Strict client/adapter response tests |
| Copy success/failure | Passed | Injected clipboard writer tests |
| Reset/clear | Source-verified | Clears URL/result/clipboard and returns focus |
| Privacy navigation | Source-verified | Named internal link and back link; runtime navigation pending |
| Refresh clears state | Source-verified | Component-only state; no persistence APIs |
| No URL in page path/query | Passed | Fixed POST endpoint and privacy scan |

## Accessibility checklist

- Passed by source/test review: one page-level heading per page, logical heading order, visible label, `type="url"`, `inputMode="url"`, autocomplete disabled, valid described-by references, error/status association, polite atomic status, semantic form submission, natural tab order, no positive tabindex, programmatic final-state focus, reset focus, text error cues, 44px controls and principal links, reduced-motion handling, explicit external-link purpose, named Privacy link, and no duplicate IDs or invalid ARIA found.
- Corrected: `aria-invalid` now applies only to actual URL validation failures, not clipboard/network/provider failures; the form exposes `aria-busy`; the programmatically focused status has the standard focus ring; external links state that they open a new tab.
- Contrast review: calculated light-theme ratios include muted text 6.36:1, primary text 5.41:1, borders at least 3.27:1, and focus 7.98:1. Dark-theme muted text is 8.65:1, primary 6.87:1, borders 3.95:1, and focus 12.30:1. These meet the applicable stated text/non-text thresholds for the reviewed pairs.
- Manual verification still required: assistive-technology announcement behavior, full keyboard traversal in real browsers, 200% zoom, platform clipboard permission behavior, and visual focus under browser/OS high-contrast modes.

## Responsive viewport matrix

No browser automation framework was installed. Every target received source-level CSS review; physical rendering remains manual.

| Viewport | Source review | Manual device/browser |
| --- | --- | --- |
| 320 × 568 | Passed after wrap/containment fixes | Required |
| 360 × 800 | Passed | Required |
| 390 × 844 | Passed | Required |
| 430 × 932 | Passed | Required |
| 768 × 1024 | Passed | Required |
| 1024 × 768 | Passed | Required |
| 1280 × 800 | Passed | Required |
| 1440 × 900 | Passed | Required |

The header and analyzer heading now wrap on narrow screens. Long result titles and labels use shrink containment and `overflow-wrap`; variant actions remain stacked below 42rem and become rows above it. Layout uses flexible maximum widths, no fixed content heights, no large fixed minimum widths, and 1rem mobile gutters. Focus outlines are not inside clipped result/card containers. Actual horizontal-overflow, zoom, touch overlap, and layout-shift behavior require browser rendering.

## Security and privacy regressions

Automated tests retain HTTPS-only parsing, credential/IP/private-range rejection, exact allowlists, redirect revalidation, DNS pinning, fresh sockets, TLS 1.2, header/body/deadline limits, same-origin API checks, NASA-only production registration, copyright rejection, no-store API behavior, nonce CSP environment differences, and fixed outbound headers. Empty adapter selection fails closed. Media URLs are returned as direct links; no media fetch, Blob conversion, proxy, or relay exists.

The runtime-source privacy scan found no local/session storage, IndexedDB, cookie API, beacon, tracking pixel, session replay, fingerprinting, URL logging, download-history storage, submitted URL route/query construction, client telemetry, or third-party script/font loading. No application `Set-Cookie` code exists. State is component/request memory only, and the privacy wording remains accurate. Runtime response confirmation of no `Set-Cookie` remains pending with the other server checks.

## Error-resilience audit

Passed with synthetic tests: malformed JSON, empty/mixed DNS results, malformed upstream data, oversized request bodies, oversized/mismatched upstream bodies, aborts, timeouts, redirect limits, unmount cancellation source invariant, stale-response exclusion, clipboard denial, unknown error-code normalization, and non-disclosure of submitted URLs/provider details. Cancellation uses abort signals and destroys outbound work; runtime socket observation was not performed.

## Performance review

- Four direct runtime dependencies are declared (`next`, `react`, `react-dom`, `server-only`); the installed runtime tree contains 22 entries excluding the root.
- One intentional Client Component contains the interactive form; page/layout/privacy remain Server Components. Its client imports are limited to workflow, response validation, and browser-safe URL validation.
- No external fonts, images, autoplay media, background video, static media assets, analytics, RUM, or full media buffering exist.
- Source files under `app`, `components`, and `lib` total approximately 79 KiB; the single stylesheet is approximately 9 KiB. Production bundle size was not measured.
- State and effects are limited to form/result/clipboard state, request cleanup, and final-state focus. No duplicate network request was found. DNS work intentionally repeats per outbound hop for rebinding protection.
- Response/request sizes and timeouts remain bounded. Nonce CSP intentionally forces dynamic document rendering and no-store HTML, which is a known performance tradeoff.

Targets retained for later production measurement: LCP ≤2.5s, INP ≤200ms, CLS ≤0.1, no external font request, no autoplay/background media, no full media buffering, and no unnecessary client dependencies. Core Web Vitals are **not verified** without a production deployment and real measurement.

## Metadata and content quality

Source review confirms an English language attribute, responsive viewport metadata, accurate application title/description, Privacy title and heading, NASA-only messaging, authorization/copyright guidance, browser-controlled download caveats, no universal compatibility promise, no guaranteed-download wording, no placeholder product copy, and no fake progress indicator.

## Browser and device manual testing required

- Current Chrome/Edge on Windows and Android.
- Current Safari on macOS and iOS, including clipboard permissions and external NASA links.
- Current Firefox on Windows/macOS/Linux.
- Keyboard-only and screen-reader passes (NVDA/JAWS/VoiceOver/TalkBack as available).
- All eight viewport targets, portrait/landscape where applicable, 200% zoom, high contrast/forced colors, reduced motion, slow network, and offline transitions.
- Live NASA compatibility in an explicitly authorized environment, without using copyrighted or private material.
- Deployed production nonce CSP/HSTS and Core Web Vitals.

## Known limitations and release readiness

Release readiness is **conditional / not yet approved for production**. Automated security, privacy, functional, and source-level accessibility/responsive checks pass, but the local runtime HTTP matrix was not captured, physical browser/device accessibility and reflow remain manual, live NASA compatibility was intentionally not tested, and production CSP/Core Web Vitals require deployment-level verification. These are release-verification blockers rather than reasons to expand the application architecture.

Phase 8 requires explicit approval. Its scope is not assumed here.
