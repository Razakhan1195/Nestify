import { appStoreUrl, googlePlayUrl } from "@/lib/app-store-links";

export const dynamic = "force-dynamic";

const escapeAttribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

export async function GET(request: Request) {
  const roadmap = new URL(request.url).searchParams.get("screen") === "roadmap";
  const userAgent = request.headers.get("user-agent") ?? "";
  const android = /android/i.test(userAgent);
  const ios = /iphone|ipad|ipod/i.test(userAgent);
  const destination = roadmap ? "roadmap" : "";
  const deepLink = `rezlee://${destination}`;
  // Chrome can resolve the installed app by package, or use the HTTPS store fallback.
  // Keep the original destination allowlist; never put account data in the intent.
  const androidIntent = `intent://${destination}#Intent;scheme=rezlee;package=com.rezlee.app;S.browser_fallback_url=${encodeURIComponent(googlePlayUrl)};end`;
  const href = android ? androidIntent : ios ? deepLink : "/download";
  const primaryLabel = android || ios ? "Open Rezlee" : "Download Rezlee";
  const storeLinks = android
    ? `<a href="${escapeAttribute(googlePlayUrl)}">Open or install from Google Play</a>`
    : ios
      ? `<a href="${escapeAttribute(appStoreUrl)}">Open or install from the App Store</a>`
      : `<a href="${escapeAttribute(appStoreUrl)}">App Store</a> &nbsp;·&nbsp; <a href="${escapeAttribute(googlePlayUrl)}">Google Play</a>`;
  const browserHelp = android
    ? "If tapping Open Rezlee doesn't work, use your browser menu to open this page in Chrome, or use the Google Play link below. If Rezlee is already installed, tap Open in Google Play."
    : ios
      ? "If tapping Open Rezlee doesn't work, open this page in Safari, or use the App Store link below. If Rezlee is already installed, tap Open in the App Store."
      : "On a phone showing the desktop site? You can still open Rezlee directly.";
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open Rezlee</title></head>
<body style="margin:0;background:#F8F7F3;color:#202D28;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;"><main style="max-width:440px;margin:8vh auto;padding:32px 24px;">
<div style="font-size:30px;font-weight:600;letter-spacing:-1px;color:#264D3E;margin-bottom:36px;">rezlee</div>
<h1 style="font-size:30px;line-height:1.2;letter-spacing:-.5px;">Your place, under control.</h1>
<p style="font-size:17px;line-height:1.6;color:#58665F;">${roadmap ? "Share ideas, vote and follow our roadmap in the Rezlee mobile app." : "Your account, bills, records and household live in the Rezlee mobile app."}</p>
<a href="${escapeAttribute(href)}" style="display:inline-block;padding:16px 24px;border-radius:12px;background:#264D3E;color:#FAF7EF;text-decoration:none;font-weight:600;">${primaryLabel}</a>
<p style="font-size:15px;line-height:1.6;color:#58665F;margin-top:24px;">${browserHelp}</p>
<p style="font-size:16px;line-height:1.6;color:#264D3E;"><strong>${storeLinks}</strong></p>
${android || ios ? "" : `<p style="font-size:15px;line-height:1.6;color:#58665F;"><a href="${deepLink}">Open the installed app</a></p>`}
</main></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", Vary: "User-Agent", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" } });
}
