import { createAdminClient } from "../supabase/admin";

export async function alertReceipts() {
  const db=createAdminClient(), key=process.env.RESEND_API_KEY;
  const {data,error}=await db.from("rezlee_monitor_mail").select("id,signal,transition,provider_id")
    .not("provider_id","is",null).order("created_at",{ascending:false}).limit(5);
  if(error||!key) return [];
  const receipts=[];
  for(const row of data??[]){
    let status="Unavailable";
    if(typeof row.provider_id==="string" && /^[a-f0-9-]{36}$/i.test(row.provider_id)){
      try{
        const response=await fetch("https://api.resend.com/emails/"+row.provider_id,{headers:{Authorization:"Bearer "+key},
          redirect:"error",cache:"no-store",signal:AbortSignal.timeout(3000)});
        if(response.ok){
          const receipt=await response.json();
          if(Array.isArray(receipt.to) && receipt.to.includes("support@rezlee.com") &&
            ["sent","delivered","opened","clicked","bounced","complained","failed","suppressed","delivery_delayed","queued"].includes(receipt.last_event)) status=receipt.last_event;
        } else if(response.status===403||response.status===401) status="Sending permission only";
      }catch{ /* Leave unavailable when the provider cannot verify the outcome. */ }
    }
    receipts.push({id:row.id,signal:row.signal,transition:row.transition,receipt:status});
  }
  return receipts;
}
