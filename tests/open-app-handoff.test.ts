import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../src/app/open/route";
import { appStoreUrl, googlePlayUrl } from "../src/lib/app-store-links";

const android = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
const ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const desktop = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const load = (ua: string, search = "") => GET(new Request(`https://rezlee.com/open${search}`, { headers: { "User-Agent": ua } }));
const playLink = googlePlayUrl.replaceAll("&", "&amp;");

for (const [screen, destination] of [["", ""], ["?screen=roadmap", "roadmap"]]) {
  test(`Android handoff retains destination ${destination || "home"} and an encoded Play Store fallback`, async () => {
    const response = await load(android, screen);
    const html = await response.text();
    assert.ok(html.includes(`href="intent://${destination}#Intent;scheme=rezlee;package=com.rezlee.app;S.browser_fallback_url=${encodeURIComponent(googlePlayUrl)};end"`));
    assert.ok(html.includes(`href="${playLink}"`));
    assert.match(html, /open this page in Chrome/);
    assert.ok(!html.includes(appStoreUrl));
    assert.equal(response.headers.get("Vary"), "User-Agent");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  });
  test(`iPhone handoff retains destination ${destination || "home"} and an App Store alternative`, async () => {
    const html = await (await load(ios, screen)).text();
    assert.ok(html.includes(`href="rezlee://${destination}"`));
    assert.ok(html.includes(`href="${appStoreUrl}"`));
    assert.match(html, /open this page in Safari/);
    assert.ok(!html.includes("intent://"));
  });
}

test("Desktop and missing UA expose both store links without a dead primary app link", async () => {
  for (const ua of [desktop, ""]) {
    const html = await (await load(ua)).text();
    assert.match(html, /href="\/download"[^>]*>Download Rezlee/);
    assert.ok(html.includes(`href="${playLink}"`));
    assert.ok(html.includes(`href="${appStoreUrl}"`));
  }
});

test("Unknown screens are ignored and response retains security headers", async () => {
  const response = await load(android, "?screen=https%3A%2F%2Fexample.com&token=secret-example");
  const html = await response.text();
  assert.match(html, /href="intent:\/\/#Intent;/);
  assert.ok(!html.includes("example.com"));
  assert.ok(!html.includes("secret-example"));
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(response.headers.get("Content-Security-Policy") ?? "", /default-src 'none'/);
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
});
