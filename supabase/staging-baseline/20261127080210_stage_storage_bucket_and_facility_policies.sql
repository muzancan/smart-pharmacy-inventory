-- STAGING ONLY. Creates a private test bucket and facility-scoped policies.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('sbbk-documents','sbbk-documents',false,15728640,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set name=excluded.name, public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

create policy sbbk_storage_read on storage.objects for select to authenticated
using (bucket_id='sbbk-documents' and exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and (storage.foldername(objects.name))[1]=p.facility_id::text));

create policy sbbk_storage_insert on storage.objects for insert to authenticated
with check (bucket_id='sbbk-documents' and exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role=any(array['admin','apoteker','petugas_gudang']::text[]) and (storage.foldername(objects.name))[1]=p.facility_id::text));
