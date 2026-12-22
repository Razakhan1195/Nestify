-- Apply the same account deletion freeze as other user-owned records.
create trigger guard_play_signup_deletion
  before insert or update on public.rezlee_play_signups_v1
  for each row execute function public.guard_deleting_rezlee_account();
