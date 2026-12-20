"""One collection; use a scheduler. Only the optional publish step writes monitoring tables."""
import argparse
import base64
import fcntl
import json
import os
from pathlib import Path
import subprocess
import tempfile

from collect import snapshot
from dashboard import render
from rules import evaluate,transitions


def atomic(path,text):
    with tempfile.NamedTemporaryFile(dir=path.parent,mode='w',delete=False,encoding='utf-8') as f:
        f.write(text)
    os.replace(f.name,path)


def publish(config,at,html,events):
    # Fixed SQL target and base64 literals. No customer fields or request URLs are accepted.
    def encoded(value):
        payload=base64.b64encode(value.encode()).decode('ascii')
        return "convert_from(decode('"+payload+"','base64'),'UTF8')"
    q='select public.rezlee_monitor_publish('+encoded(at)+'::timestamptz,'+encoded(html)+','+encoded(json.dumps(events))+'::jsonb);'
    with tempfile.NamedTemporaryFile(mode='w',suffix='.sql') as f:
        f.write(q); f.flush()
        subprocess.run([config['supabase'],'db','query','--remote='+config['project_ref'],'--yes','--output-format','json','--file',f.name],
                       cwd=config['vercel_workdir'],stdin=subprocess.DEVNULL,capture_output=True,check=True,timeout=60)


def run(config,state_dir,publish_report=False):
    os.umask(0o077)
    state_dir.mkdir(parents=True,exist_ok=True)
    with open(state_dir/'lock','a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:return
        path=state_dir/'state.json'
        old=json.loads(path.read_text()) if path.exists() else {}
        s=snapshot(config);checks=evaluate(s)
        state,new=transitions(checks,old.get('checks',{}),s['at'])
        history=(old.get('history',[])+new)[-150:]
        html=render(s,checks,state,history,True)
        cloud_owned={'stale_reads','stale_green','stale_deck','gmail_stuck','deletion_attention','email_stale'}
        pending=old.get('pending',[])+[x for x in new if x['key'] not in cloud_owned and not x['key'].startswith('fail_')]
        atomic(state_dir/'Rezlee-Launch-Dashboard.html',html)
        atomic(state_dir/'last.json',json.dumps({'snapshot':s,'checks':checks,'state':state,'history':history}))
        saved={'checks':state,'history':history,'pending':pending}
        atomic(path,json.dumps(saved))
        if publish_report:
            publish(config,s['at'],html,pending)
            saved['pending']=[]
            atomic(path,json.dumps(saved))
        print(json.dumps({'observed_at':s['at'],'available':{k:v['available'] for k,v in s['sources'].items()},
                          'thresholds':[k for k,c in checks.items() if c['bad']],'published':publish_report}))


if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('--config',type=Path,required=True);a.add_argument('--state',type=Path,required=True)
    a.add_argument('--publish',action='store_true');args=a.parse_args()
    run(json.loads(args.config.read_text()),args.state,args.publish)
