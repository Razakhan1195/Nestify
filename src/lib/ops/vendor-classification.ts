export type Vendor = "Deck" | "Green Button" | "OpenAI" | "AI Gateway";
export function vendorHosts(env: Record<string, string | undefined>) {
  const hosts = new Map<string, Vendor>();
  for (const [vendor, address] of [
    ["Deck", env.DECK_BASE_URL || "https://api.deck.co"],
    ["Green Button", env.EZGB_BASE_URL || "https://button.screamingpower.ca"],
    ["OpenAI", "https://api.openai.com"],
    ["AI Gateway", "https://ai-gateway.vercel.sh"],
  ] as const) {
    try { const url = new URL(address); if (url.protocol === "https:") hosts.set(url.origin, vendor); } catch { /* No configured origin. */ }
  }
  return hosts;
}
export function vendorOutcome(status?: number) {
  if (status === undefined) return "network";
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "authorization";
  if (status >= 500) return "upstream_5xx";
  if (status >= 400) return "other_4xx";
  return status >= 200 && status < 300 ? "success" : "other";
}
