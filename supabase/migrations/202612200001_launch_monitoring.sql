create table public.rezlee_monitor_journeys (
  id uuid primary key default gen_random_uuid(),created_at timestamptz not null default now(),
  account_id uuid not null references auth.users(id) on delete cascade,
  journey text not null check(journey in ('AI scan','AI assistant','AI quote','AI repair photo','AI statement read','Deck hosted auth','Green Button authorization','Green Button sync')),
  http_status integer not null check(http_status between 100 and 599),elapsed_ms integer not null check(elapsed_ms between 0 and 600000)
);
create index rezlee_monitor_journeys_by_time on public.rezlee_monitor_journeys(created_at desc);
create index rezlee_monitor_journeys_by_account on public.rezlee_monitor_journeys(account_id,created_at desc);
alter table public.rezlee_monitor_journeys enable row level security;
revoke all on public.rezlee_monitor_journeys from public,anon,authenticated;
grant select,insert,delete on public.rezlee_monitor_journeys to service_role;
-- Production monitoring is additive. Customer-facing roles have no access.
create table public.rezlee_monitor_vendor_hours (
  hour timestamptz not null, vendor text not null, outcome text not null,
  requests bigint not null, total_ms bigint not null, max_ms integer not null,
  primary key(hour,vendor,outcome)
);
alter table public.rezlee_monitor_vendor_hours enable row level security;
revoke all on public.rezlee_monitor_vendor_hours from public,anon,authenticated;
grant select,insert,update,delete on public.rezlee_monitor_vendor_hours to service_role;
create function public.rezlee_monitor_vendor(p_vendor text,p_outcome text,p_ms integer) returns void
language sql security invoker set search_path='' as $$
  insert into public.rezlee_monitor_vendor_hours as h values(date_trunc('hour',now()),p_vendor,p_outcome,1,p_ms,p_ms)
  on conflict(hour,vendor,outcome) do update set requests=h.requests+1,total_ms=h.total_ms+excluded.total_ms,max_ms=greatest(h.max_ms,excluded.max_ms);
$$;
revoke all on function public.rezlee_monitor_vendor(text,text,integer) from public,anon,authenticated;
grant execute on function public.rezlee_monitor_vendor(text,text,integer) to service_role;
alter table public.rezlee_monitor_vendor_hours add check(vendor in ('Deck','Green Button','OpenAI','AI Gateway')),
add check(outcome in ('network','rate_limited','authorization','upstream_5xx','other_4xx','success','other')),add check(max_ms between 0 and 600000);

create table public.rezlee_monitor_report (
  singleton boolean primary key default true check(singleton),observed_at timestamptz not null,
  html text not null check(octet_length(html)<500000)
);
create table public.rezlee_monitor_mail (
  id uuid primary key default gen_random_uuid(),created_at timestamptz not null default now(),
  signal text not null check(length(signal) between 1 and 120),transition text not null check(transition in ('Opened','Recovered','Drill')),
  message text not null check(length(message) between 1 and 350),delivered_at timestamptz,provider_id text,
  unique(signal,transition,created_at)
);
create table public.rezlee_monitor_state (
  signal text primary key, failures integer not null,opened boolean not null, checked_at timestamptz not null
);
alter table public.rezlee_monitor_report enable row level security;
alter table public.rezlee_monitor_mail enable row level security;
alter table public.rezlee_monitor_state enable row level security;
revoke all on public.rezlee_monitor_report,public.rezlee_monitor_mail,public.rezlee_monitor_state from public,anon,authenticated;
grant select,insert,update,delete on public.rezlee_monitor_report,public.rezlee_monitor_mail,public.rezlee_monitor_state to service_role;

-- External sampler writes one timestamped snapshot. Retries do not duplicate messages.
create function public.rezlee_monitor_publish(p_at timestamptz,p_html text,p_events jsonb) returns void
language plpgsql security invoker set search_path='' as $$
begin
  insert into public.rezlee_monitor_report values(true,p_at,p_html) on conflict(singleton) do update
  set observed_at=excluded.observed_at,html=excluded.html where excluded.observed_at>rezlee_monitor_report.observed_at;
  insert into public.rezlee_monitor_mail(created_at,signal,transition,message)
  select (e->>'at')::timestamptz,e->>'key',e->>'status',e->>'message' from jsonb_array_elements(p_events) e on conflict do nothing;
end $$;
revoke all on function public.rezlee_monitor_publish(timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.rezlee_monitor_publish(timestamptz,text,jsonb) to service_role;

create function public.rezlee_monitor_signal(p_signal text,p_bad boolean,p_message text,p_limit integer) returns void
language plpgsql security invoker set search_path='' as $$
declare prev public.rezlee_monitor_state; n integer; new_open boolean;
begin
  perform pg_advisory_xact_lock(hashtext('rezlee-monitor:'||p_signal));
  select * into prev from public.rezlee_monitor_state where signal=p_signal;
  if prev.checked_at>now()-interval '3 minutes' then return; end if;
  n=case when p_bad then least(coalesce(prev.failures,0)+1,1000) else 0 end;
  new_open=p_bad and (coalesce(prev.opened,false) or n>=p_limit);
  insert into public.rezlee_monitor_state values(p_signal,n,new_open,now()) on conflict(signal)
    do update set failures=excluded.failures,opened=excluded.opened,checked_at=excluded.checked_at;
  if new_open is distinct from coalesce(prev.opened,false) then
    insert into public.rezlee_monitor_mail(signal,transition,message) values(p_signal,case when new_open then 'Opened' else 'Recovered' end,p_message);
  end if;
end $$;
revoke all on function public.rezlee_monitor_signal(text,boolean,text,integer) from public,anon,authenticated;
grant execute on function public.rezlee_monitor_signal(text,boolean,text,integer) to service_role;

create function public.rezlee_monitor_product() returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='8s' as $monitor$
begin return (select to_jsonb(t) from (
-- Only aggregate values leave Postgres. Horizons are rolling unless labelled otherwise.
with eligible as materialized (
  select u.id, u.created_at, u.email_confirmed_at from auth.users u
  where u.deleted_at is null and not coalesce(u.is_anonymous,false)
    and not exists (select 1 from public.rezlee_membership_test_accounts t where t.user_id=u.id)
), records as materialized (
  select user_id,created_at,'Bill' feature from public.bills where created_at>=now()-interval '31 days'
  union all select user_id,created_at,'Vault file' from public.documents where created_at>=now()-interval '31 days'
  union all select user_id,created_at,'Care task' from public.maintenance_tasks where created_at>=now()-interval '31 days'
  union all select user_id,created_at,'Inventory' from public.inventory_items where created_at>=now()-interval '31 days'
  union all select user_id,created_at,'Repair' from public.repair_issues where created_at>=now()-interval '31 days'
  union all select created_by,created_at,'Shared expense' from public.shared_expense_entries where created_at>=now()-interval '31 days' and not voided
  union all select created_by,created_at,'Group expense' from public.expense_group_entries where created_at>=now()-interval '31 days' and not voided
), activity as materialized (
  select r.* from records r join eligible u on u.id=r.user_id
), cohort as (
  select u.*, a.first_value, a.d7, a.d1 from eligible u
  left join lateral (
    select min(created_at) as first_value,
      bool_or(created_at>=u.created_at+interval '7 days' and created_at<u.created_at+interval '8 days') as d7,
      bool_or(created_at>=u.created_at+interval '1 day' and created_at<u.created_at+interval '2 days') as d1
    from activity where user_id=u.id and created_at>=u.created_at
  ) a on true where u.created_at>=now()-interval '30 days'
), days as (
  select ((now() at time zone 'America/Toronto')::date-i)::date as day from generate_series(0,13) i
), current_store as (
  select e.user_id,s.billing from public.rezlee_entitlements e join eligible u on u.id=e.user_id
  left join public.rezlee_store_sync s using(user_id)
  where e.source='store' and e.expires_at>now()
), features as (
  select unnest(array['Bill','Vault file','Care task','Inventory','Repair','Shared expense','Group expense']) feature
)
select now() as observed_at,
  (select count(*) from eligible) accounts,
  (select count(*) from eligible where created_at>=now()-interval '24 hours') signups_24h,
  (select count(*) from cohort) signups_30d,
  (select count(*) from cohort where email_confirmed_at is not null) confirmed_30d,
  (select count(*) from cohort c where exists(select from public.homes h where h.user_id=c.id)) home_30d,
  (select count(*) from cohort where now()>=created_at+interval '1 day') activation_base,
  (select count(*) from cohort where now()>=created_at+interval '1 day' and first_value<created_at+interval '1 day') activated,
  (select round((percentile_cont(.5) within group(order by extract(epoch from first_value-created_at)/60))::numeric,1)
    from cohort where now()>=created_at+interval '1 day' and first_value<created_at+interval '1 day') first_value_minutes,
  (select count(*) from cohort where now()>=created_at+interval '2 days') d1_base,
  (select count(*) from cohort where now()>=created_at+interval '2 days' and d1) d1,
  (select count(*) from cohort where now()>=created_at+interval '8 days') d7_base,
  (select count(*) from cohort where now()>=created_at+interval '8 days' and d7) d7,
  (select count(*) from current_store where billing->>'environment'='production' and billing->>'status'='trial') trials,
  (select count(*) from current_store where billing->>'environment'='production' and billing->>'status'='active') paid,
  (select count(*) from current_store where billing->>'environment'='production' and billing->>'status'='grace') grace,
  (select count(*) from current_store where billing is null or (billing->>'environment') is null) unknown_store,
  (select count(distinct e.user_id) from public.rezlee_entitlements e join eligible u on u.id=e.user_id
    where source='founder' and (expires_at is null or expires_at>now())) founders,
  (select count(*) from public.rezlee_waitlist where unsubscribed_at is null) waitlist,
  (select count(*) from public.rezlee_waitlist_redemptions r join eligible u on u.id=r.user_id) redeemed,
  (select jsonb_agg(jsonb_build_object('day',day,'signups',(select count(*) from eligible u where (u.created_at at time zone 'America/Toronto')::date=day),
    'users',(select count(distinct user_id) from activity where (created_at at time zone 'America/Toronto')::date=day)) order by day) from days) trend,
  (select jsonb_agg(jsonb_build_object('feature',f.feature,'records',x.records,'users',x.users) order by f.feature)
    from features f cross join lateral (select count(*) records,count(distinct user_id) users from activity a
    where a.feature=f.feature and a.created_at>=now()-interval '7 days') x) adoption
) t); end;
$monitor$;
revoke all on function public.rezlee_monitor_product() from public,anon,authenticated;
grant execute on function public.rezlee_monitor_product() to service_role;

create function public.rezlee_monitor_operations() returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='8s' as $monitor$
begin return (select to_jsonb(t) from (
with work as (
  select 'Statements' service,status,created_at,finished_at from public.statement_read_attempts
  union all select 'Green Button',status,created_at,finished_at from public.integration_sync_jobs where stats->>'cancelledAt' is null
  union all select 'Deck',status,created_at,finished_at from public.provider_sync_runs
  union all select 'AI requests',status,created_at,updated_at from public.ai_usage_events
), services as (select unnest(array['Statements','Green Button','Deck','AI requests']) as service),
runs as (
  select s.service,count(w.status) attempts,
    count(*) filter(where w.status in ('complete','completed','succeeded','success')) succeeded,
    count(*) filter(where w.status in ('failed','error','needs_attention')) failed,
    count(*) filter(where w.status in ('partial','waiting','requires_user_action','blocked')) attention,
    round((percentile_cont(.95) within group(order by extract(epoch from finished_at-created_at))
      filter(where w.status in ('complete','completed','succeeded','success') and finished_at>=created_at))::numeric,1) p95_s
  from services s left join work w on w.service=s.service and w.created_at>=now()-interval '24 hours' group by s.service
)
select now() observed_at,
  (select jsonb_agg(to_jsonb(r) order by r.service) from runs r) journeys,
  (select count(*) from public.statement_read_attempts where status in ('queued','running') and created_at<now()-interval '5 minutes') stale_reads,
  (select count(*) from public.integration_sync_jobs where status in ('queued','running') and stats->>'cancelledAt' is null and expires_at<now()) stale_green,
  (select count(*) from public.provider_sync_runs where status in ('queued','started','running','syncing','verifying','submitting_interaction') and created_at<now()-interval '20 minutes') stale_deck,
  (select count(*) from public.account_deletion_jobs where status='needs_attention' or (status in ('queued','running') and created_at<now()-interval '30 minutes') or (status='retry' and next_attempt_at<now()-interval '5 minutes')) deletion_attention,
  (select count(*) from public.gmail_memory_links where status='active' and work->>'phase' is distinct from 'complete' and updated_at<now()-interval '5 minutes' and (lease_until is null or lease_until<=now())) gmail_stuck,
  (select count(*) from public.gmail_memory_links where status='reconnect') gmail_reconnect,
  (select count(*) from public.welcome_email_deliveries where status='accepted' and updated_at>=now()-interval '24 hours') email_accepted,
  (select count(*) from public.welcome_email_deliveries where status in ('failed','uncertain') and updated_at>=now()-interval '24 hours') email_failed,
  (select count(*) from public.welcome_email_deliveries where status in ('pending','sending','retry') and created_at<now()-interval '30 minutes') email_stale,
  (select count(*) from public.rezlee_support_cases where status<>'resolved') open_support,
  (select count(*) from public.customer_feedback where kind='problem' and status='new') new_problems,
  (select count(*) from public.notifications where delivery_status='failed' and updated_at>=now()-interval '24 hours') notification_failures,
  (select jsonb_build_object('enabled',c.enabled,'price_review',c.price_review_before,'daily_cap',c.daily_usd_cents,'monthly_cap',c.monthly_usd_cents,
    'daily',coalesce((select reserved_usd_cents from public.rezlee_ai_spend_windows where kind='day' and scope='all' and starts_on=(now() at time zone 'UTC')::date),0),
    'monthly',coalesce((select reserved_usd_cents from public.rezlee_ai_spend_windows where kind='month' and scope='all' and starts_on=date_trunc('month',now() at time zone 'UTC')::date),0)) from public.rezlee_ai_spend_config c where singleton) ai,
  (select jsonb_build_object('enabled',c.enabled,'cap',c.daily_requests,'used',coalesce((select requests from public.rezlee_ai_budget_windows where kind='day' and starts_on=(now() at time zone 'UTC')::date),0)) from public.rezlee_ai_budget_config c where singleton) ai_requests
) t); end;
$monitor$;
revoke all on function public.rezlee_monitor_operations() from public,anon,authenticated;
grant execute on function public.rezlee_monitor_operations() to service_role;

create function public.rezlee_monitor_connections() returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='8s' as $monitor$
begin return (select to_jsonb(t) from (
-- Only catalogue names or allowlisted utility names are shown. No customer-entered provider labels.
with deck as (
  select 'Deck sign-in' as stage, coalesce(r.name,'Other provider') as provider,
    case when i.status='pending' and i.expires_at<=now() then 'expired' else i.status end as outcome,
    i.user_id, i.created_at from public.deck_hosted_auth_intents i left join public.provider_registry r on r.id=i.registry_id
  union all select 'Deck import',coalesce(r.name,'Other provider'),i.status,i.user_id,i.created_at
    from public.deck_telecom_imports i left join public.providers p on p.id=i.provider_id left join public.provider_registry r on r.id=p.registry_provider_id
), green as (
  select 'Green Button job' as stage,coalesce(j.stats#>>'{connection,expectedUtility}','All utilities') as provider,
    case when j.stats->>'cancelledAt' is not null then 'cancelled' else coalesce(j.stats#>>'{connection,phase}',j.status) end as outcome,
    j.user_id,j.created_at from public.integration_sync_jobs j where j.adapter='ezgb'
), combined as (
  select * from deck union all select * from green
), groups as (
  select stage,left(provider,90) as provider,outcome,count(*) as attempts,count(distinct user_id) as accounts,max(created_at) as latest
  from combined where created_at>=now()-interval '30 days' group by 1,2,3
), stock as (
  select adapter,status,count(*) as links,count(distinct user_id) as accounts from public.provider_integrations
  where adapter in ('ezgb','deck') group by 1,2
), ai_usage as (
  select case when feature in ('assistant','document','repair','quote','maintenance','gmail','scan','statement-reading') then feature else 'other' end as feature,
    case when status in ('started','succeeded','failed','aborted') then status else 'other' end as outcome,count(*) as requests,
    count(distinct user_id) as accounts,sum(total_tokens) as recorded_tokens from public.ai_usage_events
    where created_at>=now()-interval '7 days' group by 1,2
), spend as (
  select scope as feature,attempts as admissions,reserved_usd_cents as reserved_cents from public.rezlee_ai_spend_windows
   where kind='day' and starts_on=(now() at time zone 'UTC')::date and scope<>'all'
), webhooks as (
  select 'Deck' as service,status,count(*) as events from public.deck_events where created_at>=now()-interval '24 hours' group by status
  union all select 'Green Button',status,count(*) from public.integration_events where adapter='ezgb' and created_at>=now()-interval '24 hours' group by status
), recent as (
 select stage,left(provider,90) as provider,outcome,created_at
 from combined where created_at>=now()-interval '30 days' order by created_at desc limit 40
)
select now() observed_at,
  coalesce((select jsonb_agg(to_jsonb(g) order by latest desc) from groups g),'[]') as setups,
  coalesce((select jsonb_agg(to_jsonb(s) order by adapter,status) from stock s),'[]') as connected,
  coalesce((select jsonb_agg(to_jsonb(a) order by feature,outcome) from ai_usage a),'[]') as ai_features,
  coalesce((select jsonb_agg(to_jsonb(s) order by feature) from spend s),'[]') as admissions,
  coalesce((select jsonb_agg(to_jsonb(w) order by service,status) from webhooks w),'[]') as webhooks,
  coalesce((select jsonb_agg(to_jsonb(r) order by created_at desc) from recent r),'[]') as recent,
  (select count(*) from public.integration_quarantine where adapter='ezgb' and resolved_at is null) as quarantine,
  coalesce((select jsonb_agg(to_jsonb(v) order by vendor,outcome) from (
     select vendor,outcome,sum(requests) as requests,round(sum(total_ms)/nullif(sum(requests),0)) as avg_ms,max(max_ms) as max_ms
     from public.rezlee_monitor_vendor_hours where hour>=date_trunc('hour',now())-interval '23 hours' group by vendor,outcome) v),'[]') as vendor_calls
) t); end;
$monitor$;
revoke all on function public.rezlee_monitor_connections() from public,anon,authenticated;
grant execute on function public.rezlee_monitor_connections() to service_role;

create function public.rezlee_monitor_capacity() returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='8s' as $monitor$
begin return (select to_jsonb(t) from (
select now() as observed_at,pg_database_size(current_database()) as database_bytes,
  (select count(*) from pg_stat_activity where backend_type='client backend') as clients,
  current_setting('max_connections')::int as connection_limit,
  (select count(*) from pg_stat_activity where wait_event_type='Lock' and state='active' and query_start<now()-interval '30 seconds') as lock_waits,
  (select count(*) from pg_stat_activity where state='idle in transaction' and xact_start<now()-interval '5 minutes') as idle_transactions,
  (select count(*) from auth.audit_log_entries where created_at>=now()-interval '24 hours') as auth_audit_events,
  (select count(*) from auth.audit_log_entries where created_at>=now()-interval '24 hours' and payload->>'action'='login') as logins
) t); end;
$monitor$;
revoke all on function public.rezlee_monitor_capacity() from public,anon,authenticated;
grant execute on function public.rezlee_monitor_capacity() to service_role;
-- Trigger delivery independently of the operator workstation.
create function public.rezlee_monitor_tick() returns void language plpgsql security invoker set search_path='' as $$
declare rec record; old_report boolean; ops jsonb; ai jsonb;
begin
 select not exists(select 1 from public.rezlee_monitor_report where observed_at>now()-interval '40 minutes') into old_report;
 perform public.rezlee_monitor_signal('external-sampler',old_report,'Operator telemetry is older than 40 minutes. Inspect the sampler host and credentials.',2);
 ops=public.rezlee_monitor_operations();
 for rec in select * from (values ('stale_reads','Statement reading'),('stale_green','Green Button imports'),('stale_deck','Deck imports'),('gmail_stuck','Gmail discovery'),('deletion_attention','Account deletion'),('email_stale','Welcome email delivery')) x(key,label) loop
   perform public.rezlee_monitor_signal('queue-'||rec.key,(ops->>rec.key)::int>0,rec.label||' has overdue work. Open the operations queue.',case when rec.key='deletion_attention' then 1 else 2 end);
 end loop;
 for rec in select * from jsonb_to_recordset(ops->'journeys') as x(service text,failed integer,succeeded integer) loop
   perform public.rezlee_monitor_signal('jobs-'||rec.service,rec.failed>=3 and rec.failed>=0.2*(rec.failed+rec.succeeded),rec.service||' has repeated failed jobs. Review the last 24 hours in the launch monitor.',2);
 end loop;
 ai=ops->'ai';
 if jsonb_typeof(ai)='object' then
   perform public.rezlee_monitor_signal('ai-allowance',not (ai->>'enabled')::boolean or (ai->>'daily')::numeric>=0.8*(ai->>'daily_cap')::numeric or (ai->>'monthly')::numeric>=0.8*(ai->>'monthly_cap')::numeric,'The AI spending guard is disabled or at least 80% reserved. Inspect the daily and monthly allowances.',2);
 end if;
 for rec in select v.vendor, coalesce(sum(h.requests) filter(where h.outcome in ('upstream_5xx','network','authorization','rate_limited')),0) failures,
            coalesce(sum(h.requests),0) total from (values('Deck'),('Green Button'),('OpenAI'),('AI Gateway')) v(vendor)
            left join public.rezlee_monitor_vendor_hours h on h.vendor=v.vendor and h.hour>=date_trunc('hour',now())
            group by v.vendor loop
   perform public.rezlee_monitor_signal('vendor-'||rec.vendor,rec.failures>=3 and rec.failures>=0.2*rec.total,
     rec.vendor||' has at least three upstream failures and a 20% failure share in this UTC hour. Inspect the Connections dashboard.',1);
 end loop;
 delete from public.rezlee_monitor_journeys where created_at<now()-interval '30 days';
 delete from public.rezlee_monitor_vendor_hours where hour<now()-interval '90 days';
 delete from public.rezlee_monitor_mail where delivered_at<now()-interval '90 days';
end $$;
revoke all on function public.rezlee_monitor_tick() from public,anon,authenticated;
grant execute on function public.rezlee_monitor_tick() to service_role;
notify pgrst,'reload schema';

-- Operator-only drilldown; the aggregate report, notifications and vendor counters never carry these references.
create function public.rezlee_monitor_activity(p_account uuid default null,p_page integer default 0) returns jsonb
language sql stable security definer set search_path='' set statement_timeout='8s' as $$
with records as (
  select 'Deck sign-in' as service,i.id,i.user_id,i.created_at, r.name as provider,
    case when i.status='pending' and i.expires_at<=now() then 'expired' else i.status end as outcome
    from public.deck_hosted_auth_intents i left join public.provider_registry r on r.id=i.registry_id
    where (p_account is null or i.user_id=p_account) and i.created_at>=now()-interval '30 days'
  union all select 'Deck import',i.id,i.user_id,i.created_at,r.name,i.status from public.deck_telecom_imports i
    left join public.providers p on p.id=i.provider_id left join public.provider_registry r on r.id=p.registry_provider_id
    where (p_account is null or i.user_id=p_account) and i.created_at>=now()-interval '30 days'
  union all select 'Deck sync',i.id,i.user_id,i.created_at,r.name,i.status from public.provider_sync_runs i
    left join public.providers p on p.id=i.provider_id left join public.provider_registry r on r.id=p.registry_provider_id
    where (p_account is null or i.user_id=p_account) and i.created_at>=now()-interval '30 days'
  union all select 'Green Button',id,user_id,created_at,left(stats#>>'{connection,expectedUtility}',90),
    case when stats->>'cancelledAt' is not null then 'cancelled' else coalesce(stats#>>'{connection,phase}',status) end
    from public.integration_sync_jobs where adapter='ezgb' and (p_account is null or user_id=p_account) and created_at>=now()-interval '30 days'
  union all select 'AI application request',id,user_id,created_at,
    case when feature in ('assistant','document','repair','quote','maintenance','gmail','scan','statement-reading') then feature else 'other' end,
    case when status in ('started','succeeded','failed','aborted') then status else 'other' end
    from public.ai_usage_events where (p_account is null or user_id=p_account) and created_at>=now()-interval '30 days'
  union all select 'App request',id,account_id,created_at,journey,'HTTP '||http_status from public.rezlee_monitor_journeys
    where (p_account is null or account_id=p_account) and created_at>=now()-interval '30 days'
), page as (select * from records order by created_at desc,service,id limit 51 offset least(greatest(p_page,0),10000)*50)
select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,service,id),'[]') from page;
$$;
revoke all on function public.rezlee_monitor_activity(uuid,integer) from public,anon,authenticated;
grant execute on function public.rezlee_monitor_activity(uuid,integer) to service_role;
notify pgrst,'reload schema';
