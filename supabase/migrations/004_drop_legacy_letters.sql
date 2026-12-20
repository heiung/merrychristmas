-- Migration: 004_drop_legacy_letters.sql
-- Purpose: Permanently drop the legacy 1:1 letters table & lookup RPC and clear
--          old rate-limit entries while keeping public.api_rate_limits and
--          public.check_and_increment_rate_limit intact for the Tree Wishes API (Ticket 14).

drop function if exists public.get_letter_by_slug(text);
drop table if exists public.letters;
delete from public.api_rate_limits;
