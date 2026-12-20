"""Collect aggregates using the operator's existing authenticated CLIs. No app credentials."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import json
import os
import subprocess
import time

SOURCE = Path(__file__).resolve().parent


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def parse_time(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def cli(args, workdir, stdin=None):
    result = subprocess.run(args, cwd=workdir, input=stdin, capture_output=True, text=True, timeout=40)
    if result.returncode:
        raise ValueError("Provider CLI unavailable")
    return json.loads(result.stdout)


def sql(config, name):
    rows = cli([config["supabase"], "db", "query", "--remote="+config["project_ref"], "--read-only",
                "--output-format", "json", "-f", str(SOURCE/(name+".sql"))], config["vercel_workdir"])
    if not isinstance(rows, list) or len(rows) != 1 or not rows[0].get("observed_at"):
        raise ValueError("Invalid aggregate result")
    return rows[0]


def metrics(config, query, since):
    v = cli([config["vercel"], "metrics", "--project", config["vercel_project"], "--since", since,
             "--data", "-", "--json"], config["vercel_workdir"], json.dumps(query))
    if not isinstance(v.get("summary"), list) or 'queryId' not in v:
        raise ValueError("Vercel metrics unavailable")
    if len(v['summary']) != 1 or any(k not in v['summary'][0] for k in query['outputs']):
        raise ValueError("Incomplete Vercel summary")
    return {**v['summary'][0], 'range':v['meta']['effectiveTimeRange']}


def crons(config):
    paths = {'vault':'/api/vault/cleanup','recalls':'/api/recalls/scheduled'}
    q = {'filter':'environment:production','metrics':{},'outputs':list(paths)}
    for key, path in paths.items():
        q['metrics'][key] = {'metric':'vercel.function_invocation.count','aggregation':'count',
                             'filter':f'requestPath:"{path}" AND httpStatus >= 200 AND httpStatus < 300'}
    return metrics(config,q,'26h')


def site():
    start=time.monotonic()
    with urlopen(Request('https://rezlee.com',headers={'User-Agent':'RezleeLaunchMonitor/1.0'}),timeout=12) as r:
        html=r.read(240000).lower()
        if r.status!=200 or 'rezlee' not in r.geturl().lower() or b'rezlee' not in html:
            raise ValueError("Website content check failed")
    return {'status':200,'ms':round((time.monotonic()-start)*1000)}


def backup(config):
    value=json.loads(Path(config['backup_status']).read_text())
    elapsed=(datetime.now(timezone.utc)-parse_time(value['checkedAt'])).total_seconds()/3600
    if elapsed < -0.1 or not value.get('ok') or not isinstance(value.get('ageHours'),(int,float)):
        raise ValueError('Backup evidence unavailable')
    return {'hours':round(value['ageHours']+elapsed,1),'watch_age':round(elapsed,1)}


def sentry(config):
    """Optional organization-scoped aggregate. Never export issue payloads or user identifiers."""
    from urllib.parse import urlencode, quote
    token=os.environ.get('SENTRY_AUTH_TOKEN')
    org=config.get('sentry_org')
    project=config.get('sentry_project_id')
    if not token or not org or not str(project or '').isdigit():
        raise ValueError('Sentry access pending')
    params=[('dataset','errors'),('field','count()'),('project',str(project)),('statsPeriod','24h'),('environment','production')]
    url='https://sentry.io/api/0/organizations/'+quote(org,safe='')+'/events/?'+urlencode(params)
    with urlopen(Request(url,headers={'Authorization':'Bearer '+token}), timeout=15) as r:
        rows=json.load(r)['data']
    count=int(rows[0]['count()']) if rows else 0
    return {'errors':count}


def snapshot(config):
    calls={k:(lambda k=k:sql(config,k)) for k in ('product','operations','capacity','connections')}
    calls.update(site=site, runtime=lambda:metrics(config,json.loads((SOURCE/'runtime.json').read_text()),'15m'),
                 routes=lambda:route_metrics(config),schedules=lambda:crons(config),backup=lambda:backup(config),sentry=lambda:sentry(config))
    def safe(fn):
        try:return {'available':True,'data':fn()}
        except (OSError,ValueError,KeyError,TypeError,IndexError,subprocess.SubprocessError,HTTPError):
            return {'available':False}
    with ThreadPoolExecutor(max_workers=4) as pool:
        result=dict(zip(calls,pool.map(safe,calls.values())))
    return {'at':utc(),'sources':result}

ROUTES = {'Home':'/api/mobile/v1/home','Onboarding':'/api/mobile/v1/onboarding','Bills':'/api/mobile/v1/bills',
          'Vault':'/api/mobile/v1/vault','Care':'/api/mobile/v1/care','Membership':'/api/mobile/v1/membership',
          'Ask Rezlee':'/api/mobile/v1/assistant','Scan':'/api/mobile/v1/ai/scan','RevenueCat webhook':'/api/webhooks/revenuecat',
          'Expense groups':'/api/mobile/v1/expense-groups','Gmail':'/api/mobile/v1/gmail-memory','Providers':'/api/mobile/v1/providers','Deck hosted sign-in':'/api/mobile/v1/providers/hosted-auth','Green Button authorization':'/api/mobile/v1/ezgb/authorization','Green Button sync':'/api/mobile/v1/ezgb/sync'}


def route_metrics(config):
    path_filter=' OR '.join(f'requestPath:"{p}"' for p in ROUTES.values())
    count={'metric':'vercel.function_invocation.count','aggregation':'count'}
    q={'filter':'environment:production AND requestHostname:"rezlee.com" AND ('+path_filter+')',
       'groupBy':['requestPath'],'outputs':['requests','errors','denied','limited','p95'],
       'metrics':{'requests':count,'errors':{**count,'filter':'httpStatus >= 500'},
                  'denied':{**count,'filter':'httpStatus:401 OR httpStatus:403'},'limited':{**count,'filter':'httpStatus:429'},
                  'p95':{'metric':'vercel.function_invocation.function_duration_ms','aggregation':'p95'}}}
    v=cli([config['vercel'],'metrics','--project',config['vercel_project'],'--since','1h','--data','-','--json'],
          config['vercel_workdir'],json.dumps(q))
    if 'queryId' not in v or not isinstance(v.get('summary'),list):
        raise ValueError('Route summary unavailable')
    result={}
    for label,path in ROUTES.items():
        row=next((r for r in v['summary'] if r.get('requestPath')==path),None)
        result[label]={k:row[k] if row else (None if k=='p95' else 0) for k in q['outputs']}
    return result
