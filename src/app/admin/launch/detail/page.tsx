import { notFound, redirect } from "next/navigation";
import { operatorAccess } from "@/lib/ops/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
type Cell = string | number | null;
type Row = Record<string, Cell>;
type Dataset = Record<string, Cell | Row[] | Row>;
const rows = (v: Dataset | null, k: string): Row[] => Array.isArray(v?.[k]) ? v[k] as Row[] : [];
const val = (d: Dataset | null, key: string) => typeof d?.[key] === "number" ? Number(d[key]) : null;
function ratio(d: Dataset | null, n: string, denom: string) {
  const a=val(d,n), b=val(d,denom);
  return a===null || !b ? "Awaiting eligible cohort" : `${Math.round(100*a/b)}% (${a}/${b})`;
}
function Table({name,fields,records,empty="No recorded activity in this window."}:{ name:string; fields:[string,string][]; records:Row[]; empty?:string }) {
  return <section className="space-y-2"><h3 className="text-lg font-semibold">{name}</h3>{records.length ?
    <div className="overflow-x-auto rounded-xl border"><table className="w-full text-left text-sm">
    <thead className="bg-muted"><tr>{fields.map(([k,label])=><th scope="col" className="p-3" key={k}>{label}</th>)}</tr></thead>
    <tbody>{records.map((r,i)=><tr key={i} className="border-t">{fields.map(([k])=><td key={k} className="p-3">{String(r[k]??"—")}</td>)}</tr>)}</tbody></table></div> : <p className="text-sm text-muted-foreground">{empty}</p>}</section>;
}
export default async function Launch({searchParams}:{searchParams:Promise<{account?:string;page?:string;receipts?:string}>}) {
  const access=await operatorAccess();
  if(access.state==="forbidden"||access.state==="disabled") notFound();
  if(access.state!=="ready") redirect("/admin/access");
  const db=createAdminClient();
  const audit=await db.from("operations_access_log").insert({operator_id:access.userId,event:"snapshot_read"});
  if(audit.error) throw Error("Operations audit unavailable.");
  async function read(name:string):Promise<Dataset|null>{
    try{const {data,error}=await db.rpc("rezlee_monitor_"+name);return error?null:data as Dataset;}catch{return null;}
  }
  const [p,o,c]=await Promise.all(["product","operations","connections"].map(read));
  const params=await searchParams;
  const account=typeof params.account==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.account) ? params.account : null;
  const invalidAccount=Boolean(params.account && !account);
  const page=Math.min(10000,Math.max(0,Number.parseInt(params.page??"0",10)||0));
  const activity=invalidAccount ? null : await db.rpc("rezlee_monitor_activity",{p_account:account,p_page:page});
  const activityRows:Row[]=Array.isArray(activity?.data)?activity.data:[];
  const receipts=params.receipts==="1"?await (await import("@/lib/ops/alert-receipts")).alertReceipts():null;
  const status=await db.from("rezlee_monitor_mail").select("created_at,signal,transition,delivered_at").order("created_at",{ascending:false}).limit(12);
  const fields:[string,string][]=[["feature","Feature"],["outcome","Outcome"],["requests","Requests"],["accounts","Accounts"],["recorded_tokens","Tokens recorded"]];
  return <main className="mx-auto max-w-6xl space-y-8 px-5 py-9">
    <header className="space-y-3 border-b pb-6"><a href="/admin" className="text-sm text-primary underline">Daily operations</a><h1 className="text-4xl font-semibold tracking-tight">Launch monitor</h1>
    <p className="text-muted-foreground">Production dashboards · refreshed on page load · {new Date().toISOString().replace("T"," ").slice(0,19)} UTC</p>
    <div className="flex flex-wrap gap-5 text-sm font-semibold text-primary underline"><a href="#connections">Connections and AI</a><a href="#jobs">Job reliability</a><a href="#alerts">Alert delivery</a><a href="/admin/launch/report">Growth, retention, runtime and infrastructure →</a></div></header>
    {[["Growth",p],["Operations",o],["Connections",c]].map(([label,v])=>!v?<p key={String(label)} role="alert">{String(label)} data unavailable. Refresh or inspect the database function.</p>:null)}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["New accounts · 24h",val(p,"signups_24h")],["First record within 24h",ratio(p,"activated","activation_base")],["Day 7 record activity",ratio(p,"d7","d7_base")],["Paid store members",val(p,"paid")]].map(([label,v])=><div key={label} className="rounded-xl border p-4"><p className="text-sm text-muted-foreground">{label}</p><b className="text-2xl">{v??"—"}</b></div>)}</div>
    {p&&<details className="rounded-xl border p-4"><summary className="cursor-pointer font-semibold">Growth, retention and membership · current database</summary><div className="mt-4 space-y-4">
    <Table name="Signup and activation · last 30 days" fields={[["metric","Metric"],["value","Measured"]]} records={[{metric:"Signups",value:val(p,"signups_30d")},{metric:"Email confirmed",value:val(p,"confirmed_30d")},{metric:"Have a saved place",value:val(p,"home_30d")},{metric:"Record within 24 hours",value:ratio(p,"activated","activation_base")},{metric:"Day 1 record activity",value:ratio(p,"d1","d1_base")},{metric:"Day 7 record activity",value:ratio(p,"d7","d7_base")}]}/>
    <p className="text-sm text-muted-foreground">Rates use mature cohorts and count saved or imported records. Registered test accounts are excluded.</p>
    <Table name="Feature adoption · 7 days" fields={[["feature","Feature"],["records","Records"],["users","Accounts"]]} records={rows(p,"adoption")}/>
    <Table name="Membership · current entitlements" fields={[["metric","Metric"],["value","Accounts"]]} records={[{metric:"Paid",value:val(p,"paid")},{metric:"Production trial",value:val(p,"trials")},{metric:"Grace period",value:val(p,"grace")},{metric:"Founding Pro",value:val(p,"founders")}]}/>
    </div></details>}
    <section id="connections" className="space-y-5"><h2 className="text-2xl font-semibold">Connections and AI</h2>
    {c && <><Table name="Actual upstream HTTP requests · current and preceding 23 hourly buckets" records={rows(c,"vendor_calls")} fields={[["vendor","Service"],["outcome","Result"],["requests","Requests"],["avg_ms","Mean ms to headers"],["max_ms","Slowest ms"]]} empty="No outbound HTTP measurements recorded in this window. Collection begins with this release; retries count separately."/>
    <Table name="Connection setup and imports · 30 days" records={rows(c,"setups")} fields={[["stage","Stage"],["provider","Provider"],["outcome","State"],["attempts","Attempts"],["accounts","Distinct accounts"],["latest","Latest UTC"]]}/>
    <Table name="Recent connection activity · latest 40 setups or imports" records={rows(c,"recent")} fields={[["created_at","Started UTC"],["stage","Stage"],["provider","Provider"],["outcome","Current state"]]}/>
    <Table name="Linked provider accounts · current" records={rows(c,"connected")} fields={[["adapter","Adapter"],["status","State"],["links","Links"],["accounts","Accounts"]]}/>
    <Table name="Incoming webhook events · 24 hours" records={rows(c,"webhooks")} fields={[["service","Service"],["status","State"],["events","Events"]]}/>
    <p className="text-sm text-muted-foreground">Unresolved Green Button quarantine records: {val(c,"quarantine")??"—"}. The <a href="/admin" className="underline">operations queue</a> carries individual references for investigation.</p>
    <Table name="AI application usage records · 7 days" records={rows(c,"ai_features")} fields={fields}/>
    <Table name="AI provider admissions by feature · today UTC" records={rows(c,"admissions")} fields={[["feature","Feature"],["admissions","Admitted attempts"],["reserved_cents","Reserved US cents"]]}/>
    <p className="text-sm text-muted-foreground">Counts cover different stages. A sign-in can start multiple imports. Each import may call the vendor several times. A local capacity denial may never reach the provider. API 429s and authorization responses are in the full report.</p></>}</section>
    <section className="space-y-3"><h2 className="text-2xl font-semibold">Account activity</h2>
    <form className="flex flex-wrap items-end gap-3" action="/admin/launch"><label className="grid gap-1 text-sm">Account reference<input name="account" defaultValue={account??""} placeholder="Account UUID" className="rounded-md border p-2"/></label><button className="rounded-md border px-4 py-2">Filter</button><a href="/admin/launch" className="underline">All accounts</a></form>
    <Table name="Connection attempts and recorded AI work · last 30 days" records={activityRows.slice(0,50)} fields={[["created_at","UTC"],["service","Stage"],["provider","Provider / feature"],["outcome","State"],["user_id","Account reference"],["id","Work reference"]]} empty={invalidAccount?"Enter a valid account UUID.":activity?.error?"Activity unavailable.":"No matching attempts."}/>
    <div className="flex gap-4">{page>0&&<a href={`?account=${account??""}&page=${page-1}`} className="underline">Previous</a>}{activityRows.length>50&&<a href={`?account=${account??""}&page=${page+1}`} className="underline">Next</a>}</div></section>
    <section id="jobs">{o&&<Table name="Job reliability · last 24 hours" records={rows(o,"journeys")} fields={[["service","Service"],["attempts","Attempts"],["succeeded","Succeeded"],["failed","Failed"],["attention","Needs input / partial"],["p95_s","Success p95 (s)"]]}/>}</section>
    <section id="alerts"><Table name="Incident and recovery emails · most recent 12" records={status.data??[]} empty={status.error?"Alert delivery data unavailable.":"No alert transitions recorded."} fields={[["created_at","Time UTC"],["signal","Signal"],["transition","Transition"],["delivered_at","Accepted by email provider UTC"]]}/>
    <a className="mt-3 inline-block text-primary underline" href="/admin/launch/detail?receipts=1#alerts">Check the latest five delivery receipts</a>
    {receipts&&<Table name="Recipient delivery status" records={receipts} fields={[["signal","Signal"],["transition","Transition"],["receipt","Provider event"]]}/>}</section>
  </main>;
}
