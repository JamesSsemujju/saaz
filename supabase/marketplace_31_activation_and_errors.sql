-- Saaz marketplace part 31: what people do first, and what breaks in their browser (8 Nov 2026). Run after part 30.
-- Not live until James runs it. Changes no existing data and no existing permission. Safe to run twice.
--
-- 1. app_events: a short list of named steps (sign-up opened, guide started, a guide step answered, guide finished,
--    For you opened, a visit on a new day). Enough to measure registration completion, onboarding completion,
--    where the guide is abandoned and returning users. Kept 180 days. Only names on the list below are kept; extra detail
--    is cut to a step name and one small number. No free text, no names, emails, phones or car details. The device id
--    is stored hashed. A signed-in account is linked so first actions (save, offer, listing) can be timed from sign-up.
-- 2. client_errors: a JavaScript error in someone's browser (message, file, line, build, page path). Emails, phone numbers,
--    long digit runs and token-like strings are blanked before saving. The same error on the same build is counted on one
--    row per hour, not stored again. Kept 30 days.
-- 3. Both are written only through log_event and log_client_error (visitors may call them; the request limits of part 22
--    cap each caller). Nobody can read the tables directly. Saaz staff read totals through admin_activation_report and
--    admin_client_errors: no names, no account ids.

create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  who text not null,          -- md5 of the device id: the same browser across visits, not a person
  user_id uuid references auth.users(id) on delete set null,
  name text not null,
  step text,                  -- guide step id, from the list in log_event
  n int                       -- one small number (for example the number of matches shown)
);
create index if not exists app_events_name_at on public.app_events (name, at);
create index if not exists app_events_user on public.app_events (user_id, at) where user_id is not null;
alter table public.app_events enable row level security;   -- no policies: the functions are the only way in
revoke all on public.app_events from public, anon, authenticated;

create table if not exists public.client_errors (
  id bigint generated always as identity primary key,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  hour timestamptz not null default date_trunc('hour', now()),
  release text not null default '',
  page text not null default '',
  message text not null,
  source text not null default '',
  line int,
  hits int not null default 1,
  unique (hour, release, message, source)
);
alter table public.client_errors enable row level security;
revoke all on public.client_errors from public, anon, authenticated;

-- Blank anything that could identify a person or be a secret
create or replace function public.scrub_text(t text, n int) returns text language sql immutable set search_path = public as $$
  select left(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(t, ''),
    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+', '[email]', 'g'),
    '(eyJ[A-Za-z0-9_-]{6,}(\.[A-Za-z0-9_-]+)*|[A-Za-z0-9_-]{32,})', '[token]', 'g'),
    '\+?[0-9][0-9 ()-]{6,}[0-9]', '[number]', 'g'),
    '[?#].*$', '', 'g'), n)
$$;
revoke execute on function public.scrub_text(text, int) from public, anon, authenticated;

create or replace function public.log_event(p_name text, p_device text, p_step text default null, p_n int default null)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  names text[] := array['visit','signup_viewed','guide_started','guide_step','guide_finished','guide_skipped','foryou_viewed'];
  steps text[] := array['intent','b_stage','b_car','b_uses','b_bodies','b_budget','b_priorities','b_gearbox','b_region','b_timing','b_inspect',
                        's_stage','s_car','s_condition','s_ready','s_timing','review'];
begin
  if p_name is null or not (p_name = any(names)) then return; end if;                  -- unknown names are dropped quietly
  if p_device is null or p_device !~ '^[A-Za-z0-9_-]{8,64}$' then return; end if;
  insert into public.app_events (who, user_id, name, step, n)
  values (md5('saaz-ev:' || p_device), auth.uid(), p_name,
          case when p_step = any(steps) then p_step end,
          case when p_n between 0 and 1000 then p_n end);
  if random() < 0.005 then delete from public.app_events where at < now() - interval '180 days'; end if;
end $$;
revoke execute on function public.log_event(text, text, text, int) from public;
grant execute on function public.log_event(text, text, text, int) to anon, authenticated;

create or replace function public.log_client_error(p jsonb) returns void language plpgsql volatile security definer set search_path = public as $$
declare v_msg text; v_src text; v_rel text; v_page text; v_line int;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return; end if;
  v_msg := public.scrub_text(p->>'message', 300);
  if v_msg = '' then return; end if;
  v_src := public.scrub_text(regexp_replace(coalesce(p->>'source', ''), '^https?://[^/]+', ''), 200);   -- path only, no host
  v_rel := case when coalesce(p->>'release', '') ~ '^[0-9: a-f-]{1,40}$' then p->>'release' else '' end;
  v_page := coalesce(substring(coalesce(p->>'page', '') from '^#?/[a-z-]{0,30}'), '');                              -- the route's first word only, never an id after it
  v_line := case when jsonb_typeof(p->'line') = 'number' and (p->>'line')::numeric between 0 and 1000000 then (p->>'line')::numeric::int end;
  insert into public.client_errors (release, page, message, source, line) values (v_rel, v_page, v_msg, v_src, v_line)
  on conflict (hour, release, message, source) do update set hits = public.client_errors.hits + 1, last_at = now(),
    page = case when public.client_errors.page = '' then excluded.page else public.client_errors.page end;
  if random() < 0.01 then delete from public.client_errors where last_at < now() - interval '30 days'; end if;
end $$;
revoke execute on function public.log_client_error(jsonb) from public;
grant execute on function public.log_client_error(jsonb) to anon, authenticated;

-- Request limits (part 22): each caller, per window
insert into public.request_limits (path, max_hits, per_seconds, note) values
  ('/rpc/log_event',        200, 3600, 'Activation steps (part 31)'),
  ('/rpc/log_client_error',  30,  600, 'Browser errors (part 31)')
on conflict (path) do nothing;

-- For Saaz staff: activation over the last p_days (7 to 180). Totals and rates only.
-- Buyer activated: saved a car or made an offer within 7 days of creating the account.
-- Seller activated: sent a car for inspection within 14 days. Both are first definitions, to be checked against who
-- goes on to buy or sell (project-docs/Saaz_EngineeringMaturity_2026-11-08.md, Activation).
create or replace function public.admin_activation_report(p_days int default 30) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d int := greatest(7, least(coalesce(p_days, 30), 180)); since timestamptz := now() - make_interval(days => greatest(7, least(coalesce(p_days, 30), 180)));
  r jsonb;
begin
  perform public.require_admin();
  with acc as (
    select p.id, p.created_at from public.profiles p
    where p.created_at >= since and not exists (select 1 from public.admins a where a.user_id = p.id)),
  first_buy as (
    select a.id, min(x.at) at from acc a join (
      select user_id u, created_at at from public.saves union all select buyer_id, created_at from public.deals) x on x.u = a.id
    where x.at >= a.created_at group by a.id),
  first_sell as (
    select a.id, min(l.submitted_at) at from acc a join public.listings l on l.seller_id = a.id where l.submitted_at >= a.created_at group by a.id),
  goals as (select g.user_id, g.buying, g.selling, g.finished_at from public.user_goals g join acc a on a.id = g.user_id),
  ev as (select * from public.app_events where at >= since),
  started as (select who, max(at) at from ev where name = 'guide_started' group by who),
  done as (select distinct who from ev where name = 'guide_finished'),
  left_at as (   -- for each device that started and didn't finish: the last step it answered
    select s.who, (select e.step from ev e where e.who = s.who and e.name = 'guide_step' order by e.at desc limit 1) step
    from started s where s.who not in (select who from done)),
  visits as (select coalesce(user_id::text, who) k, count(distinct (at at time zone 'Africa/Kampala')::date) days from ev where name = 'visit' group by 1)
  select jsonb_build_object(
    'days', d,
    'accounts_created', (select count(*) from acc),
    'signup_page_devices', (select count(distinct who) from ev where name = 'signup_viewed'),
    'guide', jsonb_build_object(
      'started', (select count(*) from started),
      'finished', (select count(*) from done),
      'skipped', (select count(distinct who) from ev where name = 'guide_skipped'),
      'left_after', (select coalesce(jsonb_object_agg(k, n), '{}') from (select coalesce(step, 'first question') k, count(*) n from left_at group by 1) x)),
    'goals_finished', (select count(*) from goals where finished_at is not null),
    'buyers', jsonb_build_object(
      'new', (select count(*) from acc a where exists (select 1 from goals g where g.user_id = a.id and g.buying) or exists (select 1 from first_buy f where f.id = a.id)),
      'activated_7d', (select count(*) from first_buy f join acc a using (id) where f.at <= a.created_at + interval '7 days'),
      'median_hours_to_first', (select round((percentile_cont(0.5) within group (order by extract(epoch from f.at - a.created_at) / 3600))::numeric, 1) from first_buy f join acc a using (id))),
    'sellers', jsonb_build_object(
      'new', (select count(*) from acc a where exists (select 1 from goals g where g.user_id = a.id and g.selling) or exists (select 1 from first_sell f where f.id = a.id)),
      'activated_14d', (select count(*) from first_sell f join acc a using (id) where f.at <= a.created_at + interval '14 days'),
      'median_hours_to_first', (select round((percentile_cont(0.5) within group (order by extract(epoch from f.at - a.created_at) / 3600))::numeric, 1) from first_sell f join acc a using (id))),
    'visitors', (select count(*) from visits),
    'returning', (select count(*) from visits where days >= 2),
    'measured_since', (select min(at) from public.app_events)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_activation_report(int) from public, anon;
grant execute on function public.admin_activation_report(int) to authenticated;

-- For Saaz staff: browser errors in the last p_days (1 to 30), most frequent first, at most 50 groups
create or replace function public.admin_client_errors(p_days int default 7) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(x order by x.hits desc, x.last_at desc), '[]') from (
    select message, source, line, release, sum(hits)::int hits, max(last_at) last_at, min(first_at) first_at,
           array_remove(array_agg(distinct nullif(page, '')), null) pages
    from public.client_errors where last_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 30)))
    group by message, source, line, release order by 5 desc limit 50) x);
end $$;
revoke execute on function public.admin_client_errors(int) from public, anon;
grant execute on function public.admin_client_errors(int) to authenticated;

notify pgrst, 'reload schema';
