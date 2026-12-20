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
    where a.feature=f.feature and a.created_at>=now()-interval '7 days') x) adoption;
