-- Migration: 002_create_trees.sql
-- Purpose: Secure storage for "Cây lời chúc" trees (Ticket 05).

create table if not exists public.trees (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  owner_name text not null,
  greeting text not null default '',
  unlock_date date not null,
  owner_timezone text not null,
  unlock_at timestamptz not null,
  owner_secret_hash text not null,
  created_at timestamptz not null default now(),
  constraint trees_slug_format_chk check (slug ~ '^[A-Za-z0-9_-]{12,32}$'),
  constraint trees_owner_name_len_chk check (char_length(btrim(owner_name)) between 1 and 60),
  constraint trees_greeting_len_chk check (char_length(greeting) <= 300),
  constraint trees_owner_timezone_len_chk check (char_length(btrim(owner_timezone)) between 1 and 100),
  constraint trees_owner_secret_hash_chk check (owner_secret_hash ~ '^[a-f0-9]{64}$')
);

create index if not exists idx_trees_slug on public.trees (slug);

alter table public.trees enable row level security;

-- Lock down direct table access for anonymous and authenticated clients.
-- Serverless API routes use the service_role key, which bypasses RLS.
revoke all on table public.trees from public, anon, authenticated;
