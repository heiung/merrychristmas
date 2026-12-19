-- Migration: 001_create_letters.sql
-- Purpose: Secure storage for "Cây Thông Thư Giáng Sinh" letters and atomic API rate limiting.

create table if not exists public.letters (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  sender text not null,
  recipient text not null,
  body text not null,
  template text not null,
  created_at timestamptz not null default now(),
  constraint letters_slug_format_chk check (slug ~ '^[A-Za-z0-9_-]{12,32}$'),
  constraint letters_sender_len_chk check (char_length(btrim(sender)) between 1 and 60),
  constraint letters_recipient_len_chk check (char_length(btrim(recipient)) between 1 and 60),
  constraint letters_body_len_chk check (char_length(btrim(body)) between 1 and 1000),
  constraint letters_template_chk check (
    template in (
      'kraft',
      'ivory-gold',
      'snowfall',
      'velvet-red',
      'forest-green',
      'parchment'
    )
  )
);

create index if not exists idx_letters_slug on public.letters (slug);

alter table public.letters enable row level security;

-- Lock down direct table access for anonymous and authenticated clients.
-- Serverless API routes use the service_role key, which bypasses RLS.
revoke all on table public.letters from public, anon, authenticated;

-- Public lookup RPC returning only the single requested letter by slug.
create or replace function public.get_letter_by_slug(p_slug text)
returns table (
  slug text,
  sender text,
  recipient text,
  body text,
  template text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select l.slug, l.sender, l.recipient, l.body, l.template, l.created_at
  from public.letters l
  where p_slug ~ '^[A-Za-z0-9_-]{12,32}$'
    and l.slug = p_slug
  limit 1;
$$;

revoke all on function public.get_letter_by_slug(text) from public;
grant execute on function public.get_letter_by_slug(text) to anon, authenticated;

-- Fixed-window rate-limit table storing only salted SHA-256 key hashes (zero raw IPs).
create table if not exists public.api_rate_limits (
  key_hash text primary key,
  window_start timestamptz not null default now(),
  request_count integer not null default 1,
  constraint api_rate_limits_count_chk check (request_count >= 1)
);

alter table public.api_rate_limits enable row level security;

revoke all on table public.api_rate_limits from public, anon, authenticated;

-- Atomic fixed-window counter check & increment reserved exclusively for service_role.
create or replace function public.check_and_increment_rate_limit(
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window interval := make_interval(secs => greatest(p_window_seconds, 1));
  v_count integer;
begin
  if p_key_hash is null or char_length(p_key_hash) < 16 or char_length(p_key_hash) > 128 then
    return false;
  end if;

  insert into public.api_rate_limits (key_hash, window_start, request_count)
  values (p_key_hash, v_now, 1)
  on conflict (key_hash) do update
    set
      window_start = case
        when public.api_rate_limits.window_start + v_window <= v_now then v_now
        else public.api_rate_limits.window_start
      end,
      request_count = case
        when public.api_rate_limits.window_start + v_window <= v_now then 1
        else public.api_rate_limits.request_count + 1
      end
  returning request_count into v_count;

  return v_count <= greatest(p_limit, 1);
end;
$$;

revoke all on function public.check_and_increment_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.check_and_increment_rate_limit(text, integer, integer)
  to service_role;
