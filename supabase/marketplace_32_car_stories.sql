-- Saaz marketplace part 32: the story of a Saaz car (9 Nov 2026). Run after part 31.
-- Saaz's content team films each Saaz-owned car (the walkaround videos on Saaz's Instagram) and writes the same story for the
-- website: a link to the film, a short headline and introduction, and hidden points on the photos. A visitor moves over any
-- part of the car (or taps it on a phone) and reads what the film says about it. No dots are drawn on the car.
-- Only for cars Saaz owns: other sellers' cars can't have a story (the save refuses it, and the read returns nothing).
-- Only Saaz staff write a story, through admin_save_car_story. Anyone can read the story of a Saaz car that is on sale or
-- sold, through car_story; a draft car's story is seen only by staff. Nobody reads or writes the tables directly.
-- Changes no existing data or permission. Safe to run twice.

create table if not exists public.car_stories (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  video_url text,                     -- the film: Instagram, YouTube, TikTok or Facebook, https only
  headline text not null default '',  -- one line, at most 120 characters
  intro text not null default '',     -- at most 600 characters
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create table if not exists public.car_story_points (
  id bigint generated always as identity primary key,
  listing_id uuid not null references public.listings(id) on delete cascade,
  photo text not null,                -- one of the listing's photos (its storage path)
  x numeric not null check (x between 0 and 1), y numeric not null check (y between 0 and 1),     -- top left of the area, as a share of the photo
  w numeric not null check (w > 0 and w <= 1), h numeric not null check (h > 0 and h <= 1),
  title text not null,                -- at most 60 characters
  body text not null default '',      -- at most 400 characters
  video_at int check (video_at between 0 and 7200),   -- where in the film this part is shown, in seconds
  sort int not null default 0,
  check (x + w <= 1.0001 and y + h <= 1.0001)
);
create index if not exists car_story_points_listing on public.car_story_points (listing_id, sort);
alter table public.car_stories enable row level security;
alter table public.car_story_points enable row level security;
revoke all on public.car_stories, public.car_story_points from public, anon, authenticated;

-- The story of one car, with the points on photos the car still has. Null when there is none or the caller may not see it.
create or replace function public.car_story(p_listing uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l public.listings; s public.car_stories;
begin
  select * into l from public.listings where id = p_listing;
  if l.id is null or not l.saaz_owned then return null; end if;
  if l.status not in ('live','reserved','sold') and not public.is_admin() then return null; end if;
  select * into s from public.car_stories where listing_id = p_listing;
  if s.listing_id is null then return null; end if;
  return jsonb_build_object('video_url', s.video_url, 'headline', s.headline, 'intro', s.intro, 'updated_at', s.updated_at,
    'points', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'photo', p.photo, 'x', p.x, 'y', p.y, 'w', p.w, 'h', p.h,
                         'title', p.title, 'body', p.body, 'video_at', p.video_at) order by p.sort, p.id)
                       from public.car_story_points p where p.listing_id = p_listing and p.photo = any(l.photos)), '[]'::jsonb));
end $$;
revoke execute on function public.car_story(uuid) from public;
grant execute on function public.car_story(uuid) to anon, authenticated;

-- Staff: save the whole story of a Saaz car at once (the points replace the old ones).
-- p: {video_url, headline, intro, points: [{photo, x, y, w, h, title, body, video_at}]}
create or replace function public.admin_save_car_story(p_listing uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare a uuid := public.require_admin(); l public.listings; v_url text; q jsonb; i int := 0; n int;
begin
  select * into l from public.listings where id = p_listing for update;
  if l.id is null then raise exception 'Car not found.'; end if;
  if not l.saaz_owned then raise exception 'Stories are for Saaz cars only.'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nothing to save.'; end if;
  v_url := nullif(trim(coalesce(p->>'video_url', '')), '');
  if v_url is not null and (length(v_url) > 320 or v_url !~ '^https://(www\.|m\.)?(instagram\.com|youtube\.com|youtu\.be|tiktok\.com|facebook\.com|fb\.watch)/[A-Za-z0-9_./?=&%@:+-]+$') then
    raise exception 'The film link must be an https link to Instagram, YouTube, TikTok or Facebook.';
  end if;
  if length(coalesce(p->>'headline', '')) > 120 then raise exception 'The headline is longer than 120 characters.'; end if;
  if length(coalesce(p->>'intro', '')) > 600 then raise exception 'The introduction is longer than 600 characters.'; end if;
  n := coalesce(jsonb_array_length(case when jsonb_typeof(p->'points') = 'array' then p->'points' end), 0);
  if n > 40 then raise exception 'At most 40 points on one car.'; end if;
  insert into public.car_stories (listing_id) values (p_listing) on conflict (listing_id) do nothing;
  update public.car_stories set video_url = v_url, headline = trim(coalesce(p->>'headline', '')), intro = trim(coalesce(p->>'intro', '')),
    updated_by = a, updated_at = now() where listing_id = p_listing;
  delete from public.car_story_points where listing_id = p_listing;
  for q in select value from jsonb_array_elements(case when n > 0 then p->'points' else '[]'::jsonb end) loop
    i := i + 1;
    if not ((q->>'photo') = any(l.photos)) then raise exception 'Point %: that photo is not on this car.', i; end if;
    if length(trim(coalesce(q->>'title', ''))) not between 1 and 60 then raise exception 'Point %: give it a title of up to 60 characters.', i; end if;
    if length(coalesce(q->>'body', '')) > 400 then raise exception 'Point %: the text is longer than 400 characters.', i; end if;
    begin
      insert into public.car_story_points (listing_id, photo, x, y, w, h, title, body, video_at, sort)
      values (p_listing, q->>'photo', round((q->>'x')::numeric, 4), round((q->>'y')::numeric, 4), round((q->>'w')::numeric, 4), round((q->>'h')::numeric, 4),
              trim(q->>'title'), trim(coalesce(q->>'body', '')), nullif(q->>'video_at', '')::numeric::int, i);
    exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
      raise exception 'Point %: the area must sit inside the photo, and the film time must be between 0 and 7200 seconds.', i;
    end;
  end loop;
  perform public.audit('admin', 'listing', p_listing::text, 'story saved', jsonb_build_object('points', i, 'film', v_url is not null));
  return public.car_story(p_listing);
end $$;
revoke execute on function public.admin_save_car_story(uuid, jsonb) from public, anon;
grant execute on function public.admin_save_car_story(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
