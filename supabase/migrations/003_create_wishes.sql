-- Migration: 003_create_wishes.sql
-- Purpose: Secure storage and atomic slot-allocating RPC for "Lời chúc" wishes (Ticket 07).

create table if not exists public.wishes (
  id uuid primary key default gen_random_uuid(),
  tree_id uuid not null references public.trees(id) on delete cascade,
  slot smallint not null,
  guest_name text,
  body text not null,
  template text not null,
  device_hash text not null default '',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint wishes_slot_range_chk check (slot between 0 and 13),
  constraint wishes_guest_name_len_chk check (
    guest_name is null or char_length(btrim(guest_name)) between 1 and 60
  ),
  constraint wishes_body_len_chk check (char_length(body) between 1 and 5000),
  constraint wishes_template_chk check (
    template in (
      'kraft',
      'ivory-gold',
      'snowfall',
      'velvet-red',
      'forest-green',
      'parchment'
    )
  ),
  constraint wishes_tree_slot_uniq unique (tree_id, slot)
);

create index if not exists idx_wishes_tree_slot on public.wishes (tree_id, slot);
create index if not exists idx_wishes_tree_device
  on public.wishes (tree_id, device_hash)
  where device_hash <> '';

alter table public.wishes enable row level security;

-- Lock down direct table access for anonymous and authenticated clients.
-- Serverless API routes use the service_role key, which bypasses RLS.
revoke all on table public.wishes from public, anon, authenticated;

-- Atomic per-tree wish insertion: locks the tree row, checks capacity (14) and
-- optional per-device limit, allocates the smallest free slot (0..13), inserts
-- the wish, and returns ONLY public envelope metadata (never body or device_hash).
create or replace function public.insert_wish(
  p_tree_slug text,
  p_guest_name text,
  p_body text,
  p_template text,
  p_device_hash text default '',
  p_max_capacity integer default 14,
  p_max_per_device integer default null,
  p_created_at timestamptz default null
)
returns table (
  status text,
  id uuid,
  slot smallint,
  guest_name text,
  template text,
  created_at timestamptz,
  device_wish_count integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tree_id uuid;
  v_total_count integer;
  v_device_count integer := 0;
  v_next_slot smallint;
  v_capacity integer := least(greatest(coalesce(p_max_capacity, 14), 1), 14);
  v_device_hash text := coalesce(p_device_hash, '');
  v_created_at timestamptz := coalesce(p_created_at, now());
  v_id uuid;
  v_slot smallint;
  v_guest_name text;
  v_template text;
  v_inserted_at timestamptz;
begin
  -- Serialize concurrent wish submissions targeting the same Tree.
  select t.id
  into v_tree_id
  from public.trees t
  where t.slug = p_tree_slug
  for update;

  if not found then
    return query
      select
        'not_found'::text,
        null::uuid,
        null::smallint,
        null::text,
        null::text,
        null::timestamptz,
        0;
    return;
  end if;

  select count(*)::integer
  into v_total_count
  from public.wishes w
  where w.tree_id = v_tree_id;

  if v_total_count >= v_capacity then
    return query
      select
        'tree_full'::text,
        null::uuid,
        null::smallint,
        null::text,
        null::text,
        null::timestamptz,
        0;
    return;
  end if;

  if v_device_hash <> '' then
    select count(*)::integer
    into v_device_count
    from public.wishes w
    where w.tree_id = v_tree_id
      and w.device_hash = v_device_hash;

    if p_max_per_device is not null and v_device_count >= p_max_per_device then
      return query
        select
          'device_limit'::text,
          null::uuid,
          null::smallint,
          null::text,
          null::text,
          null::timestamptz,
          v_device_count;
      return;
    end if;
  end if;

  select gs::smallint
  into v_next_slot
  from generate_series(0, v_capacity - 1) as gs
  where not exists (
    select 1
    from public.wishes w
    where w.tree_id = v_tree_id
      and w.slot = gs
  )
  order by gs asc
  limit 1;

  if v_next_slot is null then
    return query
      select
        'tree_full'::text,
        null::uuid,
        null::smallint,
        null::text,
        null::text,
        null::timestamptz,
        v_device_count;
    return;
  end if;

  insert into public.wishes as w (
    tree_id,
    slot,
    guest_name,
    body,
    template,
    device_hash,
    created_at
  )
  values (
    v_tree_id,
    v_next_slot,
    p_guest_name,
    p_body,
    p_template,
    v_device_hash,
    v_created_at
  )
  returning
    w.id,
    w.slot,
    w.guest_name,
    w.template,
    w.created_at
  into
    v_id,
    v_slot,
    v_guest_name,
    v_template,
    v_inserted_at;

  return query
    select
      'ok'::text,
      v_id,
      v_slot,
      v_guest_name,
      v_template,
      v_inserted_at,
      case when v_device_hash <> '' then v_device_count + 1 else 0 end;
end;
$$;

revoke all on function public.insert_wish(text, text, text, text, text, integer, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.insert_wish(text, text, text, text, text, integer, integer, timestamptz)
  to service_role;
