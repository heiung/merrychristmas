-- Migration: 005_grant_service_role.sql
-- Purpose: Explicitly grant the API's service_role the table privileges it needs.
--          Newer Supabase projects no longer auto-grant table privileges on the
--          public schema to API roles, so without this every direct read/write
--          on trees/wishes fails with "permission denied" (RLS bypass alone is
--          not enough). anon/authenticated stay fully revoked.

grant usage on schema public to service_role;

grant select, insert on table public.trees to service_role;
grant select, update on table public.wishes to service_role;
