import { auditFounder, launchDay, ranges, uuid, views, when } from "@/lib/ops/founder";
import type { Account, Metrics, View } from "@/lib/ops/founder";
import "./launch.css";

export const dynamic="force-dynamic";
export const metadata={title:"Launch overview · Rezlee",robots:{index:false,follow:false},referrer:"no-referrer"};
type Params=Record<string,string|string[]|undefined>;
type Changes=Record<string,string>;
type LinkTo=(changes?:Changes)=>string;
function Table({labels,rows,empty}:{labels:string[];rows:React.ReactNode[][];empty?:string}){
 return rows.length?<div className="lf-scroll"><table><thead><tr>{labels.map(l=><th scope="col" key={l}>{l}</th>)}</tr></thead>
 <tbody>{rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell??"—"}</td>)}</tr>)}</tbody></table></div>:<p className="lf-empty">{empty||"No activity recorded for this period."}</p>;
}
function AccountTable({accounts,link}:{accounts:Account[];link:LinkTo}) {
 return <Table labels={["Account","Signed up · Toronto","Verified","Home","First useful action","Current blocker"]} rows={accounts.map(a=>[
  <a key={a.id} href={link({view:"accounts",account:a.id})}>{a.email||a.id}</a>,when(a.signed_at),a.confirmed_at?"Yes":"Pending",
  a.home_at?"Created":"No home",a.first_action||"None recorded",a.blocker||"None recorded"])} />;
}
const storeSources=[{id:"ios",name:"iOS",measure:"First Time Downloads",url:"https://appstoreconnect.apple.com/analytics/app/6817197470/overview"},
 {id:"android",name:"Android",measure:"New users",url:"https://play.google.com/console/"}];
const periods=Object.entries(ranges);
const explanations:Record<string,string>={verification:"needs verification",requires_user_action:"needs verification",failed:"failed",import_failed:"couldn’t import bills",different_utility:"needs the correct utility"};
function Search({internal}:{internal:boolean}) {return <form method="post" action="/admin/launch/account-search" className="lf-search">
 <input type="hidden" name="internal" value={internal?"1":"0"}/><label>Find an account<input required maxLength={254} name="query" placeholder="Exact email or account ID" autoComplete="off"/></label><button>Search</button></form>;}
export default async function Launch({searchParams}:{searchParams:Promise<Params>}){
 const params=await searchParams;
 const get=(k:string)=>typeof params[k]==="string"?String(params[k]):"";
 const range=Object.hasOwn(ranges,get("range"))?get("range"):"today";
 const account=uuid.test(get("account"))?get("account"):undefined;
 const view:View=account?"accounts":Object.hasOwn(views,get("view"))?get("view") as View:"overview";
 const internal=get("internal")==="1";
 const db=await auditFounder(account?"account":view,account);
 const filter=get("filter")||"all",page=Math.max(0,Math.min(10000,parseInt(get("page"),10)||0));
 const staff=(process.env.REZLEE_OPS_USER_IDS||"").split(",").map(x=>x.trim()).filter(x=>uuid.test(x));
 const read=await db.rpc("rezlee_founder_dashboard",{p_range:range,p_launch:launchDay,p_include:internal,p_staff:staff,p_filter:filter,
 p_page:view==="accounts"&&!account?page:0,p_size:view==="accounts"?50:10,p_account:account??null,p_provider:get("provider")||null});
 const d=read.error?null:read.data as Metrics;
 const link:LinkTo=(changes={})=>{const q=new URLSearchParams({range,view,...(internal?{internal:"1"}:{}),...changes});
 for(const k of [...q.keys()])if(!q.get(k))q.delete(k);return "/admin/launch?"+q.toString();};
 const accounts=(kind:string)=>link({view:"accounts",filter:kind});
 const acct=d?.accounts?.[0];
 const counts=d?.counts;
 const report=await db.from("rezlee_monitor_report").select("observed_at").eq("singleton",true).maybeSingle();
 const hosted=await db.from("rezlee_hosted_sampler").select("observed_at,sources").eq("singleton",true).maybeSingle();
 const sampled=hosted.data?.observed_at, fresh=sampled && d && Date.parse(d.at)-Date.parse(sampled)<40*60000;
 const svc=hosted.data?.sources as Record<string,{available:boolean;at?:string;releases?:{release:string;events:number}[]}>|undefined;
 const history=view==="reliability"?await db.from("rezlee_monitor_mail").select("signal,transition,message,created_at,delivered_at").order("created_at",{ascending:false}).limit(50):null;
 const timeline=account&&acct?await db.rpc("rezlee_monitor_activity",{p_account:account,p_page:page}):null;
 const blockers=d?.blockers||[],providers=d?.providers||[];
 const issues=blockers.map(b=>({kind:b.kind,title:b.provider+" · "+(explanations[b.outcome]||b.outcome),
 since:b.since,count:b.accounts,rank:b.kind==="Customer failure"?0:2,href:link({view:"accounts",filter:"blocked:"+b.outcome,provider:b.service+"/"+b.provider})}));
 for(const i of d?.incidents||[]){
 const gap=/^source_|_ticks$|^cron_|^external-sampler$|^heartbeat$|^backup_watch$/.test(i.signal);
 issues.push({kind:gap?"Monitoring gap":"Operational alert",title:i.message,since:i.created_at,count:-1,rank:gap?4:1,href:link({view:"reliability"})+"#incidents"});
 }
 if(!fresh)issues.push({kind:"Monitoring gap",title:"Hosted monitoring has no fresh sample.",since:sampled||"",count:-1,rank:3,href:link({view:"reliability"})+"#coverage"});
 const missingStores=storeSources.filter(s=>!d?.store?.some(row=>row.platform===s.id));
 if(missingStores.length)issues.push({kind:"Monitoring gap",title:missingStores.map(s=>s.name).join(" and ")+" acquisition reports are unavailable.",since:"",count:-1,rank:5,href:link({view:"growth"})+"#stores"});
 if(svc && !svc.sentry?.available)issues.push({kind:"Monitoring gap",title:"Mobile crash reporting has no verified Sentry data.",since:"",count:-1,rank:5,href:link({view:"reliability"})+"#coverage"});
 issues.sort((a,b)=>a.rank-b.rank||b.count-a.count||a.since.localeCompare(b.since));
 const overview=view==="overview", growth=view==="growth";
 const total=counts?.signups||0;
 const rate=(n:number,base:number)=>base?Math.round(100*n/base)+"%":"Awaiting eligible accounts";
 const nums=[{label:"New accounts",value:counts?.signups,note:"Signed up in this period",href:accounts("all")},
 {label:"Activated within 24h",value:counts?.activated,note:counts?rate(counts.activated,counts.base)+" · "+counts.base+" eligible":"",href:accounts("activated")},
 {label:"First bill import",value:counts?.imported,note:"First provider bill saved in period",href:accounts("imported")}];
 const groups=Object.entries(views);
 return <main className="lf"><header><a href="/admin" className="lf-brand">rezlee <span>/ Operations</span></a><div className="lf-title">
 <h1>{overview?"Launch overview":views[view]}</h1><span>{d?"Updated "+when(d.at)+" ET":"Live data unavailable"}</span></div>
 <nav aria-label="Launch dashboard">{groups.map(([k,name])=><a key={k} aria-current={view===k?"page":undefined} href={link({view:k})}>{name}</a>)}</nav></header>
 <div className="lf-filters"><div aria-label="Reporting period">{periods.map(([k,name])=><a aria-current={range===k?"true":undefined} key={k} href={link({range:k,filter:get("filter"),account:account||"",provider:get("provider")})}>{name}</a>)}</div>
 <a href={link({internal:internal?"":"1",filter:get("filter"),account:account||"",provider:get("provider")})}>{internal?"Hide":"Include"} internal accounts</a></div>
 {!d&&<section role="alert"><h2>Account and provider data unavailable</h2><p>The database did not return the launch report. Refresh or open the <a href="/admin/launch/detail">operations detail</a>.</p></section>}
 {overview&&<section className="lf-panel"><div className="lf-heading"><h2>Needs attention</h2><a href={link({view:"reliability"})+"#incidents"}>Incident history →</a></div>
 {!issues.length?<p>{d?"No open issues in reporting sources.":"Issue coverage unavailable."}</p>:issues.slice(0,3).map(i=><a className="lf-issue" key={i.kind+i.title} href={i.href}>
 <span className={"lf-mark "+(i.rank===0?"lf-hot":"")}></span><div><small>{i.kind}</small><strong>{i.title}</strong><span>{i.since?"Since "+when(i.since)+" ET":"Start time unknown"}</span></div><b>{i.count<0?"Impact unknown":i.count+" affected"} →</b></a>)}</section>}
 {(overview||growth)&&<section><div className="lf-heading"><h2>Launch numbers</h2><span>{d?.start} — {d?.end}</span></div>
 <div className="lf-cards">{storeSources.map(s=>{const row=d?.store?.find(r=>r.platform===s.id);return <a key={s.id} href={link({view:"growth"})+"#stores"}><small>{s.name} · first-time acquisitions</small>
 <strong className={row?.total==null?"lf-pending":""}>{row?.total??"Pending"}</strong><span>{row?.last_in_range?"Through "+row.last_in_range+(row.days!==d?.days?" · partial period":""):row?"Last report "+row.report_day:"No verified report"}</span></a>;})}
 {nums.map(n=><a key={n.label} href={n.href}><small>{n.label}</small><strong>{n.value??"—"}</strong><span>{n.note}</span></a>)}</div></section>}
 {overview&&<section className="lf-panel"><div className="lf-heading"><h2>Recent signups</h2><a href={accounts("all")}>View all →</a></div>
 <p><a href={accounts("nohome")}>Show signups without a home →</a></p>{d&&<AccountTable accounts={d.accounts||[]} link={link}/>}</section>}
 {(overview||view==="connections")&&<section className="lf-panel"><div className="lf-heading"><h2>Which providers are blocking people?</h2><a href={link({view:"connections"})}>Connection detail →</a></div>
 <p>Latest observed attempt per account and provider over seven days. A newer successful attempt clears the earlier blocker.</p>
 {d&&<Table labels={["Provider","Service","Accounts blocked"]} rows={providers.map(p=>[<a key={p.provider} href={link({view:"accounts",filter:"blocked",provider:p.service+"/"+p.provider})}>{p.provider}</a>,p.service,p.accounts])}
 empty="No unresolved provider failures or required customer actions recorded in the last seven days."/>}</section>}
 {(overview||growth)&&d&&<section className="lf-panel"><h2>Signup trend</h2><p>New accounts by Toronto day · up to the last 14 days of the selected period.</p><div className="lf-chart">{(d.trend||[]).map(t=><div key={t.day} title={t.day+" · "+t.accounts+" signups"}><b>{t.accounts}</b><i style={{height:Math.max(2,54*t.accounts/Math.max(1,...(d.trend||[]).map(x=>x.accounts)))}}/><small>{t.day.slice(5)}</small></div>)}</div></section>}
 {growth&&d&&<><section className="lf-panel"><h2>Signup to first value</h2><p>Cumulative stages for this signup cohort, as observed now. The separate 24-hour activation measure includes every eligible signup, across all features.</p>
 <Table labels={["Reached stage","Accounts","Share of signups","Inspect drop-off"]} rows={[
 ["Signed up",total,rate(total,total),<a key="v" href={accounts("unverified")}>Awaiting verification</a>],
 ["Email verified",d.counts.confirmed,rate(d.counts.confirmed,total),<a key="h" href={accounts("confirmed-nohome")}>Verified, no home</a>],
 ["Verified and created a home",d.counts.home,rate(d.counts.home,total),<a key="a" href={accounts("novalue")}>Home, no useful action</a>],
 ["Also saved a useful record",d.counts.value,rate(d.counts.value,total),"Bill, Vault, Care, inventory, repair or expense"]]}/></section>
 <section id="stores" className="lf-panel"><h2>Store acquisition reports</h2><p>Store reporting days use the calendar supplied by each store. First opens and Rezlee signups are separate measures. One person can appear in both stores. Launch reporting starts {launchDay}.</p>
 <Table labels={["Store","Official metric","Last report","Reported days in period","Observed total"]} rows={storeSources.map(s=>{const x=d.store?.find(r=>r.platform===s.id);return [<a key={s.id} href={s.url}>{s.name} console ↗</a>,s.measure,x?.report_day||"Pending",(x?.days||0)+" / "+d.days,x?.total??"Unavailable"];})}/>
 <details><summary>Import daily store totals</summary><p>Export all-territory daily totals for Rezlee. Supply two CSV columns: Date (YYYY-MM-DD) and First Time Downloads for Apple or New users for Google. Include reported zero days. A corrected report replaces the same store and date.</p>
 <form action="/admin/launch/store-import" method="post" encType="multipart/form-data"><select name="platform" aria-label="Store"><option value="ios">Apple App Store</option><option value="android">Google Play</option></select> <input type="file" name="file" accept=".csv,text/csv" required/> <button>Import verified totals</button></form></details>{get("saved")==="1"&&<p role="status">Store report saved.</p>}</section></>}
 {view==="accounts"&&<section className="lf-panel"><Search internal={internal}/>{account?<><h2>{acct?.email||"Account detail"}</h2>
 {acct?<><p>{acct.id}</p><h3>Account timeline</h3><Table labels={["Toronto time","Milestone or request","Result"]} rows={[
 ...[[acct.signed_at,"Account created","Signed up"],[acct.confirmed_at,"Email verification","Confirmed"],[acct.home_at,"Home created","Saved"],
 [acct.value_at,"First useful action",acct.first_action],[acct.import_at,"First provider bill","Imported"],[acct.last_activity,"Latest observed account activity","Recorded"]].filter(a=>a[0]),
 ...(Array.isArray(timeline?.data)?timeline.data.slice(0,50).map((r:{created_at:string;service:string;provider:string;outcome:string})=>[r.created_at,[r.service,r.provider].filter(Boolean).join(" · "),r.outcome]):[])
 ].sort((a,b)=>String(b[0]).localeCompare(String(a[0]))).map(([at,name,result])=>[when(at),name,result])}/>
 {timeline?.error&&<p>Provider and AI activity unavailable.</p>}
 <p>{page>0&&<a href={link({account,page:String(page-1)})}>Previous events </a>}{Array.isArray(timeline?.data)&&timeline.data.length>50&&<a href={link({account,page:String(page+1)})}>More events →</a>}</p></>:<p>No matching account in the current customer scope.</p>}</>:
 <><div className="lf-heading"><h2>{filter==="nohome"?"Signups without a home":filter.startsWith("blocked")?"Accounts with a provider blocker":"Accounts"}</h2><a href={accounts("nohome")}>Without a home →</a></div>
 <p>{get("missing")==="1"?"No matching account found.":(d?.matches??"Unknown")+" matching accounts"}{get("provider")?" · "+get("provider"):""}</p>
 {get("missing")!=="1"&&d&&<AccountTable accounts={d.accounts||[]} link={link}/>}
 <p>{page>0&&<a href={link({filter,page:String(page-1),provider:get("provider")})}>← Previous </a>}{d&&d.matches>(page+1)*50&&<a href={link({filter,page:String(page+1),provider:get("provider")})}>Next →</a>}</p></>}</section>}
 {view==="connections"&&d&&<><section className="lf-panel"><h2>Provider setup and import attempts</h2><Table labels={["Service","Provider","Stage","Outcome","Accounts","Attempts","Recorded retries","Median seconds to first bill"]} rows={(d.work||[]).map(r=>["service","provider","stage","outcome","accounts","attempts","retries","median_seconds"].map(k=>r[k]))}/><p>Times use a bill tied to the recorded attempt. Missing links appear as —. No-bill results, cancellations and expired sign-ins remain distinct.</p></section>
 <section className="lf-panel"><h2>AI requests by feature</h2><Table labels={["Feature","App requests","Successful","Errors","Rate limited","p95 ms"]} rows={(d.ai||[]).map(r=>["feature","requests","succeeded","failed","limited","p95_ms"].map(k=>r[k]))}/><p>One authenticated app request counts once across upstream retries. Route measurements are retained for 30 days from instrumentation rollout. Actual invoiced cost by feature is unavailable.</p>
 <a href="/admin/launch/detail#connections">Upstream calls, tokens and reserved costs →</a></section></>}
 {view==="reliability"&&<><section className="lf-panel" id="incidents"><h2>Incident history</h2><Table labels={["Toronto time","Transition","Signal","What happened","Email accepted"]} empty={history?.error?"Incident history unavailable.":"No incident transitions recorded."}
 rows={(history?.data||[]).map(r=>[when(r.created_at),r.transition,r.signal,r.message,when(r.delivered_at)])}/></section>
 <section className="lf-panel" id="coverage"><h2>Monitoring coverage</h2><p>Hosted report · {sampled?when(sampled)+" ET":"Awaiting first sample"} · {fresh?"Current":"Stale or unavailable"}</p>
 <Table labels={["Source","Status","Checked · Toronto"]} rows={Object.entries(svc||{}).map(([key,r])=>[key,r.available?(fresh?"Reporting":"Stale"):"Unavailable",when(r.at||sampled)])}/>
 <h3>Mobile crashes by release</h3>{svc?.sentry?.available?<Table labels={["Release","Crash events"]} rows={(svc.sentry.releases||[]).map(r=>[r.release,r.events])}/>:<p>Unavailable · Sentry’s production release data has not been verified.</p>}
 <p><a href="/admin/launch/report">Full operational report · {when(report.data?.observed_at)} ET →</a></p>
 <p><a href="/admin/launch/detail#jobs">Job reliability, membership and alert delivery →</a></p></section></>}
 </main>;
}
