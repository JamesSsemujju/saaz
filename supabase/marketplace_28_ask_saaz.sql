-- Saaz marketplace part 28: Ask Saaz, the car search you talk to (7 Nov 2026, BA-0020). Run after part 27.
-- James: AI is the interpreter. A buyer types (or speaks into the phone keyboard) what they want, in their own words.
-- The Edge Function ask-saaz sends the words and the list of what is on sale to a Claude model, which returns filters only.
-- The database does the searching here, so the answer is never a car that doesn't exist. Nothing matches: the model's
-- "similar" filters run instead and the page says so. Still not right: the buyer asks Saaz to import it.
--   search_cars(p)      cars on sale that match the filters (visitors may call it; it reads only what Buy cars shows)
--   search_catalog()    what is on sale (makes, models, bodies, fuels, gearboxes, regions, price and year ranges): the model's vocabulary
--   ai_allow(who)       the Edge Function asks before each AI call: per-person and per-day limits, so the bill can't run away
--   request_import(p)   a signed-in buyer asks Saaz to import a car; admins are told; admin_import_requests() lists them
-- Settings: ai_search (true/false, the switch), ai_per_hour (each person), ai_per_day (everyone). Safe to run twice.

insert into public.settings (key, value, note) values
  ('ai_search', 'true'::jsonb, 'Ask Saaz: the AI car search on Buy cars and the home page (needs ANTHROPIC_API_KEY in the Edge Function secrets)'),
  ('ai_per_hour', '30'::jsonb, 'Ask Saaz: questions one person (one network address) can ask in an hour (assumption)'),
  ('ai_per_day', '3000'::jsonb, 'Ask Saaz: questions everyone together can ask in a day, a cap on the AI bill (assumption)')
on conflict (key) do nothing;
insert into public.request_limits (path, max_hits, per_seconds, note) values
  ('/rpc/request_import', 5, 86400, 'Import requests')
on conflict (path) do nothing;

-- ---------- the search ----------
-- p: {make, model, body, fuel, gearbox, region, price_min, price_max, year_min, year_max, mileage_max, inspected, sort, limit}
-- Every key is optional. Words are matched without case; model also matches part of a name ("Land Cruiser" finds "Land Cruiser Prado").
create or replace function public.search_cars(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public set "TimeZone" to 'Africa/Kampala' as $$
declare v_lim int := least(greatest(coalesce((p->>'limit')::int, 12), 1), 24); res jsonb;
begin
  with hit as (
    select l as car, l.price, l.mileage, l.year, l.live_at from public.listings l left join public.reviews r on r.id = l.current_review_id
    where l.status in ('live','reserved') and l.country = 'UG'
      and (nullif(p->>'make','') is null or lower(l.make) = lower(p->>'make'))
      and (nullif(p->>'model','') is null or l.model ilike '%' || replace(replace(p->>'model','%',''),'_','') || '%')
      and (nullif(p->>'body','') is null or lower(l.body) = lower(p->>'body'))
      and (nullif(p->>'fuel','') is null or lower(l.fuel) = lower(p->>'fuel'))
      and (nullif(p->>'gearbox','') is null or lower(l.gearbox) = lower(p->>'gearbox'))
      and (nullif(p->>'region','') is null or lower(l.region) = lower(p->>'region'))
      and (p->>'price_min' is null or l.price >= (p->>'price_min')::bigint)
      and (p->>'price_max' is null or l.price <= (p->>'price_max')::bigint)
      and (p->>'year_min' is null or l.year >= (p->>'year_min')::int)
      and (p->>'year_max' is null or l.year <= (p->>'year_max')::int)
      and (p->>'mileage_max' is null or l.mileage <= (p->>'mileage_max')::int)
      and (coalesce((p->>'inspected')::boolean, false) = false or (r.id is not null and r.valid_until >= current_date))
  )
  select jsonb_build_object('total', (select count(*) from hit),
    'cars', coalesce((select jsonb_agg(public.listing_card(h.car) order by h.rn) from (
        select x.*, row_number() over (order by
          case p->>'sort' when 'price_asc' then x.price end asc nulls last, case p->>'sort' when 'price_desc' then x.price end desc nulls last,
          case p->>'sort' when 'mileage' then x.mileage end asc nulls last, case p->>'sort' when 'year_desc' then x.year end desc nulls last,
          x.live_at desc) rn
        from hit x) h where h.rn <= v_lim), '[]'::jsonb))
  into res;
  return res;
end $$;
revoke execute on function public.search_cars(jsonb) from public;
grant execute on function public.search_cars(jsonb) to anon, authenticated, service_role;

-- What is on sale, in words the model can match to
create or replace function public.search_catalog() returns jsonb language sql stable security definer set search_path = public as $$
  with l as (select * from public.listings where status in ('live','reserved') and country = 'UG')
  select jsonb_build_object(
    'cars', (select count(*) from l),
    'makes', coalesce((select jsonb_object_agg(make, models) from (select make, jsonb_agg(distinct model) models from l group by make) m), '{}'::jsonb),
    'bodies', coalesce((select jsonb_agg(distinct body) from l where body is not null), '[]'::jsonb),
    'fuels', coalesce((select jsonb_agg(distinct fuel) from l where fuel is not null), '[]'::jsonb),
    'gearboxes', coalesce((select jsonb_agg(distinct gearbox) from l where gearbox is not null), '[]'::jsonb),
    'regions', coalesce((select jsonb_agg(distinct region) from l where region is not null), '[]'::jsonb),
    'price', jsonb_build_object('min', (select min(price) from l), 'max', (select max(price) from l)),
    'year', jsonb_build_object('min', (select min(year) from l), 'max', (select max(year) from l)),
    'on', coalesce((select value = 'true'::jsonb from public.settings where key = 'ai_search'), false))
$$;
revoke execute on function public.search_catalog() from public;
grant execute on function public.search_catalog() to anon, authenticated, service_role;

-- ---------- limits on the AI (only the Edge Function calls this) ----------
create table if not exists public.ai_requests (id bigint generated always as identity primary key, who text not null, at timestamptz not null default now());
create index if not exists ai_requests_who_at on public.ai_requests (who, at);
create index if not exists ai_requests_at on public.ai_requests (at);
alter table public.ai_requests enable row level security;
revoke all on public.ai_requests from public, anon, authenticated;

-- who: a hash of the network address, made in the Edge Function (no address is stored). Returns null when allowed, else why not.
create or replace function public.ai_allow(p_who text) returns text language plpgsql volatile security definer set search_path = public as $$
begin
  if not coalesce((select value = 'true'::jsonb from public.settings where key = 'ai_search'), false) then return 'off'; end if;
  if (select count(*) from public.ai_requests where who = p_who and at > now() - interval '1 hour') >= (public.setting('ai_per_hour'))::text::int then return 'person'; end if;
  if (select count(*) from public.ai_requests where at > now() - interval '1 day') >= (public.setting('ai_per_day'))::text::int then return 'day'; end if;
  insert into public.ai_requests (who) values (left(p_who, 80));
  delete from public.ai_requests where at < now() - interval '2 days';
  return null;
end $$;
revoke execute on function public.ai_allow(text) from public, anon, authenticated;
grant execute on function public.ai_allow(text) to service_role;

-- ---------- "Import it for me" ----------
create table if not exists public.import_requests (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  wanted text not null check (length(wanted) between 3 and 500), filters jsonb not null default '{}', mobile text,
  status text not null default 'new' check (status in ('new','contacted','closed')), created_at timestamptz not null default now());
alter table public.import_requests enable row level security;
revoke all on public.import_requests from public, anon, authenticated;

create or replace function public.request_import(p jsonb) returns uuid language plpgsql volatile security definer set search_path = public as $$
declare u uuid := public.require_user(); v_id uuid; v_mobile text; v_want text := trim(coalesce(p->>'wanted',''));
begin
  if length(v_want) < 3 then raise exception 'Say which car you want.'; end if;
  select coalesce(nullif(trim(p->>'mobile'),''), mobile) into v_mobile from public.profiles where id = u;
  if coalesce(v_mobile,'') = '' then raise exception 'Add a mobile number so Saaz can call you.'; end if;
  if (select count(*) from public.import_requests where user_id = u and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You have sent 5 import requests today. Saaz will call you about them.'; end if;
  insert into public.import_requests (user_id, wanted, filters, mobile) values (u, left(v_want, 500), coalesce(p->'filters','{}'::jsonb), left(v_mobile, 30)) returning id into v_id;
  perform public.audit('buyer','import_request',v_id::text,'import requested', jsonb_build_object('wanted', left(v_want, 120)));
  perform public.notify_admins('import_request', 'Import request: ' || left(v_want, 100), '#/admin/imports');
  perform public.notify(u, 'import_request', 'Saaz has your import request: ' || left(v_want, 80) || '. Saaz will call you on ' || v_mobile || '.', '#/inbox');
  return v_id;
end $$;
revoke execute on function public.request_import(jsonb) from public, anon;
grant execute on function public.request_import(jsonb) to authenticated;

create or replace function public.admin_import_requests() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'wanted', r.wanted, 'filters', r.filters, 'mobile', r.mobile, 'status', r.status,
      'at', r.created_at, 'name', p.name, 'email', p.email) order by r.created_at desc)
    from public.import_requests r join public.profiles p on p.id = r.user_id), '[]'::jsonb);
end $$;
revoke execute on function public.admin_import_requests() from public, anon;
grant execute on function public.admin_import_requests() to authenticated;

create or replace function public.admin_import_status(p_id uuid, p_status text) returns void language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.require_admin();
  if p_status not in ('new','contacted','closed') then raise exception 'Unknown status.'; end if;
  update public.import_requests set status = p_status where id = p_id;
  perform public.audit('admin','import_request',p_id::text,'status', jsonb_build_object('to', p_status));
end $$;
revoke execute on function public.admin_import_status(uuid, text) from public, anon;
grant execute on function public.admin_import_status(uuid, text) to authenticated;

-- Tell the API about the new functions now (Supabase usually does this by itself)
notify pgrst, 'reload schema';
