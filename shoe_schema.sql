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
