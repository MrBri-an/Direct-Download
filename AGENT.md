# AGENT.md — Codex Operating Contract

## 1. Purpose

This file defines the mandatory operating rules for every AI coding agent working on this project. Treat these rules as project requirements, not suggestions.

The project is a lightweight, privacy-focused web utility that helps users download authorized, non-DRM media directly from a supported source to their own device. Users access the utility through a normal browser link. The application must not store media, pasted links, accounts, download history, or other user data.

The intended repository and deployment workflow is:

- GitHub stores the source code and documentation.
- Vercel serves the web interface and small stateless resolver functions.
- Media bytes travel directly from the authorized source to the user's device.
- The application does not operate as a media host, mirror, cache, relay, or content library.

## 2. Instruction Priority

Follow instructions in this order:

1. Applicable system, platform, security, legal, and safety requirements.
2. The user's latest explicit instruction.
3. This file.
4. The current approved phase document.
5. Existing project architecture and code conventions.

If two instructions conflict, stop and report the conflict before making changes. Do not silently choose the more expansive interpretation.

## 3. Phase Gate

The project must be implemented in explicitly approved phases.

- Do not begin application implementation until the user gives a clear `GO` for the relevant phase.
- Work on only one approved phase at a time.
- Do not implement work assigned to a later phase early.
- Do not add speculative features, infrastructure, dependencies, accounts, monetization, analytics, or storage.
- At the end of a phase, stop, summarize the completed work and verification, and wait for approval.
- A request to plan, analyze, document, or review does not authorize implementation.

At the time this file is created, planning is allowed and application implementation is not yet authorized.

## 4. Product Boundary

### 4.1 The product must

- Be accessible through a responsive browser link.
- Work on modern Android, iOS, Windows, macOS, and Linux browsers within browser limitations.
- Accept a user-supplied HTTPS URL through a simple interface.
- Validate the URL using a strict, default-deny policy.
- Resolve only supported, authorized, non-DRM sources.
- Return lightweight metadata and a permitted direct-download URL when available.
- Send the final media directly from the source to the user's device.
- Clearly report unsupported, expired, inaccessible, or protected sources.
- Remain usable on slow mobile connections and small screens.

### 4.2 The product must not

- Host, upload, mirror, cache, relay, proxy, restream, or persist media files.
- Send movie or video bytes through a Vercel Function.
- Download an entire media file into server memory.
- Build a content catalogue, search engine, streaming library, or movie database.
- Require registration, login, profiles, subscriptions, or user accounts.
- Store pasted URLs, IP addresses, device identifiers, download history, preferences, or user activity in an application database.
- Use Supabase, Firebase, PostgreSQL, Redis, Vercel Blob, object storage, or another persistent store unless the user explicitly changes the product requirements.
- Use cookies, browser `localStorage`, IndexedDB, analytics, advertising trackers, fingerprinting, session replay, or behavioral monitoring.
- Use FFmpeg, FFprobe, `ffmpeg.wasm`, or another transcoder in the MVP.
- Combine segmented streams into downloadable copies.
- Promise compatibility with every website or platform.

## 5. Authorization and Content-Safety Boundary

The application is for media that the user owns, is licensed to download, is in the public domain, is offered under a compatible open licence, or is otherwise explicitly authorized for download.

Agents must not implement or advise on:

- DRM decryption or circumvention.
- Extraction of encryption keys or licence responses.
- Bypassing authentication, subscriptions, paywalls, geographic restrictions, CAPTCHAs, rate limits, or access controls.
- Reusing, exporting, intercepting, or requesting a user's private cookies, tokens, credentials, session data, or device certificates.
- Browser automation intended to reveal protected media URLs.
- Impersonating first-party applications or protected playback clients.
- Defeating signed-URL protections or manufacturing unauthorized signed URLs.
- Downloading copyrighted media from sources that do not authorize permanent copies.

If a source does not expose a permitted direct-download response, return an `unsupported_source` result. Do not invent a workaround.

## 6. Approved Initial Architecture

Use the smallest architecture that satisfies the approved phase.

### 6.1 Frontend

- Next.js with the App Router.
- React and TypeScript in strict mode.
- Tailwind CSS for responsive styling.
- Server Components by default; Client Components only when interactivity requires them.
- One focused page for the MVP unless a phase explicitly adds another.
- No global state library unless a demonstrated requirement cannot be handled locally.
- No animation framework. Prefer small CSS transitions.

### 6.2 Stateless resolver

- Use a small Vercel-compatible Route Handler.
- Initial contract: `POST /api/resolve`.
- Accept JSON containing only the submitted URL and any explicitly approved non-sensitive option.
- Process each request in memory and discard request-specific values when the request finishes.
- Return JSON metadata only; never return media bytes through the API.
- Keep resolver execution short and bounded.
- Use source-specific adapters behind a small shared interface.
- Use an explicit allowlist of supported source hostnames or official APIs.
- Default to rejection when a source, response, redirect, media type, or authorization state is uncertain.

### 6.3 Direct download

- Prefer a direct source URL that the source explicitly exposes for downloading.
- Let the source and browser handle the media transfer.
- Do not fetch a complete media response into a JavaScript `Blob`.
- Do not hold a full video in browser or server memory.
- Do not claim that the tool can force a download when the source controls `Content-Disposition` or opens the file inline.
- Treat short-lived source URLs as ephemeral and never persist them.

## 7. API Contract

Unless an approved phase changes it, use a small normalized response shape.

Successful resolution:

```json
{
  "ok": true,
  "source": "supported-source-id",
  "title": "Optional title",
  "mediaType": "video/mp4",
  "fileName": "optional-file-name.mp4",
  "fileSize": null,
  "variants": [
    {
      "label": "Source-provided quality",
      "url": "https://authorized-source.example/file",
      "mediaType": "video/mp4",
      "fileSize": null
    }
  ]
}
```

Failed resolution:

```json
{
  "ok": false,
  "error": {
    "code": "unsupported_source",
    "message": "This source cannot be downloaded through the tool."
  }
}
```

Rules:

- Do not expose stack traces, internal hostnames, environment variables, provider responses, or security-validation details to users.
- Use stable error codes such as `invalid_url`, `unsupported_source`, `source_unavailable`, `protected_content`, `request_timeout`, and `invalid_response`.
- Keep user-facing messages short, clear, and non-technical.

## 8. Privacy Rules

Privacy is a core product requirement.

- Do not create a database schema.
- Do not persist request bodies or resolved URLs.
- Do not log pasted URLs.
- Do not place pasted URLs in query strings, page paths, error-reporting metadata, analytics events, or referrer headers.
- Submit pasted URLs in a `POST` JSON body.
- Do not include third-party analytics, fonts, scripts, pixels, or embeds.
- Prefer locally bundled fonts and assets.
- Do not add cookies or tracking headers.
- Add `Cache-Control: no-store` to resolver responses.
- Add `CDN-Cache-Control: no-store` and `Vercel-CDN-Cache-Control: no-store` where applicable.
- Use a restrictive `Referrer-Policy`, preferably `no-referrer`.
- Use an appropriate Content Security Policy.
- Avoid collecting information that is not required to complete the immediate request.

Do not claim that absolutely no infrastructure metadata exists. Hosting and source providers may retain operational access logs. Use accurate wording: the application does not intentionally persist pasted links, media, accounts, or download history.

## 9. URL and SSRF Security

Treat every pasted URL and every remote response as untrusted.

The resolver must:

- Accept only valid `https:` URLs.
- Reject embedded credentials such as `https://user:pass@example.com`.
- Reject unsupported ports.
- Reject IP-literal destinations unless a future approved requirement safely needs them.
- Resolve hostnames and reject private, loopback, link-local, multicast, reserved, documentation, and cloud-metadata address ranges.
- Protect against IPv4, IPv6, decimal, hexadecimal, octal, mixed-notation, Unicode, punycode, and DNS-rebinding bypasses.
- Revalidate the destination after DNS resolution and before each outbound request.
- Revalidate every redirect target using the same rules.
- Set a strict redirect limit.
- Set short connection, header, and total timeouts.
- Limit response headers and any inspected response body to a very small bounded size.
- Use `HEAD` where reliable and a small ranged `GET` only when an approved adapter requires it.
- Reject unexpected content types and malformed responses.
- Never forward arbitrary client headers to a source.
- Never forward `Cookie`, `Authorization`, `Proxy-Authorization`, `Referer`, or client IP headers.
- Never allow the resolver to become a general-purpose open proxy.

Security checks must be centralized, reusable, and covered by tests. Source adapters may make validation stricter but must never weaken the shared baseline.

## 10. Supported-Source Adapter Rules

Each supported source must have an explicit adapter or official API integration.

Every adapter must:

- Declare its supported hostname patterns.
- Explain the legitimate download mechanism in code comments or adjacent documentation.
- Return only direct media URLs that the source authorizes for download.
- Reject encrypted, DRM-protected, authenticated, paywalled, or uncertain media.
- Enforce shared URL and redirect validation.
- Use short-lived in-memory results only.
- Avoid scraping brittle page markup when an official API or documented download endpoint exists.
- Fail closed when the upstream response changes.
- Include contract tests with synthetic fixtures or public test resources.

Do not add a new source solely because a user provides a link. First confirm that it fits the product boundary and add it in an approved phase.

## 11. Vercel and GitHub Rules

### Vercel

- Vercel serves static assets and lightweight resolver responses only.
- Do not use Vercel Blob or another storage product.
- Do not proxy or stream movie files through Vercel.
- Do not create long-running media-processing Functions.
- Keep runtime configuration minimal and documented.
- Do not enable Vercel Web Analytics or Speed Insights without explicit approval.
- Do not deploy, connect a domain, or change Vercel project settings without explicit user authorization.

### GitHub

- Never commit secrets, tokens, credentials, `.env` contents, signed media URLs, captured responses, or user-submitted URLs.
- Keep environment examples limited to variable names and safe placeholder values.
- Do not commit, push, create a branch, open a pull request, publish a release, or modify repository settings unless explicitly asked.
- Preserve unrelated user changes in a dirty worktree.
- Do not rewrite Git history or use destructive Git commands.

## 12. Performance Budget

The tool must feel immediate on ordinary mobile connections.

- Keep the MVP dependency list small.
- Do not add a package when a small, well-tested platform API is sufficient.
- Avoid heavy icon packs, animation libraries, media libraries, client databases, and state-management frameworks.
- Use optimized SVG icons and minimal imagery.
- Avoid autoplay, background videos, and large decorative assets.
- Keep client-side JavaScript limited to the interactive form and result state.
- Do not preload unnecessary resources.
- Resolver requests must have bounded timeouts and cancellation.
- Never buffer complete media files.

When a measurable budget is introduced in a later phase, treat regressions as failures.

## 13. User Experience and Accessibility

- Design mobile-first, then enhance for larger screens.
- Use semantic HTML and a logical heading structure.
- Provide explicit form labels and useful validation messages.
- Ensure complete keyboard navigation.
- Maintain visible focus states.
- Meet WCAG AA colour contrast.
- Respect reduced-motion preferences.
- Use an `aria-live` region for resolver status changes.
- Disable duplicate submissions while a request is active.
- Provide clear loading, success, unsupported, offline, and retry states.
- Do not display fake progress for source-to-device downloads the application cannot observe.
- Do not promise pause, resume, background downloading, filename control, or quality selection unless the source and browser actually support them.

## 14. Coding Standards

- Use TypeScript strict mode. Avoid `any`; justify unavoidable exceptions.
- Prefer small, focused modules and pure functions.
- Keep security-sensitive logic server-only.
- Never expose secrets or source-integration internals in client bundles.
- Validate inputs and outputs at trust boundaries.
- Use descriptive names and concise comments that explain decisions rather than restating code.
- Avoid dead code, commented-out implementations, placeholder security checks, and speculative abstractions.
- Do not silently catch errors. Convert expected failures into normalized internal results.
- Do not introduce breaking API changes without documenting and approving them.
- Keep components presentational where possible and keep resolver logic outside UI components.
- Preserve formatting, linting, and naming conventions already established by the repository.

## 15. Dependency Rules

- Inspect existing dependencies before adding anything.
- Explain why each new runtime dependency is needed.
- Prefer dependencies with active maintenance, clear licensing, limited transitive dependencies, and browser/runtime compatibility.
- Pin versions through the lockfile.
- Do not upgrade unrelated packages.
- Do not add packages that bypass DRM, protected playback, paywalls, authentication, anti-bot systems, or platform restrictions.
- Do not add media-downloader binaries or general-purpose extraction tools.
- Do not add FFmpeg or a WASM media processor in the MVP.

## 16. Testing Requirements

Testing must be proportional to the change and focused on the highest-risk boundaries.

At minimum, test:

- URL parsing and normalization.
- HTTPS-only enforcement.
- Embedded-credential rejection.
- Private and reserved IP rejection for IPv4 and IPv6.
- Redirect revalidation.
- Timeout and size limits.
- Unsupported-source behaviour.
- Malformed upstream responses.
- Adapter contract conformance.
- Normalized API success and error responses.
- Resolver responses containing no caching directives that permit persistence.
- The primary mobile and desktop form states.
- Accessibility of labels, focus, keyboard submission, and status messages.

Use synthetic fixtures or explicitly authorized public test files. Do not place copyrighted movies, private tokens, captured session data, or production signed URLs in tests.

## 17. Command and Resource Discipline

Codex must use the smallest safe set of commands and context needed to complete the approved task.

### Absolute build prohibition

- Codex must never run `npm run build` in this project.
- A user request to verify, test, review, complete, or deploy the project does not override this prohibition.
- Use targeted alternatives such as linting, TypeScript type checking, unit tests, and focused integration tests.
- If a task appears to require `npm run build`, stop and report the limitation instead of running it.

- Inspect relevant files before editing.
- Use `rg` or `rg --files` for repository searches.
- Make minimal, targeted edits.
- Avoid broad refactors unrelated to the approved phase.
- Avoid repeatedly reading large files when a focused search is sufficient.
- Do not perform unnecessary internet searches or dependency installations.
- Do not start development servers unless needed for the approved verification.
- Do not leave development servers or background processes running.
- Never run `npm run build`. Do not run `next build`, `vercel build`, or a production deployment unless the user explicitly asks for that exact action.
- Prefer targeted checks such as linting, type checking, unit tests, and focused integration tests.
- If a command is expensive, destructive, networked, or outside the approved phase, ask first.

## 18. File-Editing Rules

- Read the target file and nearby conventions before editing.
- Use patch-based edits for deliberate source changes.
- Preserve user-authored changes and unrelated files.
- Do not delete files, generated assets, or configuration without explicit justification and approval.
- Do not create duplicate configurations.
- Keep secrets in ignored local environment files and never print them.
- Update documentation when a change alters architecture, security assumptions, configuration, or user-visible behaviour.

## 19. Error Handling

- Reject invalid input before making an outbound request.
- Use generic public error messages and structured internal error codes.
- Do not echo the complete pasted URL in errors.
- Do not include source response bodies in public errors.
- Distinguish invalid input, unsupported sources, protected content, upstream failures, and timeouts.
- Abort outbound work when the client disconnects where the runtime supports cancellation.
- Fail closed. Uncertainty must produce an unsupported or unavailable result, not a permissive fallback.

## 20. Required Work Report

After every approved implementation task, report:

1. Outcome.
2. Files changed.
3. Verification performed and its result.
4. Any limitation, assumption, or unverified item.
5. The next phase or decision requiring user approval.

Do not claim a test, build, deployment, security property, source compatibility, or direct-download result that was not actually verified.

## 21. Definition of Done

A change is complete only when:

- It belongs to the currently approved phase.
- It respects the stateless and direct-to-device architecture.
- It introduces no persistent application storage or media proxying.
- It stays within the authorization and content-safety boundary.
- Security-sensitive inputs and outbound requests are validated.
- Relevant tests and targeted checks pass.
- User-facing states are responsive and accessible.
- Documentation matches the implementation.
- No secrets, pasted URLs, media files, captured responses, or private data were added to the repository.
- No later-phase work was included.
- The agent stops and waits for the user's next approval.

## 22. Non-Negotiable Summary

When uncertain, apply these rules:

- No implementation before phase approval.
- No database, accounts, analytics, tracking, or user-data persistence.
- No media hosting, caching, proxying, relaying, or server-side processing.
- No DRM, authentication, payment, geographic, CAPTCHA, token, or access-control bypass.
- No arbitrary website support; use approved adapters and fail closed.
- No secrets or submitted URLs in logs, code, Git, query strings, or telemetry.
- Codex must never run `npm run build`.
- No deployment, Git publication, production build, or destructive action without explicit approval.
- No false claims about compatibility, privacy, security, or verification.
