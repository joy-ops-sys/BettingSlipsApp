-- Run once in Supabase → SQL Editor
-- Stores the sport the AI reads off each slip (NFL, CFB, NBA, CBB, NHL, UFC, …)
alter table entries add column if not exists sport text;
create index if not exists entries_date_idx on entries (date);
create index if not exists entries_name_idx on entries (lower(name));
