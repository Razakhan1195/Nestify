import { auditFounder, uuid } from "@/lib/ops/founder";
export async function POST(request:Request) {
 const target=new URL(request.url);
 if(new URL(request.headers.get("origin") || "https://invalid.invalid").origin!==target.origin) return new Response(null,{status:403});
 const db=await auditFounder("search");
 const form=await request.formData();
 const query=String(form.get("query")??"").trim().slice(0,254);
 const {data,error}=await db.rpc("rezlee_founder_lookup",{p_query:query});
 if(error)return new Response("Account search is unavailable.",{status:503});
 const url=new URL("/admin/launch",target);
 url.searchParams.set("view","accounts");
 if(form.get("internal")==="1")url.searchParams.set("internal","1");
 if(data && uuid.test(data))url.searchParams.set("account",data);
 else url.searchParams.set("missing","1");
 return Response.redirect(url,303);
}
