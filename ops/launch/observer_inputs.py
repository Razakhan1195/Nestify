"""Forward aggregate evidence from the existing Vercel observer and backup watchdog."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import collect


def publish(config):
    query=json.loads((Path(__file__).parent/"runtime.json").read_text())
    sources={"runtime":lambda:collect.metrics(config,query,"15m"),"routes":lambda:collect.route_metrics(config),
             "schedules":lambda:collect.crons(config)}
    def literal(text):
        return "'"+text.replace("'","''")+"'"
    sql=[]
    for name,fn in sources.items():
        try: metrics=fn()
        except (OSError,ValueError,KeyError,subprocess.SubprocessError): continue
        sql.append("insert into public.rezlee_observer_inputs values("+literal(name)+",now(),"+literal(json.dumps(metrics))+
                   "::jsonb) on conflict(source) do update set observed_at=excluded.observed_at,metrics=excluded.metrics;")
    try:
        value=json.loads(Path(config["backup_status"]).read_text())
        if value.get("ok") and 0<=float(value["ageHours"])<87600:
            sql.append("insert into public.rezlee_backup_evidence values(true,"+literal(value["checkedAt"])+"::timestamptz,"+
                       literal(value["checkedAt"])+"::timestamptz-interval '1 hour'*"+str(float(value["ageHours"]))+
                       ") on conflict(singleton) do update set checked_at=excluded.checked_at,backup_at=excluded.backup_at where excluded.checked_at>rezlee_backup_evidence.checked_at;")
    except (OSError,KeyError,TypeError,ValueError): pass
    if not sql: raise RuntimeError("No fresh evidence")
    with tempfile.NamedTemporaryFile(mode="w",suffix=".sql") as f:
        f.write("begin;\n"+"\n".join(sql)+"\ncommit;"); f.flush()
        subprocess.run([config["supabase"],"db","query","--remote="+config["project_ref"],"--yes","--output-format","json","--file",f.name],
                       cwd=config["vercel_workdir"],stdin=subprocess.DEVNULL,capture_output=True,check=True,timeout=60)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--config",type=Path,required=True)
    publish(json.loads(parser.parse_args().config.read_text()))
