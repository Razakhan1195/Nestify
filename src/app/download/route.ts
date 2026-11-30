import { appStoreUrl, googlePlayUrl } from "@/lib/app-store-links";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const userAgent = request.headers.get("user-agent") ?? "";
  let location = "/#download";
  if (/android/i.test(userAgent)) location = googlePlayUrl;
  else if (/iphone|ipad|ipod/i.test(userAgent)) location = appStoreUrl;

  return new Response(null, {
    status: 307,
    headers: { Location: location, "Cache-Control": "private, no-store", Vary: "User-Agent" },
  });
}
