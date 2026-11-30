import { createAdminClient } from "@/lib/supabase/admin";
import { readBoundedJson } from "@/lib/security/request";
import {
  tokenHash,
  sameOrigin,
  validUnsubscribe,
} from "@/lib/waitlist/policy";
import {
  waitlistConfig,
  admit,
  privateHeaders,
} from "@/lib/waitlist/server";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: privateHeaders });
export async function GET() {
  return reply({ available: false });
}
export async function POST(request: Request) {
  const c = waitlistConfig();
  if (!sameOrigin(request, c.origin))
    return reply({ error: "Please open this link on Rezlee." }, 403);
  let b: Record<string, unknown>;
  try {
    const value = await readBoundedJson(request, 4096);
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw Error();
    b = value as Record<string, unknown>;
  } catch {
    return reply({ error: "Check your details and try again." }, 400);
  }
  if (b.action !== "unsubscribe" && b.action !== "confirm") {
    return reply({ error: "The waitlist is closed. Download Rezlee at rezlee.com/download." }, 410);
  }
  try {
    const db = createAdminClient();
    if (b.action === "unsubscribe") {
      if (
        typeof b.id !== "string" ||
        typeof b.token !== "string" ||
        c.secret.length < 32 ||
        !validUnsubscribe(b.id, b.token, c.secret)
      )
        return reply({ error: "This unsubscribe link is invalid." }, 400);
      const r = await db
        .from("rezlee_waitlist")
        .update({
          status: "unsubscribed",
          confirmation_hash: null,
          unsubscribed_at: new Date().toISOString(),
        })
        .eq("id", b.id);
      if (r.error) throw Error();
      return reply({ state: "unsubscribed" });
    }
    if (c.secret.length < 32 || !(await admit(request, "confirm")))
      return reply({ error: "Please try again later." }, 429);
    if (
      typeof b.id !== "string" ||
      !/^[0-9a-f-]{36}$/.test(b.id) ||
      typeof b.token !== "string" ||
      !/^[a-f0-9]{64}$/.test(b.token)
    )
      return reply({ error: "This confirmation link is invalid." }, 400);
    const r = await db.rpc("rezlee_confirm_waitlist", {
      p_id: b.id,
      p_hash: tokenHash(b.token),
    });
    if (r.error) throw Error();
    if (r.data.state !== "confirmed")
      return reply(
        {
          error:
            r.data.state === "expired"
              ? "This link expired. Contact Rezlee if you need help with an existing reservation."
              : "This confirmation link is invalid.",
        },
        400,
      );
    return reply(r.data);
  } catch {
    return reply(
      { error: "We could not complete that request. Please try again." },
      503,
    );
  }
}
