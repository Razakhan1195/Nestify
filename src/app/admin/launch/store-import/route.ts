import { auditFounder } from "@/lib/ops/founder";
import { parseStoreDays } from "@/lib/ops/store-days";
export async function POST(request:Request){
 const url=new URL(request.url);
 if(request.headers.get("origin")!==url.origin)return new Response(null,{status:403});
 const db=await auditFounder("store-import");
 if(Number(request.headers.get("content-length"))>140000)return new Response("Report is too large.",{status:413});
 const form=await request.formData(), platform=form.get("platform"), file=form.get("file");
 if((platform!=="ios"&&platform!=="android")||!(file instanceof File)||file.size>120000)return new Response("Choose a daily CSV.",{status:400});
 let rows;
 try{rows=parseStoreDays(await file.text(),platform,new Date().toISOString().slice(0,10));}catch(e){return new Response(e instanceof Error?e.message:"Invalid report.",{status:400});}
 const saved=await db.from("rezlee_store_acquisition_days").upsert(rows,{onConflict:"platform,report_day"});
 if(saved.error)return new Response("Could not save the report.",{status:503});
 return Response.redirect(new URL("/admin/launch?view=growth&range=launch&saved=1#stores",url),303);
}
