"""Hosted aggregate collector. All external destinations and report fields are fixed."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.request import Request, urlopen
import hmac
import json
import os

from ops.launch import collect, dashboard, rules


def request_json(url, headers, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = Request(url, data=data, headers={**headers, "Content-Type": "application/json"})
    with urlopen(req, timeout=12) as response:
        return json.load(response)


def database(path, body=None):
    key = os.environ["SUPABASE_SECRET_KEY"]
    return request_json(os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/" + path,
                        {"apikey": key, **({"Authorization":"Bearer "+key} if key.startswith("eyJ") else {})}, body)


def query_metrics(query, minutes):
    project = os.environ["VERCEL_PROJECT_ID"]
    team = os.environ["VERCEL_TEAM_ID"]
    now = datetime.now(timezone.utc)
    def iso(dt):
        return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    body = {**query, "scope": {"ownerId": team, "projectIds": [project]},
            "timeRange": {"start": iso(now-timedelta(minutes=minutes)), "end": iso(now)}}
    data = request_json("https://api.vercel.com/metrics/v1?teamId="+team,
                        {"Authorization":"Bearer "+os.environ["REZLEE_METRICS_TOKEN"]}, body)
    if not data.get("queryId") or not isinstance(data.get("summary"),list):
        raise ValueError("Metrics unavailable")
    rows = [{**r["dimensions"], **r["values"]} for r in data["summary"]]
    if "groupBy" in query:
        return rows
    if len(rows)!=1 or any(k not in rows[0] for k in query["outputs"]):
        raise ValueError("Missing metric")
    return rows[0]


def schedules():
    paths={"vault":"/api/vault/cleanup","recalls":"/api/recalls/scheduled"}
    metrics={k:{"metric":"vercel.function_invocation.count","aggregation":"count",
                "filter":f'requestPath:"{p}" AND httpStatus >= 200 AND httpStatus < 300'} for k,p in paths.items()}
    return query_metrics({"filter":"environment:production","metrics":metrics,"outputs":list(metrics)},1560)


def routes():
    paths=' OR '.join(f'requestPath:"{path}"' for path in collect.ROUTES.values())
    count={"metric":"vercel.function_invocation.count","aggregation":"count"}
    metrics={"requests":count,"errors":{**count,"filter":"httpStatus >= 500"},
             "denied":{**count,"filter":"httpStatus:401 OR httpStatus:403"},"limited":{**count,"filter":"httpStatus:429"},
             "p95":{"metric":"vercel.function_invocation.function_duration_ms","aggregation":"p95"}}
    result=query_metrics({"filter":'environment:production AND requestHostname:"rezlee.com" AND ('+paths+')',
                          "metrics":metrics,"outputs":list(metrics),"groupBy":["requestPath"],"rowLimit":40},60)
    by_path={r["requestPath"]:r for r in result}
    return {label:{k:by_path.get(path,{}).get(k,None if k=="p95" else 0) for k in metrics}
            for label,path in collect.ROUTES.items()}


def backup():
    row=database("rezlee_backup_evidence?select=checked_at,backup_at&limit=1")[0]
    now=datetime.now(timezone.utc)
    return {key:(now-collect.parse_time(row[field])).total_seconds()/3600 for key,field in
            [("hours","backup_at"),("watch_age","checked_at")]}


def collect_one(name, fn):
    try:
        return name,{"available":True,"data":fn()}
    except (OSError,ValueError,KeyError,TypeError,IndexError):
        return name,{"available":False}


def sample():
    prior=database("rezlee_hosted_sampler?select=observed_at,state&limit=1")
    old=prior[0]["state"] if prior else {}
    at=collect.utc()
    calls={key:(lambda k=key:database("rpc/rezlee_monitor_"+k,{})) for key in ("product","operations","capacity","connections")}
    calls.update(site=collect.site,runtime=lambda:query_metrics(json.loads((Path(collect.__file__).parent/"runtime.json").read_text()),15),
                 routes=routes,schedules=schedules,backup=backup,sentry=lambda:collect.sentry(
                     {"sentry_org":os.environ.get("SENTRY_ORG"),"sentry_project_id":os.environ.get("SENTRY_PROJECT_ID")}))
    with ThreadPoolExecutor(max_workers=8) as pool:
        sources=dict(pool.map(lambda item:collect_one(*item),calls.items()))
    updates={key:at for key in sources}
    # Use timestamped aggregate evidence until project-scoped Metrics credentials are available.
    for item in database("rezlee_observer_inputs?select=source,observed_at,metrics"):
        k=item["source"]
        if sources[k]["available"]: continue
        age=(collect.parse_time(at)-collect.parse_time(item["observed_at"])).total_seconds()
        if 0<=age<2100:
            sources[k]={"available":True,"data":item["metrics"]}
        updates[k]=item["observed_at"]
    snapshot={"at":at,"sources":sources}
    checks=rules.evaluate(snapshot)
    state,opened=rules.transitions(checks,old.get("checks",{}),at)
    history=(old.get("history",[])+opened)[-150:]
    cloud={"stale_reads","stale_green","stale_deck","gmail_stuck","deletion_attention","email_stale"}
    events=[e for e in opened if e["key"] not in cloud and not e["key"].startswith("fail_")]
    evidence={k:{"available":v["available"],"at":updates[k]} for k,v in sources.items()}
    ok=database("rpc/rezlee_founder_publish",{"p_previous":prior[0]["observed_at"] if prior else None,"p_at":at,
        "p_sources":evidence,"p_state":{"checks":state,"history":history},
        "p_html":dashboard.render(snapshot,checks,state,history,True),"p_events":events})
    return {"saved":ok,"at":at,"coverage":{k:v["available"] for k,v in sources.items()}}


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        key=os.environ.get("REZLEE_LAUNCH_CHECK_TOKEN","")
        if len(key)<32 or not hmac.compare_digest(self.headers.get("Authorization",""),"Bearer "+key):
            self.send_response(401); self.end_headers(); return
        try:
            result=sample(); status=200
        except Exception:
            result={"saved":False}; status=503
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())
