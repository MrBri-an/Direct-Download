# Permitted Media

Permitted Media is the lightweight interface for a browser-based utility intended to help people download media they own or are authorized to save. It uses Next.js, React, strict TypeScript, and Tailwind CSS.

## Authorized-use boundary

Use the application only with media you own, that is licensed for download, is in the public domain, or that you otherwise have explicit permission to download. The project is not intended to bypass DRM, authentication, subscriptions, paywalls, geographic restrictions, or other access controls.

## Architecture and privacy

The intended architecture is stateless and direct-to-device: permitted media bytes should travel from an authorized source to the user's browser, without this application acting as a media host, proxy, cache, relay, or persistent store. The application does not intentionally persist pasted links, media, accounts, or download history. Infrastructure providers may retain ordinary operational access logs.

## Current status: Phase 7

The browser form now submits official NASA Image and Video Library details links to the stateless `POST /api/resolve` endpoint. Only links in the form `https://images.nasa.gov/details/{nasa_id}` are supported. Request and result data remain only in current component memory and disappear when cleared or refreshed; the application stores no download history.

Only video and audio records without identified third-party copyright information are eligible. Users remain responsible for following [NASA's media usage and attribution guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/). Successful results use normal links directly to `images-assets.nasa.gov`; media transfers from NASA to the browser and never passes through this application.

The application cannot guarantee whether a browser downloads a cross-origin NASA file immediately or opens it for saving. On mobile, users may need to use their browser's Share, Save, or Download option.

MovieBox, commercial streaming platforms, arbitrary websites, protected content, and every other source remain unsupported.

Phase 6 hardens the existing boundary without adding sources or product features. Dynamically rendered documents receive a unique nonce-based CSP with `strict-dynamic`, no production `unsafe-inline` or `unsafe-eval`, no-store caching, restrictive Permissions Policy, cross-origin headers, and production-only HSTS. The resolver validates browser Origin and Fetch Metadata before reading request bodies. NASA API JSON requests use fresh DNS validation and isolated, DNS-pinned HTTPS connections with TLS 1.2+, bounded redirects, headers, bodies, and total execution time.

A concise `/privacy` page explains temporary in-memory processing, direct NASA downloads, clipboard use, and ordinary provider logging. See [SECURITY.md](SECURITY.md) for controls, limitations, reporting guidance, and the deployment checklist.

Phase 7 completed automated functional, security, privacy, resilience, metadata, accessibility-source, responsive-source, and performance-boundary review. Minimal corrections improved URL-error semantics, focus state, contrast, narrow-screen wrapping, long-title containment, touch targets, and external-link wording. See [QA.md](QA.md) for the evidence matrix and release-readiness decision.

## Local setup

Requirements: a current Node.js LTS release and npm.

```sh
npm install
npm run dev
```

Open the local URL printed by Next.js.

Approved development checks:

```sh
npm run lint
npm run typecheck
npm test
```

> **Agent restriction:** Codex must never run `npm run build`, `next build`, or any equivalent production build in this repository. Production CSP behavior therefore remains a deployment verification item.

## Intentionally excluded through Phase 7

- Source adapters other than the official NASA Image and Video Library
- HTML scraping, browser automation, and arbitrary outbound requests
- Downloads, media inspection, extraction, or processing
- FFmpeg and media-processing dependencies
- Databases, authentication, accounts, cookies, or browser persistence
- Analytics, trackers, advertising, service workers, and external fonts
- Deployment or Vercel project connection

The Phase 6 read-only audits reported zero known runtime or development vulnerabilities (0 at every severity). No package versions changed. `sharp` is an optional runtime dependency brought in by Next.js, while `unrs-resolver` is development-only through `eslint-config-next`; both declare install scripts in the lockfile, and no later phase approved or manually executed them.

Phase 7 did not obtain local HTTP responses because the development runtime could not be reached reliably in the execution environment; all spawned development processes were stopped. Physical-device/browser checks, live NASA compatibility, deployed production CSP, and production Core Web Vitals remain unverified and are release-verification blockers. Phase 8 requires explicit approval.


--------
17/12/2026 : I found myself crying in the middle of the night.
Tears dropping down my eyes. My eyes filled with waters which makes it blurry. 
My heart feels heavy. 
I do not know why i feel this way.
It is past 1am and i can't sleep.
I feel worried. 
It hasn't been easy. Life has been a lot lately. 
I am still trying to navigate things. 
I pray all these worries come to an end. 
I pray for days where i can go to bed early without feeling worried. 
Life is a lot.
