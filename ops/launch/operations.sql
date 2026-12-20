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
  (select jsonb_build_object('enabled',c.enabled,'cap',c.daily_requests,'used',coalesce((select requests from public.rezlee_ai_budget_windows where kind='day' and starts_on=(now() at time zone 'UTC')::date),0)) from public.rezlee_ai_budget_config c where singleton) ai_requests;
