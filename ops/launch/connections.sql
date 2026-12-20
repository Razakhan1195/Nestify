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
     from public.rezlee_monitor_vendor_hours where hour>=date_trunc('hour',now())-interval '23 hours' group by vendor,outcome) v),'[]') as vendor_calls;
