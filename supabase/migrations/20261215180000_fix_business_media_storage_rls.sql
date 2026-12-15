-- Fix storage RLS: bare "name" resolved to businesses.name instead of storage.objects.name,
-- so every upload was denied even for the logged-in owner.

drop policy if exists business_media_storage_read on storage.objects;
drop policy if exists business_media_storage_insert on storage.objects;
drop policy if exists business_media_storage_update on storage.objects;
drop policy if exists business_media_storage_delete on storage.objects;

create policy business_media_storage_read on storage.objects
for select to anon, authenticated
using (
  bucket_id = 'business-media'
  and (
    exists (
      select 1 from public.businesses member_business
      where member_business.id::text = (string_to_array(objects.name, '/'))[1]
        and public.is_business_member(member_business.id)
    )
    or exists (
      select 1 from public.businesses published
      where published.id::text = (string_to_array(objects.name, '/'))[1]
        and published.active and published.status = 'approved'
    )
  )
);

create policy business_media_storage_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'business-media'
  and exists (
    select 1 from public.businesses owner_business
    where owner_business.id::text = (string_to_array(objects.name, '/'))[1]
      and public.is_business_member(owner_business.id)
  )
);

create policy business_media_storage_update on storage.objects
for update to authenticated
using (
  bucket_id = 'business-media'
  and exists (
    select 1 from public.businesses owner_business
    where owner_business.id::text = (string_to_array(objects.name, '/'))[1]
      and public.is_business_member(owner_business.id)
  )
)
with check (
  bucket_id = 'business-media'
  and exists (
    select 1 from public.businesses owner_business
    where owner_business.id::text = (string_to_array(objects.name, '/'))[1]
      and public.is_business_member(owner_business.id)
  )
);

create policy business_media_storage_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'business-media'
  and exists (
    select 1 from public.businesses owner_business
    where owner_business.id::text = (string_to_array(objects.name, '/'))[1]
      and public.is_business_member(owner_business.id)
  )
);
