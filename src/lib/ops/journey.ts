import { scope } from "./journey-context";
import { after } from "next/server";
import { createAdminClient } from "../supabase/admin";

export function monitorJourney<Args extends unknown[], R extends Response | undefined>(name:string, handler:(...args:Args)=>Promise<R>) {
  return (...args:Args):Promise<R>=>scope.run({},async()=>{
    const start=performance.now();
    let status=500;
    try{
      const response=await handler(...args);
      status=response?.status??500;
      return response;
    }finally{
      const account=scope.getStore()?.account;
      if(account && process.env.VERCEL_ENV==="production"){
        const ms=Math.min(600000,Math.round(performance.now()-start));
        try{after(async()=>{
          try{const result=await createAdminClient().from("rezlee_monitor_journeys").insert({account_id:account,journey:name,http_status:status,elapsed_ms:ms});
            if(result.error) console.warn("[launch-monitor] journey counter unavailable");
          }catch{console.warn("[launch-monitor] journey counter unavailable");}
        });}catch{ /* Outside the Next request lifecycle. */ }
      }
    }
  });
}
