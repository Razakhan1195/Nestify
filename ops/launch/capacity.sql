select now() as observed_at,pg_database_size(current_database()) as database_bytes,
  (select count(*) from pg_stat_activity where backend_type='client backend') as clients,
  current_setting('max_connections')::int as connection_limit,
  (select count(*) from pg_stat_activity where wait_event_type='Lock' and state='active' and query_start<now()-interval '30 seconds') as lock_waits,
  (select count(*) from pg_stat_activity where state='idle in transaction' and xact_start<now()-interval '5 minutes') as idle_transactions,
  (select count(*) from auth.audit_log_entries where created_at>=now()-interval '24 hours') as auth_audit_events,
  (select count(*) from auth.audit_log_entries where created_at>=now()-interval '24 hours' and payload->>'action'='login') as logins;
