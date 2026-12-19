-- Standard Responses API pricing reviewed 2026-12-19. Preserve outstanding reservations.
create or replace function public.reserve_rezlee_ai_spend(p_feature text,p_model text) returns text
language plpgsql security definer set search_path='' as $$
declare c public.rezlee_ai_spend_config; d date:=(now() at time zone 'UTC')::date;
 m date:=date_trunc('month',now() at time zone 'UTC')::date;
begin
 if p_feature not in ('assistant','document','repair','gmail','quote','maintenance') or p_feature is null
  or p_model not in ('gemini-2.5-flash','gemini-2.5-flash-lite','google/gemini-2.5-flash','google/gemini-2.5-flash-lite','openai/gpt-5-mini','openai/gpt-6.1-terra') or p_model is null then return 'unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('rezlee-ai-usd-admission-v1',13102026));
 select * into c from public.rezlee_ai_spend_config where singleton=true;
 if not found or not c.enabled or c.price_review_before<=now() then return 'unavailable';end if;
 insert into public.rezlee_ai_spend_windows(scope,kind,starts_on)
 values('all','day',d),('all','month',m),(p_feature,'day',d),(p_feature,'month',m) on conflict do nothing;
 if exists(select 1 from public.rezlee_ai_spend_windows w where
  ((w.kind='day' and w.starts_on=d) or(w.kind='month' and w.starts_on=m)) and w.scope in('all',p_feature)
  and w.reserved_usd_cents+100>case
   when w.scope='all' and w.kind='day' then c.daily_usd_cents
   when w.scope='all' then c.monthly_usd_cents
   when w.kind='day' then c.feature_daily_usd_cents else c.feature_monthly_usd_cents end) then return 'limited';end if;
 update public.rezlee_ai_spend_windows set reserved_usd_cents=reserved_usd_cents+100,attempts=attempts+1
 where scope in('all',p_feature) and ((kind='day' and starts_on=d)or(kind='month' and starts_on=m));
 return 'allowed';
end $$;

create or replace function public.reserve_rezlee_ai_attempt(p_id uuid,p_feature text,p_model text) returns text
language plpgsql security definer set search_path='' as $$
declare a public.rezlee_ai_spend_attempts; result text; input_rate integer;output_rate integer;
begin
 if p_id is null or p_feature is null or p_model is null then return 'unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('rezlee-ai-usd-admission-v1',13102026));
 select * into a from public.rezlee_ai_spend_attempts where id=p_id;
 if found then
  if a.feature<>p_feature or a.model<>p_model or a.settled_at is not null then return 'duplicate';end if;
  return 'allowed';
 end if;
 case p_model
 when 'gemini-2.5-flash' then input_rate:=30;output_rate:=250;
 when 'google/gemini-2.5-flash' then input_rate:=30;output_rate:=250;
 when 'gemini-2.5-flash-lite' then input_rate:=10;output_rate:=40;
 when 'google/gemini-2.5-flash-lite' then input_rate:=10;output_rate:=40;
 when 'openai/gpt-5-mini' then input_rate:=25;output_rate:=200;
 when 'openai/gpt-6.1-terra' then input_rate:=100;output_rate:=500;
 else return 'unavailable';end case;
 result:=public.reserve_rezlee_ai_spend(p_feature,p_model);
 if result<>'allowed' then return result;end if;
 insert into public.rezlee_ai_spend_attempts(id,feature,model,day_start,month_start,input_cents_per_million,output_cents_per_million)
 values(p_id,p_feature,p_model,(now() at time zone 'UTC')::date,date_trunc('month',now() at time zone 'UTC')::date,input_rate,output_rate);
 return 'allowed';
end $$;

create or replace function public.settle_rezlee_ai_attempt(p_id uuid,p_input_tokens bigint,p_output_tokens bigint) returns text
language plpgsql security definer set search_path='' as $$
declare a public.rezlee_ai_spend_attempts; cost integer; delta integer; affected integer;
begin
 if p_id is null or p_input_tokens is null or p_output_tokens is null or p_input_tokens<0 or p_output_tokens<0
  or p_input_tokens>2147483647 or p_output_tokens>2147483647 then return 'unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('rezlee-ai-usd-admission-v1',13102026));
 select * into a from public.rezlee_ai_spend_attempts where id=p_id for update;
 if not found then return 'unavailable';end if;
 if a.settled_at is not null then return 'already_settled';end if;
 -- Terra applies long-context pricing to the entire request above 272K input tokens.
 if a.model='openai/gpt-6.1-terra' and p_input_tokens>272000 then
  a.input_cents_per_million:=a.input_cents_per_million*2;
  a.output_cents_per_million:=a.output_cents_per_million*3/2;
 end if;
 cost:=greatest(1,ceil((p_input_tokens::numeric*a.input_cents_per_million+p_output_tokens::numeric*a.output_cents_per_million)*1.10/1000000))::integer;
 delta:=cost-a.reserved_cents;
 -- A successful response must settle against its original day/month, even across midnight.
 update public.rezlee_ai_spend_windows set reserved_usd_cents=reserved_usd_cents+delta
 where scope in('all',a.feature) and ((kind='day' and starts_on=a.day_start)or(kind='month' and starts_on=a.month_start));
 get diagnostics affected=row_count;
 if affected<>4 then raise exception 'Missing spend reservation' using errcode='P0001';end if;
 update public.rezlee_ai_spend_attempts set settled_cents=cost,input_tokens=p_input_tokens,output_tokens=p_output_tokens,settled_at=now() where id=p_id;
 if cost>a.reserved_cents then
  update public.rezlee_ai_spend_config set enabled=false,updated_at=now() where singleton=true;
  return 'overrun';
 end if;
 return 'settled';
end $$;
