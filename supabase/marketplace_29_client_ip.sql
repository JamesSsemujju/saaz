-- Saaz marketplace part 29: the caller's address can't be forged (7 Nov 2026, pentest finding 4). Run after part 28.
-- Rate limits (check_request, part 22) and promotion entry checks (promo_ip_hash, part 23) took the FIRST x-forwarded-for
-- entry when Cloudflare's header was missing. The caller writes that entry, so a made-up address on each request could
-- dodge a limit. Now one helper decides, for both: Cloudflare's address, then x-real-ip, then the LAST forwarded entry
-- (the one Supabase's own proxy adds). Same order as the ask-saaz Edge Function. Changes no data. Safe to run twice.

create or replace function public.client_ip(h jsonb) returns text language sql immutable set search_path = public as $$
  select coalesce(nullif(trim(h->>'cf-connecting-ip'), ''), nullif(trim(h->>'x-real-ip'), ''),
    nullif(trim((regexp_split_to_array(coalesce(h->>'x-forwarded-for', ''), '\s*,\s*'))[cardinality(regexp_split_to_array(coalesce(h->>'x-forwarded-for', ''), '\s*,\s*'))]), ''),
    'unknown')
$$;
revoke execute on function public.client_ip(jsonb) from public, anon, authenticated;

create or replace function public.check_request()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_method text := upper(coalesce(current_setting('request.method', true), ''));
  v_path text := coalesce(current_setting('request.path', true), '');
  v_headers json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_who text; v_ip text; v_lim public.request_limits; v_n int;
begin
  if v_method not in ('POST', 'PATCH', 'PUT', 'DELETE') then return; end if;     -- reads are not counted (and run read-only)
  if current_setting('transaction_read_only', true) = 'on' then return; end if;  -- calls to read-only functions can't be counted here (see 1d)
  v_ip := public.client_ip(v_headers::jsonb);
  v_who := coalesce(auth.uid()::text, 'ip:' || v_ip);
  select * into v_lim from public.request_limits where path = v_path;
  if v_lim is null then select * into v_lim from public.request_limits where path = '*'; v_path := '*'; end if;
  if v_lim is null then return; end if;
  select count(*) into v_n from public.request_hits h
    where h.who = v_who and h.path = v_path and h.at > now() - make_interval(secs => v_lim.per_seconds);
  if v_n >= v_lim.max_hits then
    raise sqlstate 'PGRST' using
      message = json_build_object('code', 'PT429', 'message', 'Too many requests. Wait a few minutes and try again.')::text,
      detail = json_build_object('status', 429, 'headers', json_build_object('Retry-After', '120'))::text;
  end if;
  insert into public.request_hits (who, path) values (v_who, v_path);
  if random() < 0.01 then delete from public.request_hits where at < now() - interval '1 day'; end if;
end $function$;

create or replace function public.promo_ip_hash(p_promo uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select md5((select salt from public.promo_secret) || p_promo::text ||
    public.client_ip(h::jsonb))
  from (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json h) s $function$;

notify pgrst, 'reload schema';
