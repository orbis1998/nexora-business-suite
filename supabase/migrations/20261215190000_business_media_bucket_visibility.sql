-- storage.buckets had RLS enabled with zero policies, so the Storage API could not
-- see "business-media" for authenticated uploads (client showed "Failed to fetch" / NoSuchBucket).

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm'
]::text[],
    public = false,
    file_size_limit = 20971520,
    updated_at = now()
where id = 'business-media';

drop policy if exists business_media_bucket_select on storage.buckets;

create policy business_media_bucket_select on storage.buckets
for select to anon, authenticated
using (id = 'business-media');
