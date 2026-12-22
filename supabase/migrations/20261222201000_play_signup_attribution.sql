-- This is self-reported campaign provenance, never proof of purchase or entitlement.
create table public.rezlee_play_signups_v1 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  campaign text not null check (campaign in ('ca_bills_android','ca_bills_ios')),
  observed_at timestamptz not null default now()
);
alter table public.rezlee_play_signups_v1 enable row level security;
revoke all on public.rezlee_play_signups_v1 from public, anon, authenticated;
grant select on public.rezlee_play_signups_v1 to service_role;

create function public.record_play_signup_v1(campaign_name text, expected_user uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.rezlee_play_signups_v1 (user_id, campaign)
  select u.id, campaign_name from auth.users u
  where u.id = auth.uid() and u.id = expected_user
    and u.created_at between now() - interval '7 days' and now()
    and campaign_name in ('ca_bills_android','ca_bills_ios')
  on conflict (user_id) do nothing;
$$;
revoke all on function public.record_play_signup_v1(text, uuid) from public, anon;
grant execute on function public.record_play_signup_v1(text, uuid) to authenticated;
