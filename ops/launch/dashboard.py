from html import escape
from datetime import datetime
from zoneinfo import ZoneInfo

CSS="""
:root{color-scheme:light;--ink:#16362f;--muted:#526b62;--line:#d7e3da;--green:#146849;--accent:#96d0a4}
*{box-sizing:border-box}body{margin:0;background:#f4f7f3;color:var(--ink);font:15px/1.48 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main,nav div,header div.wrap,footer{max-width:1160px;margin:auto;padding:0 28px}header{background:#123a30;color:white;padding:35px 0 28px}
header p{color:#c7ded0;margin:5px 0}.brand{font-weight:750;letter-spacing:-.05em;font-size:24px}.stamp{font-size:13px}
h1{font-size:clamp(32px,5vw,52px);letter-spacing:-.055em;line-height:1.08;margin:24px 0 10px}h2{letter-spacing:-.04em;font-size:27px;margin:0 0 6px}h3{font-size:17px;margin:22px 0 8px}
nav{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);z-index:2}nav div{display:flex;gap:22px;overflow:auto}nav a{white-space:nowrap;padding:12px 0;text-decoration:none;font-size:13px}a{color:var(--green);font-weight:650}a:hover{text-decoration:underline}section{margin:32px 0;scroll-margin-top:60px}
.note,.sub,small{color:var(--muted)}.note{margin:4px 0 15px;max-width:95ch}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px}
.card,.panel,details{background:#fff;border:1px solid var(--line);border-radius:13px}.card{padding:16px 18px}.card strong{font-size:29px;letter-spacing:-.045em;display:block}.card small{display:block;font-size:12px}
.panel{margin:12px 0;overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:14px}th,td{text-align:left;white-space:normal;padding:10px 14px;border-bottom:1px solid var(--line)}th{font-size:12px;color:var(--muted);background:#f1f6f0}tr:last-child td{border:0}
.flag{margin:8px 0;border-left:4px solid #bc722e;background:#fff8e9;padding:10px 14px}.critical{border-color:#ac4747;background:#fff1ef}
details{padding:12px 16px;margin:8px 0}summary{font-weight:650;cursor:pointer}.trend{display:flex;align-items:flex-end;gap:7px;padding:16px;min-height:110px}.pair{flex:1;display:flex;align-items:flex-end;gap:2px;height:78px}.pair i{display:block;width:47%;min-height:1px;background:#166b4d}.pair i+i{background:#a0cc9e}.legend{padding:0 16px 12px;font-size:12px;color:var(--muted)}.links{display:flex;flex-wrap:wrap;gap:16px}footer{padding-bottom:32px;font-size:12px}#age{font-weight:bold;color:#f6d7a7}
@media(max-width:650px){main,nav div,header div.wrap,footer{padding-left:16px;padding-right:16px}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}td,th{padding:7px;font-size:12px}.card{padding:12px}.card strong{font-size:23px}.trend{gap:3px}}
@media print{nav{display:none}header{background:white;color:var(--ink)}header p{color:var(--muted)}.panel,.card{break-inside:avoid}section{margin:18px 0}}
"""

def e(x):
    return escape('—' if x is None else str(x))

def rate(n,d):
    return f'{100*n/d:.0f}%' if d else '—'

def money(cents):
    return '—' if cents is None else f'US${cents/100:,.2f}'

def card(label,value,sub=''):
    return f'<div class="card"><small>{e(label)}</small><strong>{e(value)}</strong><small>{e(sub)}</small></div>'

def grid(items):
    return '<div class="grid">'+''.join(card(*r) for r in items)+'</div>'

def table(headers,rows):
    return '<div class="panel"><table><thead><tr>'+''.join('<th>'+e(h)+'</th>' for h in headers)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+e(v)+'</td>' for v in row)+'</tr>' for row in rows)+'</tbody></table></div>'

def note(msg):
    return '<p class="note">'+e(msg)+'</p>'

def section(key,title,body):
    return f'<section id="{key}"><h2>{title}</h2>{body}</section>'

def toronto(at):
    return datetime.fromisoformat(at.replace('Z','+00:00')).astimezone(ZoneInfo('America/Toronto')).strftime('%b %d, %Y · %I:%M %p %Z')

def render(s,checks,state,events,live=False):
    at=s['at']; sources=s['sources']
    def data(name):return sources.get(name,{}).get('data',{})
    def unavailable(name):return note(f'{name} unavailable for this refresh.')
    p=data('product');r=data('runtime');o=data('operations');c=data('capacity');b=data('backup');site=data('site');sch=data('schedules');routes=data('routes')
    header=f'<header><div class="wrap"><div class="brand">rezlee</div><h1>Launch monitor</h1><p>Production · {e(toronto(at))}</p><p class="stamp">{"Refreshes every 15 minutes while the collector is online." if live else "Saved production snapshot."} <span id="age"></span></p></div></header>'
    titles=[('attention','Attention'),('growth','Growth'),('revenue','Membership'),('system','Reliability'),('journeys','Journeys'),('coverage','Coverage')]
    nav='<nav><div>'+''.join(f'<a href="#{k}">{v}</a>' for k,v in titles)+'</div></nav>'
    flags=[]
    for key,x in checks.items():
        if x['bad'] or state.get(key,{}).get('opened'):
            label='Open' if state.get(key,{}).get('opened') else 'First observation'
            flags.append(f'<div class="flag {"critical" if x["severity"]=="Critical" else ""}"><b>{e(x["severity"])} · {label}</b> &nbsp; {e(x["message"])}</div>')
    a=''.join(flags) or note('No thresholds crossed in the checks that returned data.')
    if events:
        a+='<details><summary>Incident history</summary>'+table(['Toronto time','Transition','Signal'],[(toronto(x['at']),x['status'],x['key']) for x in reversed(events[-24:])])+'</details>'
    growth=unavailable('Product data');revenue=unavailable('Membership data')
    if p:
        growth=grid([('New accounts',p['signups_24h'],'Last 24 hours'),('24h activation',rate(p['activated'],p['activation_base']),f"{p['activated']} / {p['activation_base']} mature signups"),('Time to first value',('—' if p['first_value_minutes'] is None else f"{p['first_value_minutes']} min"),'Median among 24h activators'),('Day 7 repeat',rate(p['d7'],p['d7_base']),f"{p['d7']} / {p['d7_base']} eligible signups")])
        growth+='<h3>From signup to a useful record</h3>'+table(['Last 30 days','Count','Definition'],[
         ('Signed up',p['signups_30d'],'Surviving accounts created in this cohort'),('Email confirmed',p['confirmed_30d'],'Cohort accounts now confirmed'),('Place created',p['home_30d'],'Cohort accounts with a saved home'),('Record within 24h',f"{p['activated']} / {p['activation_base']}",'Only signups at least 24 hours old'),('Day 1 repeat',f"{p['d1']} / {p['d1_base']}",'Record created 24–48 hours after signup'),('Day 7 repeat',f"{p['d7']} / {p['d7_base']}",'Record created 168–192 hours after signup')])
        growth+=note('A useful record is a bill, Vault file, Care task, inventory item, repair or expense. Imports count. Day 1 and Day 7 measure record creation, which can be automated. Registered test accounts and anonymous accounts are excluded. Other internal accounts may remain. Deleted accounts and records drop out.')
        tr=p['trend'];mx=max([1]+[max(x['signups'],x['users']) for x in tr])
        growth+='<h3>Last 14 Toronto calendar days</h3><div class="panel"><div class="trend" aria-hidden="true">'+''.join(f'<div class="pair"><i style="height:{x["signups"]/mx*100:.1f}%"></i><i style="height:{x["users"]/mx*100:.1f}%"></i></div>' for x in tr)+'</div><div class="legend">Dark green · signups &nbsp; / &nbsp; Light green · accounts with new records. The final day is partial.</div></div>'
        growth+='<details><summary>Daily counts</summary>'+table(['Toronto date','Signups','Accounts with new records'],[(x['day'],x['signups'],x['users']) for x in tr])+'</details>'
        growth+='<h3>Feature use over seven days</h3>'+table(['Feature','Saved records','Distinct accounts'],[(v['feature'],v['records'],v['users']) for v in p['adoption']])
        revenue=grid([('Active paid',p['paid'],'Verified production store'),('On trial',p['trials'],'Verified production store'),('Billing grace',p['grace'],'Payment needs attention'),('Founding members',p['founders'],'Current founder entitlement')])+note(f"{p['unknown_store']} active store entitlements lack billing metadata. Counts use current entitlements. Use RevenueCat for net revenue, refunds, renewals and historical trial conversion. {p['waitlist']} current database waitlist entries and {p['redeemed']} account-linked redemptions. External lead exports are separate.")
    sys=grid([('Public homepage',str(site.get('status','—')),str(site.get('ms','—'))+' ms from collector'),('Function requests',r.get('requests'),'Production host · 15 min'),('Function 5xx',r.get('errors'),'Same 15-minute window'),('Function p95',str(r['p95'])+' ms' if r.get('p95') is not None else None,'Invocation duration'),('Function p99',str(r['p99'])+' ms' if r.get('p99') is not None else None,'Invocation duration'),('Good health checks',r.get('health_ok'),'Successful backend requests · 15 min')])
    sys+='<h3>Infrastructure and schedules</h3>'+table(['Signal','Observed','Window or meaning'],[
      ('Database connections',f"{c['clients']} / {c['connection_limit']}" if c else None,'Client connections / configured maximum'),('Database size',f"{c['database_bytes']/1024**2:.1f} MiB" if c else None,'Postgres database on disk'),('Long lock waits',c.get('lock_waits'),'Active lock wait with query age over 30 seconds'),('Idle transactions over 5 min',c.get('idle_transactions'),'Current snapshot'),('Auth logins',c.get('logins') if c.get('auth_audit_events') else 'No audit evidence','Successful login actions · 24 hours'),('Backup age',str(b['hours'])+' h' if b else None,'Last nonempty recovery artifact, verified by watchdog; restore testing is separate'),('Unauthorized or failed health checks',r.get('health_bad'),'4xx or 5xx · 15 min'),('Deletion / Deck recovery',f"{r['deletion_ticks']} / {r['deck_ticks']}" if r else None,'2xx worker requests · 15 min'),('Vault / recalls',f"{sch['vault']} / {sch['recalls']}" if sch else None,'2xx scheduled requests · 26h; recall and receipt paths combined')])
    ja=unavailable('Job records')
    if routes:
        ja='<h3>Mobile APIs and billing webhook</h3>'+table(['Route · last hour','Requests','5xx','401/403','429','p95 ms'],[(k,v['requests'],v['errors'],v['denied'],v['limited'],v['p95']) for k,v in routes.items()])
    if o:
        ja+='<h3>Recorded work in the last 24 hours</h3>'+table(['Job','Attempts','Succeeded','Failed','Needs input / partial','Success p95, s'],[(v['service'],v['attempts'],v['succeeded'],v['failed'],v['attention'],v['p95_s']) for v in o['journeys']])+note('Attempts include unfinished work. Green Button excludes customer cancellations. A saved statement attempt can be reused on retry, so its row count understates individual rereads.')
        ja+=table(['Customer operations','Count'],[(x,o[k]) for k,x in [('stale_reads','Overdue statement reads'),('stale_green','Expired utility jobs'),('stale_deck','Stalled provider jobs'),('gmail_stuck','Stalled Gmail discoveries'),('gmail_reconnect','Gmail reconnections needed'),('deletion_attention','Deletion jobs needing attention'),('email_accepted','Welcome emails accepted by delivery provider · 24h'),('email_failed','Failed or uncertain welcome emails · 24h'),('email_stale','Outstanding welcome emails over 30 min'),('notification_failures','Failed notification deliveries · 24h'),('open_support','Open support cases'),('new_problems','New problem reports')]])
        if o['ai'] and o['ai_requests']:
            ai=o['ai'];ab=o['ai_requests']
            ja+='<h3>AI usage and cost controls</h3>'+grid([('Daily reservation',money(ai['daily']),'of '+money(ai['daily_cap'])),('Monthly reservation',money(ai['monthly']),'of '+money(ai['monthly_cap'])),('Requests today',f"{ab['used']} / {ab['cap']}",'UTC budget window')])+note('Reservations are admission-control amounts. Reconcile actual invoices in the provider console.')
    cn=data('connections')
    if cn:
        ja+='<h3>Provider setup and imports over 30 days</h3>'+table(['Stage','Provider','State','Attempts','Accounts'],[(z['stage'],z['provider'],z['outcome'],z['attempts'],z['accounts']) for z in cn['setups']]) if cn['setups'] else '<h3>Provider setup and imports</h3>'+note('No recorded setups in the last 30 days.')
        ja+='<h3>Outbound vendor requests</h3>'
        ja+=table(['Service','Outcome','Requests','Average ms to headers','Max ms'],[(z['vendor'],z['outcome'],z['requests'],z['avg_ms'],z['max_ms']) for z in cn['vendor_calls']]) if cn['vendor_calls'] else note('No calls recorded by the new vendor instrumentation in this window. This series starts at rollout.')
        ja+=note('See Connections and AI in the live launch monitor for account-level filtering, AI feature admissions and the latest connection states.')
    cov=table(['Source','Current evidence'],[(k,'Read successfully' if v['available'] else 'Unavailable') for k,v in sources.items()])
    if data('sentry'):cov+=note('Sentry mobile error events in the last 24 hours: '+str(data('sentry')['errors']))
    cov+=table(['Coverage to verify','Where to look / action'],[
      ('iOS and Android stability','Sentry issues by OS and release. Automatic session tracking is off, so a crash-free-session percentage is unavailable. Confirm native symbolication, one controlled event per platform and the notification recipient.'),
      ('Acquisition and store revenue','Use App Store Connect and Play Console for impressions, product page conversion, first-time downloads, ANRs and store vitals. Use RevenueCat for trials, proceeds and refunds. Founding Pro is tracked separately.'),
      ('Customer journey acceptance','Exercise signup, verify, save a bill, reopen it, then check Vault and the reminder on both real store builds. Use the managed synthetic reviewer and existing usage limits. A successful HTTP status alone does not verify document content.'),
      ('Auth and email delivery','Check Supabase Auth failures by provider and Resend bounces or complaints. Provider acceptance does not confirm inbox delivery.'),
      ('Incidents','Critical: Raza checks immediately. Warnings: inspect the affected release, route or vendor within 30 minutes. Coverage: restore the missing signal. Review: investigate the funnel in the daily launch review.'),
      ('Recovery','Use the existing release runbook to roll back only after identifying the affected release. Recheck a real journey, the alert recovery and unprocessed work before closing.')])
    cov+='<div class="links">'+''.join(f'<a href="{url}">{name}</a>' for name,url in [('Live launch monitor','https://rezlee.com/admin/launch'),('Rezlee operations','https://rezlee.com/admin'),('Sentry','https://sentry.io/'),('Vercel','https://vercel.com/dashboard'),('Supabase','https://supabase.com/dashboard'),('RevenueCat','https://app.revenuecat.com/'),('App Store Connect','https://appstoreconnect.apple.com/'),('Play Console','https://play.google.com/console/'),('Resend','https://resend.com/emails')])+'</div>'
    body=''.join(section(k,t,content) for (k,t),content in zip(titles,[a,growth,revenue,sys,ja,cov]))
    stale=f'<script>function age(){{let m=Math.floor((Date.now()-Date.parse("{at}"))/60000);document.getElementById("age").textContent=m>35?"Last sample is "+m+" minutes old.":""}}age();setInterval(age,60000);</script>'
    refresh='<meta http-equiv="refresh" content="90">' if live else ''
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+refresh+'<title>Rezlee launch monitor</title><style>'+CSS+'</style></head><body>'+header+nav+'<main>'+body+'</main><footer>Private operator view · Aggregated production measurements</footer>'+stale+'</body></html>'
