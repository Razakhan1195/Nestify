import { operatorAccess } from "@/lib/ops/auth";
import { createAdminClient } from "@/lib/supabase/admin";
export const dynamic = "force-dynamic";
export async function GET(request:Request) {
  const headers = {"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"};
  const access=await operatorAccess();
  if(access.state==="signed_out"||access.state==="mfa") return Response.redirect(new URL("/admin/access",request.url),303);
  if(access.state!=="ready") return new Response("Unavailable",{status:404,headers});
  const db=createAdminClient();
  const audit=await db.from("operations_access_log").insert({operator_id:access.userId,event:"snapshot_read"});
  if(audit.error) return new Response("Operations audit unavailable",{status:503,headers});
  const {data,error}=await db.from("rezlee_monitor_report").select("observed_at,html").eq("singleton",true).maybeSingle();
  if(error||!data) return new Response("The first monitoring report has not arrived.",{status:503,headers});
  const mins=Math.floor((Date.now()-Date.parse(data.observed_at))/60000);
  const html=data.html.replace('<span id="age"></span>',`<span id="age">${mins>35?"Stale snapshot · "+mins+" minutes old.":""}</span>`);
  return new Response(html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"sandbox; default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'","Referrer-Policy":"no-referrer"}});
}
