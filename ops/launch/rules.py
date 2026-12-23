from datetime import datetime, timezone


def evaluate(snap):
    # None means the measurement is unknown. It cannot clear an open incident.
    checks={}
    src=snap['sources']
    def record(key,severity,message,bad):
        checks[key]={'severity':severity,'message':message,'bad':bad}
    def source(key):
        return src.get(key,{}).get('data')
    def rule(key,sev,msg,source_name,predicate):
        d=source(source_name)
        record(key,sev,msg,None if d is None else predicate(d))
    for key in ('runtime','routes','product','operations','connections','capacity','schedules','backup'):
        record('source_'+key,'Coverage',key.capitalize()+' collector unavailable. Check the linked CLI and its access.',source(key) is None)
    record('website','Critical','Public homepage check failed. Check the production alias and Vercel.',source('site') is None)
    runtime = source('runtime') or {}
    health_message = ('Backend health checks returned errors. Inspect the response and stalled queues.'
                      if runtime.get('health_bad') else 'No backend health requests observed in 15 minutes. Inspect the uptime check.')
    rule('heartbeat','Coverage',health_message,'runtime',lambda d:(d['health_ok'] or 0)<1)
    rule('server_errors','Critical','Function errors exceed 5% with at least 3 failures and 20 requests in 15 minutes. Inspect deployment and affected routes.','runtime',lambda d:(d['requests'] or 0)>=20 and (d['errors'] or 0)>=3 and d['errors']/d['requests']>=.05)
    rule('latency','Warning','Function p95 exceeded 2 seconds across at least 20 requests. Check slow routes and database waits.','runtime',lambda d:(d['requests'] or 0)>=20 and (d['p95'] or 0)>2000)
    for k,label in [('deletion_ticks','deletion worker'),('deck_ticks','Deck recovery')]:
        rule(k,'Warning',f'No production {label} request returned 2xx in 15 minutes. Check the cron target and logs.','runtime',lambda d,k=k:(d[k] or 0)==0)
    for k,label,min_hits in [('vault','Vault cleanup',18),('recalls','recall worker',1)]:
        rule('cron_'+k,'Warning',f'Low successful {label} traffic over 26 hours. Verify cron runs and results in Vercel.','schedules',lambda d,k=k,n=min_hits:(d[k] or 0)<n)
    for k,message in [('stale_reads','Statement read older than five minutes'),('stale_green','Green Button job past expiry'),('stale_deck','Deck job older than 20 minutes'),('gmail_stuck','Gmail discovery stalled'),('deletion_attention','Account deletion requires review'),('email_stale','Welcome email waiting over 30 minutes')]:
        rule(k,'Critical' if k=='deletion_attention' else 'Warning',message+'. Open the operations queue and inspect the saved status.','operations',lambda d,k=k:d[k]>0)
    rule('welcome_fail','Warning','Welcome mail has failed or uncertain deliveries. Check Resend before retrying.','operations',lambda d:d['email_failed']>0)
    rule('push_failed','Warning','At least three failed push deliveries in 24 hours. Inspect delivery receipts.','operations',lambda d:d['notification_failures']>=3)
    for service in ('Statements','Green Button','Deck','AI requests'):
        def failures(d,service=service):
            r=next(r for r in d['journeys'] if r['service']==service)
            done=r['failed']+r['succeeded']
            return r['failed']>=3 and r['failed']/max(1,done)>=.20
        rule('fail_'+service,'Warning',service+' has at least 3 failures and 20% failed among terminal results in 24 hours.','operations',failures)
    def budget(d):
        a=d['ai']; b=d['ai_requests']
        if not a or not b:return None
        return not a['enabled'] or not b['enabled'] or a['daily']>=.8*a['daily_cap'] or a['monthly']>=.8*a['monthly_cap'] or b['used']>=.8*b['cap'] or datetime.fromisoformat(a['price_review']).timestamp()<=datetime.fromisoformat(snap['at']).timestamp()+7*86400
    rule('ai_capacity','Warning','AI admission disabled, pricing review due, or at least 80% of a global allowance reserved. Inspect budgets.','operations',budget)
    rule('db_pressure','Warning','Database connections at 80% or a lock wait exceeds 30 seconds. Inspect Supabase performance.','capacity',lambda d:d['lock_waits']>0 or d['clients']>=.8*d['connection_limit'])
    rule('backup_age','Critical','Latest backup is more than 26 hours old. Check the recovery workflow and artifact.','backup',lambda d:d['hours']>26)
    rule('backup_watch','Coverage','Backup watchdog status is more than two hours old. Verify its last run.','backup',lambda d:d['watch_age']>2)
    rule('activation','Review','Fewer than 20% of at least 20 mature signups saved a first record in one day. Inspect onboarding by release.','product',lambda d:d['activation_base']>=20 and d['activated']/d['activation_base']<.2)
    return checks


def transitions(checks,previous,at):
    state={};events=[]
    for k,c in checks.items():
        old=previous.get(k,{})
        failures,opened=old.get('failures',0),old.get('opened')
        bad=c['bad']
        if bad is not None:
            failures=min(failures+1,999) if bad else 0
            if bad and not opened and failures>=(1 if k in ('deletion_attention','backup_age') else 2):
                opened=at
                events.append({'at':at,'status':'Opened','key':k,**c})
            elif not bad and opened:
                opened=None
                events.append({'at':at,'status':'Recovered','key':k,**c})
        state[k]={'failures':failures,'opened':opened}
    return state,events
