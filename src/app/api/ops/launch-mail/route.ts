import { monitorAuthorized } from "@/lib/ops/health";
import { createAdminClient } from "@/lib/supabase/admin";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function GET(request:Request) {
  const headers={"Cache-Control":"private, no-store"};
  const header=request.headers.get("authorization");
  if(!monitorAuthorized(header,process.env.CRON_SECRET) && !monitorAuthorized(header,process.env.REZLEE_LAUNCH_CHECK_TOKEN)) return new Response("Unauthorized",{status:401,headers});
  if(new URL(request.url).searchParams.get("receipts")==="1") return Response.json({receipts:await (await import("@/lib/ops/alert-receipts")).alertReceipts()},{headers});
  const key=process.env.RESEND_API_KEY, from=process.env.RESEND_FROM_EMAIL;
  if(!key||!from) return new Response("Email configuration unavailable",{status:503,headers});
  const db=createAdminClient();
  const tick=await db.rpc("rezlee_monitor_tick");
  if(tick.error) return new Response("Monitor evaluation unavailable",{status:503,headers});
  const {data,error}=await db.from("rezlee_monitor_mail").select("id,created_at,signal,transition,message").is("delivered_at",null).order("created_at").limit(12);
  if(error) return new Response("Delivery queue unavailable",{status:503,headers});
  let accepted=0;
  for(const row of data??[]){
    const response=await fetch("https://api.resend.com/emails",{method:"POST",redirect:"error",signal:AbortSignal.timeout(6000),
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"rezlee-launch-"+row.id},
      body:JSON.stringify({from,to:["support@rezlee.com"],subject:`[Rezlee launch] ${row.transition} · ${row.signal}`,
        text:`${row.transition} at ${row.created_at} UTC\n\n${row.message}\n\nReview https://rezlee.com/admin/launch`})});
    if(!response.ok) return new Response("Alert delivery pending",{status:503,headers});
    const sent=await response.json() as {id?:string};
    if(!sent.id) return new Response("Delivery receipt unavailable",{status:503,headers});
    const mark=await db.from("rezlee_monitor_mail").update({delivered_at:new Date().toISOString(),provider_id:sent.id}).eq("id",row.id).is("delivered_at",null);
    if(mark.error) return new Response("Delivery confirmation pending",{status:503,headers});
    accepted++;
  }
  return Response.json({accepted},{headers});
}
