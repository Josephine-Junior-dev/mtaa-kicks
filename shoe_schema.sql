-- Mtaa Kicks extension for the existing Duka tables in Garage Operations.
-- Run once in Supabase SQL Editor. Does not create a new Supabase project.
alter table public.duka_products add column if not exists shoe_size text;
alter table public.duka_products add column if not exists shoe_condition text not null default 'Mitumba - good condition';
alter table public.duka_products add column if not exists gender text;
create index if not exists duka_products_shop_category_idx on public.duka_products(shop_id, category);


-- Public shoe photo storage for Mtaa Kicks.
-- Files are stored under: <authenticated-user-id>/<shop-id>/<filename>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'mtaa-kicks-shoes',
  'mtaa-kicks-shoes',
  true,
  8388608,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Mtaa Kicks public photo viewing" on storage.objects;
create policy "Mtaa Kicks public photo viewing"
on storage.objects for select
to public
using (bucket_id = 'mtaa-kicks-shoes');

drop policy if exists "Mtaa Kicks seller photo upload" on storage.objects;
create policy "Mtaa Kicks seller photo upload"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'mtaa-kicks-shoes'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Mtaa Kicks seller photo update" on storage.objects;
create policy "Mtaa Kicks seller photo update"
on storage.objects for update
to authenticated
using (
  bucket_id = 'mtaa-kicks-shoes'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'mtaa-kicks-shoes'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Mtaa Kicks seller photo delete" on storage.objects;
create policy "Mtaa Kicks seller photo delete"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'mtaa-kicks-shoes'
  and (storage.foldername(name))[1] = auth.uid()::text
);


-- Full Mtaa Kicks SaaS upgrade: multiple independent sellers, inventory,
-- shop profiles, product highlights, order management and photo storage.
alter table public.duka_shops add column if not exists description text;
create unique index if not exists duka_shops_one_shop_per_owner
  on public.duka_shops(owner_id);
create index if not exists duka_shops_slug_idx on public.duka_shops(slug);

alter table public.duka_products add column if not exists brand text;
alter table public.duka_products add column if not exists is_featured boolean not null default false;
alter table public.duka_products add column if not exists sku text;
create index if not exists duka_products_active_created_idx
  on public.duka_products(is_active, created_at desc);
create index if not exists duka_products_shop_stock_idx
  on public.duka_products(shop_id, stock_qty);

alter table public.duka_orders add column if not exists order_number text;
alter table public.duka_orders add column if not exists source text not null default 'website';
create unique index if not exists duka_orders_order_number_idx
  on public.duka_orders(order_number) where order_number is not null;
create index if not exists duka_orders_shop_created_idx
  on public.duka_orders(shop_id, created_at desc);

-- Public catalogue access; each seller can manage only their own records.
drop policy if exists "public can view shops" on public.duka_shops;
create policy "public can view shops" on public.duka_shops
for select to anon, authenticated using (true);

drop policy if exists "public can view active products" on public.duka_products;
create policy "public can view active products" on public.duka_products
for select to anon, authenticated using (is_active = true);

alter table public.duka_orders add column if not exists notes text;

-- Public order intake is limited to valid shop IDs. Sellers retain full
-- owner-scoped access to their own orders and order items.
drop policy if exists "public can place orders" on public.duka_orders;
create policy "public can place orders" on public.duka_orders
for insert to anon, authenticated
with check (exists (select 1 from public.duka_shops s where s.id = shop_id));

drop policy if exists "public can add order items" on public.duka_order_items;
create policy "public can add order items" on public.duka_order_items
for insert to anon, authenticated
with check (exists (select 1 from public.duka_orders o where o.id = order_id));

-- Photo bucket. Public read is needed for storefront product images;
-- upload/delete is restricted to the authenticated user's own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mtaa-kicks-shoes','mtaa-kicks-shoes',true,8388608,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true,file_size_limit=8388608,
  allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "Mtaa Kicks public photo viewing" on storage.objects;
create policy "Mtaa Kicks public photo viewing" on storage.objects
for select to public using (bucket_id='mtaa-kicks-shoes');

drop policy if exists "Mtaa Kicks seller photo upload" on storage.objects;
create policy "Mtaa Kicks seller photo upload" on storage.objects
for insert to authenticated with check (
 bucket_id='mtaa-kicks-shoes' and (storage.foldername(name))[1]=auth.uid()::text
);

drop policy if exists "Mtaa Kicks seller photo update" on storage.objects;
create policy "Mtaa Kicks seller photo update" on storage.objects
for update to authenticated using (
 bucket_id='mtaa-kicks-shoes' and (storage.foldername(name))[1]=auth.uid()::text
) with check (
 bucket_id='mtaa-kicks-shoes' and (storage.foldername(name))[1]=auth.uid()::text
);

drop policy if exists "Mtaa Kicks seller photo delete" on storage.objects;
create policy "Mtaa Kicks seller photo delete" on storage.objects
for delete to authenticated using (
 bucket_id='mtaa-kicks-shoes' and (storage.foldername(name))[1]=auth.uid()::text
);

grant select on public.duka_orders,public.duka_order_items to authenticated;
grant insert on public.duka_orders,public.duka_order_items to anon,authenticated;
grant all on public.duka_orders,public.duka_order_items to authenticated;


-- Strict product-type separation: Mtaa Kicks storefront/dashboard only
-- display records explicitly marked as shoe listings.
alter table public.duka_products
  add column if not exists is_shoe_listing boolean not null default false;

-- Preserve existing shoe listings only when they have shoe sizing data
-- and a recognised footwear category. General Duka stock stays excluded.
update public.duka_products
set is_shoe_listing = true
where shoe_size is not null
  and lower(coalesce(category,'')) in
    ('sneakers','ladies','men','kids','boots','sandals','official','sports','shoes','unisex')
  and is_shoe_listing = false;

create index if not exists duka_products_shoe_market_idx
  on public.duka_products(is_shoe_listing, is_active, created_at desc);


-- International seller profiles and local pricing.
alter table public.duka_shops add column if not exists country text not null default 'Kenya';
alter table public.duka_shops add column if not exists currency text not null default 'KES';
create index if not exists duka_shops_country_idx on public.duka_shops(country);


-- Google Maps pin/share link for each seller storefront.
alter table public.duka_shops add column if not exists maps_url text;
