-- Saaz marketplace part 30: goals, the answers behind "Let Saaz guide you" (8 Nov 2026). Run after part 29.
-- A person tells Saaz what they want to do (buy, sell or both) and a few things about it. Saaz uses the answers to shape
-- their For you page: cars that fit, or a plan to sell. One row per account, merged on every save, so the guide can be
-- left and picked up again, and goals can change without starting over.
-- Goals are preferences, never permissions: nothing here touches roles, admins, garages, listings or profiles, and saying
-- "I want to sell" gives no right the account didn't already have. Only the person reads or changes their own row,
-- through the two functions below. Admins see only totals with no names (admin_goal_summary), to know what buyers look for.
-- Only answers with a use are kept; anything else sent is dropped. Changes no existing data. Safe to run twice.

create table if not exists public.user_goals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  buying boolean not null default false,
  selling boolean not null default false,
  buyer jsonb not null default '{}'::jsonb,     -- stage, uses, bodies, budget, makes, model, gearbox, region, priorities, timing, inspected_only
  seller jsonb not null default '{}'::jsonb,    -- stage, make, model, year, mileage, condition, ready (what they have), timing
  step text,                                    -- where the guide stopped, to pick up there
  finished_at timestamptz,                      -- the first time the guide was completed
  history jsonb not null default '[]'::jsonb,   -- the last 20 changes of goal or stage: {at, buying, selling, buyer_stage, seller_stage}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.user_goals enable row level security;   -- no policies: the functions are the only way in
revoke all on public.user_goals from public, anon, authenticated;

-- Keep only known answers, of the right type and size
create or replace function public.goals_clean(p_kind text, p jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare o jsonb := '{}'::jsonb; k text; a jsonb; n bigint;
  all_lists jsonb := jsonb_build_object(
    'buyer', jsonb_build_object(
      'stage', '["exploring","deciding","ready"]'::jsonb, 'timing', '["now","month","quarter","later"]'::jsonb, 'gearbox', '["Automatic","Manual"]'::jsonb,
      'uses', '["town","family","upcountry","business","first_car","long_trips"]'::jsonb,
      'priorities', '["price","mileage","condition","newer","economy"]'::jsonb),
    'seller', jsonb_build_object(
      'stage', '["ready","preparing","curious"]'::jsonb, 'timing', '["now","month","quarter","later"]'::jsonb,
      'condition', '["excellent","good","fair","needs_work"]'::jsonb, 'ready', '["vin","photos","logbook","service"]'::jsonb));
  lists jsonb := all_lists -> p_kind;
begin
  if p is null or jsonb_typeof(p) <> 'object' or lists is null then return '{}'::jsonb; end if;
  -- one choice from a list
  foreach k in array array['stage','timing','gearbox','condition'] loop
    if lists ? k and jsonb_typeof(p->k) = 'string' and (lists->k) ? (p->>k) then o := o || jsonb_build_object(k, p->>k); end if;
  end loop;
  -- several choices from a list
  foreach k in array array['uses','priorities','ready'] loop
    if lists ? k and jsonb_typeof(p->k) = 'array' then
      select coalesce(jsonb_agg(x order by o1), '[]'::jsonb) into a from (select x, min(i) o1 from jsonb_array_elements_text(p->k) with ordinality e(x, i) where (lists->k) ? x group by x) d;   -- in the order chosen
      if k = 'priorities' and jsonb_array_length(a) > 2 then a := jsonb_path_query_array(a, '$[0 to 1]'); end if;
      o := o || jsonb_build_object(k, a);
    end if;
  end loop;
  if p_kind = 'buyer' then
    -- body types and makes: short words, at most 6 and 5
    foreach k in array array['bodies','makes'] loop
      if jsonb_typeof(p->k) = 'array' then
        select coalesce(jsonb_agg(x order by o1), '[]'::jsonb) into a from (select trim(x) x, min(i) o1 from jsonb_array_elements_text(p->k) with ordinality e(x, i) where trim(x) ~ '^[A-Za-z0-9 .&-]{2,30}$' group by trim(x)) d;
        o := o || jsonb_build_object(k, jsonb_path_query_array(a, ('$[0 to ' || (case k when 'bodies' then 5 else 4 end) || ']')::jsonpath));
      end if;
    end loop;
    if jsonb_typeof(p->'inspected_only') = 'boolean' then o := o || jsonb_build_object('inspected_only', p->'inspected_only'); end if;
  end if;
  -- short text
  foreach k in array array['model','region','make'] loop
    if jsonb_typeof(p->k) = 'string' and trim(p->>k) ~ '^[A-Za-z0-9 .&/-]{1,40}$' and (k <> 'make' or p_kind = 'seller') then
      o := o || jsonb_build_object(k, trim(p->>k)); end if;
  end loop;
  -- whole numbers in a sane range
  foreach k in array array['budget_min','budget_max','year','mileage'] loop
    if jsonb_typeof(p->k) = 'number' then
      n := round((p->>k)::numeric);
      if (k like 'budget%' and p_kind = 'buyer' and n between 1000000 and 5000000000)
         or (k = 'year' and p_kind = 'seller' and n between 1950 and 2100)
         or (k = 'mileage' and p_kind = 'seller' and n between 0 and 2000000) then o := o || jsonb_build_object(k, n); end if;
    end if;
  end loop;
  if (o->>'budget_min')::bigint > (o->>'budget_max')::bigint then o := o - 'budget_min'; end if;
  return o;
end $$;
revoke execute on function public.goals_clean(text, jsonb) from public, anon, authenticated;

-- Your goals (null if you never set any)
create or replace function public.my_goals() returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(g) - 'user_id' from public.user_goals g where g.user_id = auth.uid()
$$;
revoke execute on function public.my_goals() from public, anon;
grant execute on function public.my_goals() to authenticated;

-- Save some or all of your goals. p: {buying, selling, buyer:{...}, seller:{...}, step, finished, reset}
-- buyer and seller answers are merged into what is kept (send null for an answer to clear it); reset starts over.
create or replace function public.save_goals(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare u uuid := public.require_user(); g public.user_goals; b jsonb; s jsonb; k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nothing to save.'; end if;
  insert into public.user_goals (user_id) values (u) on conflict (user_id) do nothing;
  select * into g from public.user_goals where user_id = u for update;
  if coalesce((p->>'reset')::boolean, false) then g.buyer := '{}'; g.seller := '{}'; g.step := null; g.finished_at := null; end if;
  b := g.buyer; s := g.seller;
  -- answers sent as null are cleared; the rest are cleaned and merged
  if jsonb_typeof(p->'buyer') = 'object' then
    for k in select key from jsonb_each(p->'buyer') where value = 'null'::jsonb loop b := b - k; end loop;
    b := b || public.goals_clean('buyer', p->'buyer');
  end if;
  if jsonb_typeof(p->'seller') = 'object' then
    for k in select key from jsonb_each(p->'seller') where value = 'null'::jsonb loop s := s - k; end loop;
    s := s || public.goals_clean('seller', p->'seller');
  end if;
  if (b->>'budget_min')::bigint > (b->>'budget_max')::bigint then b := b - 'budget_min'; end if;
  if (g.buying, g.selling, g.buyer->>'stage', g.seller->>'stage') is distinct from
     (coalesce((p->>'buying')::boolean, g.buying), coalesce((p->>'selling')::boolean, g.selling), b->>'stage', s->>'stage') then
    g.history := jsonb_path_query_array(jsonb_build_array(jsonb_build_object('at', now(),
      'buying', coalesce((p->>'buying')::boolean, g.buying), 'selling', coalesce((p->>'selling')::boolean, g.selling),
      'buyer_stage', b->>'stage', 'seller_stage', s->>'stage')) || g.history, '$[0 to 19]');
  end if;
  update public.user_goals set
    buying = coalesce((p->>'buying')::boolean, g.buying), selling = coalesce((p->>'selling')::boolean, g.selling),
    buyer = b, seller = s, history = g.history,
    step = case when p ? 'step' then left(nullif(p->>'step', ''), 40) else g.step end,
    finished_at = case when coalesce((p->>'finished')::boolean, false) then coalesce(g.finished_at, now()) else g.finished_at end,
    updated_at = now()
  where user_id = u;
  return public.my_goals();
end $$;
revoke execute on function public.save_goals(jsonb) from public, anon;
grant execute on function public.save_goals(jsonb) to authenticated;

-- For Saaz staff: what buyers say they want, as totals. No names, no rows. Groups smaller than 3 people are hidden.
create or replace function public.admin_goal_summary() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'people', (select count(*) from public.user_goals where buying or selling),
    'buying', (select count(*) from public.user_goals where buying),
    'selling', (select count(*) from public.user_goals where selling),
    'buyer_stage', (select coalesce(jsonb_object_agg(k, n), '{}') from (select buyer->>'stage' k, count(*) n from public.user_goals where buying and buyer ? 'stage' group by 1 having count(*) >= 3) x),
    'seller_stage', (select coalesce(jsonb_object_agg(k, n), '{}') from (select seller->>'stage' k, count(*) n from public.user_goals where selling and seller ? 'stage' group by 1 having count(*) >= 3) x),
    'bodies', (select coalesce(jsonb_object_agg(k, n), '{}') from (select x k, count(*) n from public.user_goals, jsonb_array_elements_text(buyer->'bodies') x where buying group by 1 having count(*) >= 3) y),
    'budget', (select coalesce(jsonb_object_agg(k, n), '{}') from (select case when (buyer->>'budget_max')::bigint <= 20000000 then 'up to 20m'
                  when (buyer->>'budget_max')::bigint <= 40000000 then '20m to 40m' when (buyer->>'budget_max')::bigint <= 70000000 then '40m to 70m'
                  when (buyer->>'budget_max')::bigint <= 120000000 then '70m to 120m' else 'over 120m' end k, count(*) n
               from public.user_goals where buying and buyer ? 'budget_max' group by 1 having count(*) >= 3) x),
    'makes', (select coalesce(jsonb_object_agg(k, n), '{}') from (select x k, count(*) n from public.user_goals, jsonb_array_elements_text(buyer->'makes') x where buying group by 1 having count(*) >= 3) y));
end $$;
revoke execute on function public.admin_goal_summary() from public, anon;
grant execute on function public.admin_goal_summary() to authenticated;

notify pgrst, 'reload schema';
