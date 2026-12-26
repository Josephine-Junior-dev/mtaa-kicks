-- Mtaa Kicks extension for the existing Duka tables in Garage Operations.
-- Run once in Supabase SQL Editor. Does not create a new Supabase project.
alter table public.duka_products add column if not exists shoe_size text;
alter table public.duka_products add column if not exists shoe_condition text not null default 'Mitumba - good condition';
alter table public.duka_products add column if not exists gender text;
create index if not exists duka_products_shop_category_idx on public.duka_products(shop_id, category);
