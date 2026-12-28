-- Mtaa Kicks Commerce Operations v1
-- Run in the EXISTING Garage Operations Supabase SQL Editor.
-- This adds billing, payment ledger, refunds, disputes, admin controls and inventory audit.
-- It does NOT pretend to process M-Pesa/card payments. Provider credentials + server Edge Functions
-- are required before any payment can be marked paid.

create extension if not exists pgcrypto;

-- Seller plans and subscription lifecycle.
create table if not exists public.mk_subscription_plans (
  id text primary key,
  name text not null,
  monthly_price_kes numeric(12,2) not null default 0 check(monthly_price_kes >= 0),
  max_active_listings integer,
  features jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.mk_subscription_plans(id,name,monthly_price_kes,max_active_listings,features)
values
 ('starter','Starter',0,5,'{"analytics":"basic","support":"standard"}'),
 ('growth','Growth',300,50,'{"analytics":"advanced","featured_listings":3,"support":"priority"}'),
 ('business','Business',600,200,'{"analytics":"advanced","featured_listings":10,"support":"priority","team_access":true}')
on conflict(id) do update set name=excluded.name,monthly_price_kes=excluded.monthly_price_kes,
 max_active_listings=excluded.max_active_listings,features=excluded.features;

create table if not exists public.mk_seller_subscriptions (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.duka_shops(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 plan_id text not null references public.mk_subscription_plans(id),
 status text not null default 'pending_payment'
   check(status in ('trialing','active','past_due','cancelled','expired','pending_payment')),
 billing_cycle text not null default 'monthly' check(billing_cycle in ('monthly','annual')),
 started_at timestamptz,
 current_period_start timestamptz,
 current_period_end timestamptz,
 cancelled_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists mk_seller_subscriptions_shop_idx on public.mk_seller_subscriptions(shop_id,status);
create unique index if not exists mk_one_current_subscription_per_shop
 on public.mk_seller_subscriptions(shop_id)
 where status in ('trialing','active','past_due','pending_payment');

-- Payment ledger: provider events are recorded by trusted server-side functions only.
create table if not exists public.mk_payment_transactions (
 id uuid primary key default gen_random_uuid(),
 order_id uuid references public.duka_orders(id) on delete set null,
 subscription_id uuid references public.mk_seller_subscriptions(id) on delete set null,
 shop_id uuid references public.duka_shops(id) on delete set null,
 customer_id uuid references auth.users(id) on delete set null,
 payer_phone text,
 provider text not null check(provider in ('mpesa','card','bank','cash','manual')),
 provider_reference text unique,
 amount numeric(12,2) not null check(amount > 0),
 currency text not null default 'KES',
 status text not null default 'initiated'
   check(status in ('initiated','pending','paid','failed','reversed','refunded')),
 provider_payload jsonb not null default '{}'::jsonb,
 paid_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists mk_payment_order_idx on public.mk_payment_transactions(order_id,created_at desc);
create index if not exists mk_payment_shop_idx on public.mk_payment_transactions(shop_id,created_at desc);

-- Refund requests and buyer/seller disputes.
create table if not exists public.mk_refund_requests (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.duka_orders(id) on delete cascade,
 customer_id uuid references auth.users(id) on delete set null,
 shop_id uuid references public.duka_shops(id) on delete cascade,
 reason text not null,
 requested_amount numeric(12,2) check(requested_amount is null or requested_amount > 0),
 status text not null default 'requested'
  check(status in ('requested','under_review','approved','rejected','refunded')),
 resolution_note text,
 reviewed_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.mk_disputes (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.duka_orders(id) on delete cascade,
 opened_by uuid not null references auth.users(id) on delete cascade,
 subject text not null,
 details text not null,
 status text not null default 'open'
  check(status in ('open','investigating','resolved','closed')),
 resolution text,
 assigned_to uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

-- Manual admin allow-list. Never expose a self-service admin registration.
create table if not exists public.mk_platform_admins (
 user_id uuid primary key references auth.users(id) on delete cascade,
 role text not null default 'admin' check(role in ('admin','support','finance')),
 created_at timestamptz not null default now()
);
create or replace function public.mk_is_platform_admin()
returns boolean language sql stable security definer
set search_path=public,pg_temp as $$
 select exists(select 1 from public.mk_platform_admins a where a.user_id=auth.uid())
$$;
revoke all on function public.mk_is_platform_admin() from public;
grant execute on function public.mk_is_platform_admin() to anon,authenticated;

-- Inventory movement ledger for traceable stock adjustments.
create table if not exists public.mk_inventory_movements (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.duka_shops(id) on delete cascade,
 product_id uuid not null references public.duka_products(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 movement_type text not null check(movement_type in ('opening','restock','sale','return','adjustment')),
 quantity_change integer not null check(quantity_change <> 0),
 note text,
 created_at timestamptz not null default now()
);
create index if not exists mk_inventory_product_idx on public.mk_inventory_movements(product_id,created_at desc);

-- Platform settings and event log.
create table if not exists public.mk_platform_settings (
 setting_key text primary key,
 setting_value jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default now(),
 updated_by uuid references auth.users(id) on delete set null
);
create table if not exists public.mk_audit_events (
 id bigint generated always as identity primary key,
 actor_id uuid references auth.users(id) on delete set null,
 event_type text not null,
 entity_type text not null,
 entity_id text,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists mk_audit_events_created_idx on public.mk_audit_events(created_at desc);

alter table public.mk_subscription_plans enable row level security;
alter table public.mk_seller_subscriptions enable row level security;
alter table public.mk_payment_transactions enable row level security;
alter table public.mk_refund_requests enable row level security;
alter table public.mk_disputes enable row level security;
alter table public.mk_platform_admins enable row level security;
alter table public.mk_inventory_movements enable row level security;
alter table public.mk_platform_settings enable row level security;
alter table public.mk_audit_events enable row level security;

drop policy if exists "mk plans public read" on public.mk_subscription_plans;
create policy "mk plans public read" on public.mk_subscription_plans
 for select to anon,authenticated using(is_active=true);

drop policy if exists "mk subscription owner read" on public.mk_seller_subscriptions;
create policy "mk subscription owner read" on public.mk_seller_subscriptions
 for select to authenticated using(owner_id=auth.uid() or public.mk_is_platform_admin());
drop policy if exists "mk subscription owner create" on public.mk_seller_subscriptions;
create policy "mk subscription owner create" on public.mk_seller_subscriptions
 for insert to authenticated with check(owner_id=auth.uid() and exists(
  select 1 from public.duka_shops s where s.id=shop_id and s.owner_id=auth.uid()));
drop policy if exists "mk subscription admin update" on public.mk_seller_subscriptions;
create policy "mk subscription admin update" on public.mk_seller_subscriptions
 for update to authenticated using(public.mk_is_platform_admin()) with check(public.mk_is_platform_admin());

drop policy if exists "mk payment customer or seller read" on public.mk_payment_transactions;
create policy "mk payment customer or seller read" on public.mk_payment_transactions
 for select to authenticated using(
  customer_id=auth.uid() or exists(select 1 from public.duka_shops s where s.id=shop_id and s.owner_id=auth.uid())
  or public.mk_is_platform_admin());

drop policy if exists "mk refund customer or seller read" on public.mk_refund_requests;
create policy "mk refund customer or seller read" on public.mk_refund_requests
 for select to authenticated using(customer_id=auth.uid()
  or exists(select 1 from public.duka_shops s where s.id=shop_id and s.owner_id=auth.uid())
  or public.mk_is_platform_admin());
drop policy if exists "mk refund customer create" on public.mk_refund_requests;
create policy "mk refund customer create" on public.mk_refund_requests
 for insert to authenticated with check(customer_id=auth.uid() and exists(
  select 1 from public.duka_orders o where o.id=order_id and o.customer_id=auth.uid()));

drop policy if exists "mk dispute participants read" on public.mk_disputes;
create policy "mk dispute participants read" on public.mk_disputes
 for select to authenticated using(opened_by=auth.uid() or public.mk_is_platform_admin()
  or exists(select 1 from public.duka_orders o join public.duka_shops s on s.id=o.shop_id
    where o.id=order_id and s.owner_id=auth.uid()));
drop policy if exists "mk dispute customer create" on public.mk_disputes;
create policy "mk dispute customer create" on public.mk_disputes
 for insert to authenticated with check(opened_by=auth.uid() and exists(
  select 1 from public.duka_orders o where o.id=order_id and o.customer_id=auth.uid()));

drop policy if exists "mk admin list admins" on public.mk_platform_admins;
create policy "mk admin list admins" on public.mk_platform_admins
 for select to authenticated using(public.mk_is_platform_admin());
drop policy if exists "mk inventory owner read" on public.mk_inventory_movements;
create policy "mk inventory owner read" on public.mk_inventory_movements
 for select to authenticated using(exists(select 1 from public.duka_shops s
  where s.id=shop_id and s.owner_id=auth.uid()) or public.mk_is_platform_admin());
drop policy if exists "mk inventory owner insert" on public.mk_inventory_movements;
create policy "mk inventory owner insert" on public.mk_inventory_movements
 for insert to authenticated with check(actor_id=auth.uid() and exists(
  select 1 from public.duka_shops s where s.id=shop_id and s.owner_id=auth.uid()));
drop policy if exists "mk settings admin only" on public.mk_platform_settings;
create policy "mk settings admin only" on public.mk_platform_settings
 for all to authenticated using(public.mk_is_platform_admin()) with check(public.mk_is_platform_admin());
drop policy if exists "mk audit admin read" on public.mk_audit_events;
create policy "mk audit admin read" on public.mk_audit_events
 for select to authenticated using(public.mk_is_platform_admin());

grant select on public.mk_subscription_plans to anon,authenticated;
grant select,insert on public.mk_seller_subscriptions to authenticated;
grant update on public.mk_seller_subscriptions to authenticated;
grant select on public.mk_payment_transactions to authenticated;
grant select,insert on public.mk_refund_requests to authenticated;
grant select,insert on public.mk_disputes to authenticated;
grant select on public.mk_platform_admins to authenticated;
grant select,insert on public.mk_inventory_movements to authenticated;
grant select,insert,update,delete on public.mk_platform_settings to authenticated;
grant select on public.mk_audit_events to authenticated;

-- IMPORTANT: payment transaction inserts/updates are intentionally not granted to browsers.
-- Trusted Supabase Edge Functions using the server-side service role must process provider callbacks.
-- Admin bootstrap: after you have signed in to Mtaa Kicks, replace the UUID below with your auth.users.id:
-- insert into public.mk_platform_admins(user_id,role) values ('YOUR-AUTH-USER-UUID','admin');

-- Admin-only moderation and case resolution permissions.
drop policy if exists "mk verification admin update" on public.mk_seller_verifications;
create policy "mk verification admin update" on public.mk_seller_verifications
 for update to authenticated using(public.mk_is_platform_admin())
 with check(public.mk_is_platform_admin());
drop policy if exists "mk refund admin update" on public.mk_refund_requests;
create policy "mk refund admin update" on public.mk_refund_requests
 for update to authenticated using(public.mk_is_platform_admin())
 with check(public.mk_is_platform_admin());
drop policy if exists "mk dispute admin update" on public.mk_disputes;
create policy "mk dispute admin update" on public.mk_disputes
 for update to authenticated using(public.mk_is_platform_admin())
 with check(public.mk_is_platform_admin());
grant update on public.mk_seller_verifications,public.mk_refund_requests,public.mk_disputes to authenticated;

-- Allow authorised platform staff to inspect marketplace operations.
drop policy if exists "mk admin read shops" on public.duka_shops;
create policy "mk admin read shops" on public.duka_shops
 for select to authenticated using(public.mk_is_platform_admin());
drop policy if exists "mk admin read products" on public.duka_products;
create policy "mk admin read products" on public.duka_products
 for select to authenticated using(public.mk_is_platform_admin());
drop policy if exists "mk admin read orders" on public.duka_orders;
create policy "mk admin read orders" on public.duka_orders
 for select to authenticated using(public.mk_is_platform_admin());
drop policy if exists "mk admin read order items" on public.duka_order_items;
create policy "mk admin read order items" on public.duka_order_items
 for select to authenticated using(public.mk_is_platform_admin());
drop policy if exists "mk verification admin read" on public.mk_seller_verifications;
create policy "mk verification admin read" on public.mk_seller_verifications
 for select to authenticated using(public.mk_is_platform_admin());
grant select on public.duka_shops,public.duka_products,public.duka_orders,public.duka_order_items to authenticated;
grant update on public.mk_seller_verifications to authenticated;
