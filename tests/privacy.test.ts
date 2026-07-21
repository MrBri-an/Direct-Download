import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("privacy notice is accurate and linked accessibly", async () => {
  const privacy = await readFile(new URL("../app/privacy/page.tsx", import.meta.url), "utf8");
  const home = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  for (const phrase of ["does not intentionally persist pasted links", "store media files", "accounts or download histories", "temporarily in memory", "no analytics, advertising trackers, or cookies", "NASA and hosting providers may retain ordinary operational logs", "Direct media downloads are handled by NASA and your browser", "Clipboard access occurs only after you select Paste or Copy", "responsible for following applicable media usage rules"]) assert.match(privacy, new RegExp(phrase, "i"));
  assert.match(home, /<Link[^>]+href="\/privacy"[^>]*>Privacy<\/Link>/);
});

test("application source has no persistence, cookies, trackers, or URL logging", async () => {
  const paths = ["../app/page.tsx", "../app/layout.tsx", "../app/privacy/page.tsx", "../components/link-analyzer.tsx", "../lib/client/resolve-workflow.ts", "../lib/resolver/handler.server.ts"];
  for (const path of paths) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.doesNotMatch(source, /console\.(?:log|error)|localStorage|sessionStorage|indexedDB|document\.cookie|cookies\(|sendBeacon|\bfetch\([^)]*\?[^)]*url/i, path);
  }
});
