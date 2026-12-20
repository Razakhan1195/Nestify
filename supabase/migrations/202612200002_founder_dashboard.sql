-- These are operator read models. Identity-bearing views are private to the database owner.
create schema if not exists rezlee_ops_private;
revoke all on schema rezlee_ops_private from public, anon, authenticated;
create table public.rezlee_store_acquisition_days (
 platform text not null check(platform in ('ios','android')),
 report_day date not null, acquisitions integer not null check(acquisitions>=0),
 observed_at timestamptz not null default now(), primary key(platform,report_day)
);
alter table public.rezlee_store_acquisition_days enable row level security;
revoke all on public.rezlee_store_acquisition_days from public,anon,authenticated;
grant select,insert,update on public.rezlee_store_acquisition_days to service_role;

create view rezlee_ops_private.provider_work as
select i.user_id, 'Deck'::text service, coalesce(r.name,'Unspecified provider') provider,
 'Sign-in'::text stage, i.created_at, coalesce(i.completed_at,i.created_at) changed_at,
 case when i.status='pending' and i.expires_at<=now() then 'expired' else i.status end outcome,
 null::integer retries, null::numeric seconds_to_bill
from public.deck_hosted_auth_intents i left join public.provider_registry r on r.id=i.registry_id
union all
select i.user_id,'Deck',coalesce(r.name,'Unspecified provider'),'Import',i.created_at,
 coalesce(i.finished_at,i.updated_at,i.created_at),i.status,greatest(0,i.run_attempt-1),
 case when first_bill.at>=coalesce(auth.created_at,i.created_at) then extract(epoch from first_bill.at-coalesce(auth.created_at,i.created_at)) end
from public.deck_telecom_imports i left join public.providers p on p.id=i.provider_id
left join public.provider_registry r on r.id=p.registry_provider_id
left join public.deck_hosted_auth_intents auth on auth.id=i.hosted_auth_id
left join lateral (select min(b.created_at) at from public.bills b where b.user_id=i.user_id
 and b.source='deck' and b.id::text in (select jsonb_array_elements_text(coalesce(to_jsonb(i.bill_ids),'[]'::jsonb)))
 and b.created_at>=i.created_at) first_bill on true
union all
select j.user_id,'Green Button',coalesce(nullif(left(j.stats#>>'{connection,expectedUtility}',90),''),'Unspecified utility'),
 case when j.stats ? 'connection' then 'Connection' else 'Sync' end,j.created_at,coalesce(j.finished_at,j.updated_at,j.created_at),
 case when j.stats->>'cancelledAt' is not null then 'cancelled'
 else coalesce(j.stats#>>'{connection,phase}',j.status) end,
 greatest(0,j.attempt_count-1),
 extract(epoch from green_bill.at-j.created_at)
from public.integration_sync_jobs j left join lateral (
 select min(b.created_at) at from public.bills b where b.user_id=j.user_id and b.source='ezgb'
 and b.provider_id::text in (select jsonb_array_elements_text(case when jsonb_typeof(j.stats#>'{connection,providerIds}')='array'
 then j.stats#>'{connection,providerIds}' else '[]'::jsonb end))
 and b.created_at between j.created_at and coalesce(j.finished_at,j.updated_at)
) green_bill on true where j.adapter='ezgb' and coalesce(j.stats#>>'{connection,checkOnly}','false')<>'true';

create view rezlee_ops_private.blockers as
with recent as (
 select distinct on (user_id,service,provider) * from rezlee_ops_private.provider_work
 where created_at>=now()-interval '7 days'
 order by user_id,service,provider,created_at desc,changed_at desc,stage
)
select *,case when outcome in ('failed','import_failed') then 'Customer failure' else 'Customer action' end kind
from recent where outcome in ('failed','import_failed','verification','requires_user_action','different_utility');

-- Supabase manages the auth schema independently of application migrations.
create function rezlee_ops_private.signup_source()
returns table(id uuid,email text,created_at timestamptz,email_confirmed_at timestamptz,last_sign_in_at timestamptz)
language plpgsql stable security invoker set search_path='' as $$
begin
 return query select u.id,u.email::text,u.created_at,u.email_confirmed_at,u.last_sign_in_at from auth.users u
 where u.deleted_at is null and not coalesce(u.is_anonymous,false);
end $$;
create view rezlee_ops_private.account_facts as
with records as (
 select user_id,created_at,'Bill' feature,source in ('deck','ezgb','deck_v2') imported from public.bills
 union all select user_id,created_at,'Vault',false from public.documents
 union all select user_id,created_at,'Care',false from public.maintenance_tasks
 union all select user_id,created_at,'Inventory',false from public.inventory_items
 union all select user_id,created_at,'Repair',false from public.repair_issues
 union all select created_by,created_at,'Shared expense',false from public.shared_expense_entries where not voided
 union all select created_by,created_at,'Group expense',false from public.expense_group_entries where not voided
)
select u.id,u.email,u.created_at as signed_at,u.email_confirmed_at as confirmed_at,
 (select min(h.created_at) from public.homes h where h.user_id=u.id) home_at,
 (select min(r.created_at) from records r where r.user_id=u.id and r.created_at>=u.created_at) value_at,
 (select r.feature from records r where r.user_id=u.id and r.created_at>=u.created_at order by r.created_at,r.feature limit 1) first_action,
 (select min(r.created_at) from records r where r.user_id=u.id and r.imported and r.created_at>=u.created_at) import_at,
 greatest(u.last_sign_in_at,(select max(r.created_at) from records r where r.user_id=u.id),
 (select max(j.created_at) from public.rezlee_monitor_journeys j where j.account_id=u.id)) last_activity,
 exists(select 1 from public.rezlee_membership_test_accounts t where t.user_id=u.id) is_test
from rezlee_ops_private.signup_source() u;

create function public.rezlee_founder_dashboard(p_range text,p_launch date,p_include boolean,p_staff uuid[],p_filter text,
 p_page int,p_size int,p_account uuid default null,p_provider text default null)
returns jsonb language sql stable security definer set search_path='' set statement_timeout='10s' as $$
with clock as (select (now() at time zone 'America/Toronto')::date today), dates as (
 select case p_range when 'today' then today when 'yesterday' then today-1 when '7d' then today-6
 when '30d' then today-29 else p_launch end d1,case when p_range='yesterday' then today-1 else today end d2 from clock
), bounds as (select *,d1::timestamp at time zone 'America/Toronto' lo,(d2+1)::timestamp at time zone 'America/Toronto' hi from dates),
eligible as materialized (select f.* from rezlee_ops_private.account_facts f where p_include or
 (not f.is_test and not (f.id=any(coalesce(p_staff,'{}'::uuid[]))))),
facts as materialized (select e.*, signed_at>=lo and signed_at<hi cohort, signed_at<=now()-interval '24 hours' mature,
 value_at<signed_at+interval '24 hours' fast, import_at>=lo and import_at<hi imported from eligible e cross join bounds),
blocked as materialized (select b.* from rezlee_ops_private.blockers b join eligible e on e.id=b.user_id),
filtered as (select f.*, (select string_agg(b.provider||' · '||b.outcome,', ' order by b.provider) from blocked b where b.user_id=f.id) blocker
 from facts f where case when p_account is not null then f.id=p_account
 when split_part(p_filter,':',1)='blocked' then exists(select from blocked b where b.user_id=f.id and (p_filter='blocked' or b.outcome=split_part(p_filter,':',2)) and (p_provider is null or b.service||'/'||b.provider=p_provider))
 when p_filter='imported' then f.imported
 else f.cohort and case p_filter when 'nohome' then f.home_at is null when 'unverified' then f.confirmed_at is null
 when 'confirmed-nohome' then f.confirmed_at is not null and f.home_at is null
 when 'novalue' then f.confirmed_at is not null and f.home_at is not null and f.value_at is null
 when 'activated' then f.mature and f.fast else true end end),
listed as (select id,email,signed_at,confirmed_at,home_at,value_at,first_action,import_at,last_activity,blocker
 from filtered order by signed_at desc,id limit least(51,greatest(1,p_size)) offset greatest(0,least(10000,p_page))*50),
providers as (select b.service,b.provider,b.kind,b.outcome,count(distinct b.user_id) accounts,min(b.changed_at) since from blocked b group by 1,2,3,4),
provider_totals as (select b.service,b.provider,count(distinct b.user_id) accounts from blocked b group by 1,2),
store as (select s.platform,max(s.report_day) report_day,count(*) filter(where report_day between d1 and d2) days,
 sum(s.acquisitions) filter(where report_day between d1 and d2) total,
 max(s.report_day) filter(where report_day between d1 and d2) last_in_range
 from public.rezlee_store_acquisition_days s cross join bounds group by s.platform),
work as (select w.* from rezlee_ops_private.provider_work w join eligible e on w.user_id=e.id cross join bounds where w.created_at>=lo and w.created_at<hi),
breakdown as (select service,provider,stage,outcome,count(*) attempts,count(distinct user_id) accounts,sum(retries) retries,
 round((percentile_cont(.5) within group(order by seconds_to_bill))::numeric) median_seconds from work group by 1,2,3,4),
incidents as (select distinct on (signal) signal,transition,message,created_at from public.rezlee_monitor_mail
 where transition in ('Opened','Recovered') and signal<>'Launch delivery drill' order by signal,created_at desc),
ai as (select j.journey feature,count(*) requests,count(*) filter(where http_status between 200 and 299) succeeded,
 count(*) filter(where http_status>=400) failed,count(*) filter(where http_status=429) limited,
 round((percentile_cont(.95) within group(order by elapsed_ms))::numeric) p95_ms
 from public.rezlee_monitor_journeys j join eligible e on e.id=j.account_id cross join bounds where j.journey like 'AI %' and j.created_at>=lo and j.created_at<hi group by 1),
trend as (select day::date as day,count(f.id) accounts from bounds cross join lateral generate_series(greatest(d1,d2-13)::timestamp,d2::timestamp,interval '1 day') day
 left join facts f on (f.signed_at at time zone 'America/Toronto')::date=day::date group by 1)
select jsonb_build_object('at',now(),'start',d1,'end',d2,'days',d2-d1+1,
 'counts',(select jsonb_build_object('signups',count(*) filter(where cohort),'confirmed',count(*) filter(where cohort and confirmed_at is not null),
 'home',count(*) filter(where cohort and confirmed_at is not null and home_at is not null),
 'value',count(*) filter(where cohort and confirmed_at is not null and home_at is not null and value_at is not null),
 'base',count(*) filter(where cohort and mature),'activated',count(*) filter(where cohort and mature and fast),'imported',count(*) filter(where imported)) from facts),
 'accounts',(select jsonb_agg(to_jsonb(l) order by signed_at desc,id) from listed l),'matches',(select count(*) from filtered),
 'providers',(select jsonb_agg(to_jsonb(p) order by accounts desc,service,provider) from provider_totals p),
 'blockers',(select jsonb_agg(to_jsonb(p) order by accounts desc) from providers p),
 'incidents',(select jsonb_agg(to_jsonb(i) order by created_at desc) from incidents i where transition='Opened'),
 'store',(select jsonb_agg(to_jsonb(s)) from store s),'work',(select jsonb_agg(to_jsonb(w) order by service,provider,stage,outcome) from breakdown w),
 'ai',(select jsonb_agg(to_jsonb(a)) from ai a),'trend',(select jsonb_agg(to_jsonb(t) order by day) from trend t))
from bounds
$$;
revoke all on function public.rezlee_founder_dashboard(text,date,boolean,uuid[],text,int,int,uuid,text) from public,anon,authenticated;
grant execute on function public.rezlee_founder_dashboard(text,date,boolean,uuid[],text,int,int,uuid,text) to service_role;
create function public.rezlee_founder_lookup(p_query text) returns uuid language plpgsql stable security definer set search_path='' as $$
begin
 return (select id from auth.users where deleted_at is null and not coalesce(is_anonymous,false)
 and (lower(email)=lower(trim(p_query)) or id::text=lower(trim(p_query))) limit 1);
end $$;
revoke all on function public.rezlee_founder_lookup(text) from public,anon,authenticated;
grant execute on function public.rezlee_founder_lookup(text) to service_role;
notify pgrst,'reload schema';
create table public.rezlee_founder_access (
 id bigint generated always as identity primary key, at timestamptz not null default now(),
 operator_id uuid not null, scope text not null check(scope in ('overview','accounts','account','search','store-import','growth','connections','reliability')),
 subject_id uuid
);
alter table public.rezlee_founder_access enable row level security;
revoke all on public.rezlee_founder_access from public,anon,authenticated;
grant insert on public.rezlee_founder_access to service_role;
create table public.rezlee_hosted_sampler (
 singleton boolean primary key default true check(singleton),
 observed_at timestamptz not null,sources jsonb not null,state jsonb not null
);
alter table public.rezlee_hosted_sampler enable row level security;
revoke all on public.rezlee_hosted_sampler from public,anon,authenticated;
grant select,insert,update on public.rezlee_hosted_sampler to service_role;
create table public.rezlee_backup_evidence (
 singleton boolean primary key default true check(singleton),
 checked_at timestamptz not null, backup_at timestamptz not null
);
alter table public.rezlee_backup_evidence enable row level security;
revoke all on public.rezlee_backup_evidence from public,anon,authenticated;
grant select on public.rezlee_backup_evidence to service_role;
create function public.rezlee_founder_publish(p_previous timestamptz,p_at timestamptz,p_sources jsonb,p_state jsonb,p_html text,p_events jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('rezlee hosted sampling'));
 if (select observed_at from public.rezlee_hosted_sampler where singleton) is distinct from p_previous then return false; end if;
 insert into public.rezlee_hosted_sampler values(true,p_at,p_sources,p_state) on conflict(singleton) do update set
 observed_at=excluded.observed_at,sources=excluded.sources,state=excluded.state;
 perform public.rezlee_monitor_publish(p_at,p_html,p_events);
 return true;
end $$;
revoke all on function public.rezlee_founder_publish(timestamptz,timestamptz,jsonb,jsonb,text,jsonb) from public,anon,authenticated;
grant execute on function public.rezlee_founder_publish(timestamptz,timestamptz,jsonb,jsonb,text,jsonb) to service_role;
notify pgrst,'reload schema';
create table public.rezlee_observer_inputs (
 source text primary key check(source in ('runtime','routes','schedules')),
 observed_at timestamptz not null, metrics jsonb not null
);
alter table public.rezlee_observer_inputs enable row level security;
revoke all on public.rezlee_observer_inputs from public,anon,authenticated;
grant select on public.rezlee_observer_inputs to service_role;
