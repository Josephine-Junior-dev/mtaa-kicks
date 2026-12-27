-- Mtaa Kicks customer, trust, gallery and fulfilment upgrade.
-- Run in the existing Garage Operations project SQL Editor.
-- Payments are intentionally NOT enabled by this migration.

alter table public.duka_orders
  add column if not exists customer_id uuid references auth.users(id) on delete set null,
  add column if not exists tracking_number text,
  add column if not exists tracking_carrier text,
  add column if not exists tracking_url text,
  add column if not exists shipped_at timestamptz,
  add column if not exists delivered_at timestamptz;

alter table public.duka_shops
  add column if not exists verification_status text not null default 'unverified'
    check (verification_status in ('unverified','pending','verified','rejected'));

create index if not exists duka_orders_customer_id_idx
  on public.duka_orders(customer_id, created_at desc);

create table if not exists public.mk_customer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  country text,
  city text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mk_product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.duka_products(id) on delete cascade,
  shop_id uuid not null references public.duka_shops(id) on delete cascade,
  image_url text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists mk_product_images_product_idx
  on public.mk_product_images(product_id, sort_order);

create table if not exists public.mk_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.duka_products(id) on delete cascade,
  shop_id uuid not null references public.duka_shops(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid references public.duka_orders(id) on delete set null,
  rating integer not null check (rating between 1 and 5),
  review_text text,
  created_at timestamptz not null default now(),
  unique(product_id, customer_id)
);
create index if not exists mk_reviews_product_idx
  on public.mk_reviews(product_id, created_at desc);

create table if not exists public.mk_seller_verifications (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.duka_shops(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null,
  contact_name text not null,
  contact_phone text not null,
  evidence_note text,
  status text not null default 'pending'
    check (status in ('pending','verified','rejected')),
  reviewer_note text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists mk_seller_verifications_shop_idx
  on public.mk_seller_verifications(shop_id, submitted_at desc);

alter table public.mk_customer_profiles enable row level security;
alter table public.mk_product_images enable row level security;
alter table public.mk_reviews enable row level security;
alter table public.mk_seller_verifications enable row level security;

drop policy if exists "mk profile own read" on public.mk_customer_profiles;
create policy "mk profile own read" on public.mk_customer_profiles
for select to authenticated using (user_id = auth.uid());
drop policy if exists "mk profile own insert" on public.mk_customer_profiles;
create policy "mk profile own insert" on public.mk_customer_profiles
for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "mk profile own update" on public.mk_customer_profiles;
create policy "mk profile own update" on public.mk_customer_profiles
for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "mk product images public read" on public.mk_product_images;
create policy "mk product images public read" on public.mk_product_images
for select to anon, authenticated using (true);
drop policy if exists "mk seller image insert" on public.mk_product_images;
create policy "mk seller image insert" on public.mk_product_images
for insert to authenticated with check (
  exists(select 1 from public.duka_shops s where s.id=shop_id and s.owner_id=auth.uid())
);
drop policy if exists "mk seller image delete" on public.mk_product_images;
create policy "mk seller image delete" on public.mk_product_images
for delete to authenticated using (
  exists(select 1 from public.duka_shops s where s.id=shop_id and s.owner_id=auth.uid())
);

drop policy if exists "mk reviews public read" on public.mk_reviews;
create policy "mk reviews public read" on public.mk_reviews
for select to anon, authenticated using (true);
drop policy if exists "mk customer review insert" on public.mk_reviews;
create policy "mk customer review insert" on public.mk_reviews
for insert to authenticated with check (
  customer_id=auth.uid()
  and exists(select 1 from public.duka_orders o
    where o.id=order_id and o.customer_id=auth.uid() and o.shop_id=mk_reviews.shop_id
      and o.status in ('completed','delivered'))
  and exists(select 1 from public.duka_order_items i
    where i.order_id=mk_reviews.order_id and i.product_id=mk_reviews.product_id)
);
drop policy if exists "mk customer review update" on public.mk_reviews;
create policy "mk customer review update" on public.mk_reviews
for update to authenticated using (customer_id=auth.uid())
with check (customer_id=auth.uid());

drop policy if exists "mk seller verification read" on public.mk_seller_verifications;
create policy "mk seller verification read" on public.mk_seller_verifications
for select to authenticated using (owner_id=auth.uid());
drop policy if exists "mk seller verification submit" on public.mk_seller_verifications;
create policy "mk seller verification submit" on public.mk_seller_verifications
for insert to authenticated with check (
  owner_id=auth.uid()
  and exists(select 1 from public.duka_shops s where s.id=shop_id and s.owner_id=auth.uid())
);

drop policy if exists "mk customer order read" on public.duka_orders;
create policy "mk customer order read" on public.duka_orders
for select to authenticated using (customer_id=auth.uid());

grant select on public.mk_product_images, public.mk_reviews to anon, authenticated;
grant insert, delete on public.mk_product_images to authenticated;
grant select, insert, update on public.mk_customer_profiles to authenticated;
grant select, insert, update on public.mk_reviews to authenticated;
grant select, insert on public.mk_seller_verifications to authenticated;
grant select, update on public.duka_orders to authenticated;

-- Let customers read only the line items belonging to their own orders.
drop policy if exists "mk customer own order items" on public.duka_order_items;
create policy "mk customer own order items" on public.duka_order_items
for select to authenticated using (
  exists(select 1 from public.duka_orders o
    where o.id=order_id and o.customer_id=auth.uid())
);
grant select on public.duka_order_items to authenticated;

-- Admin approval is a deliberate manual trust decision. After reviewing a
-- request, an authorised administrator can set:
-- update public.mk_seller_verifications set status='verified', reviewed_at=now()
-- where id='<request UUID>';
-- update public.duka_shops set verification_status='verified'
-- where id='<shop UUID>';
