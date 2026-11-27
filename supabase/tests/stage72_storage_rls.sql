-- Stage 7.2 Storage RLS isolation test. Transaction rolls back synthetic metadata.
begin;
select set_config('request.jwt.claim.sub',
  (select id::text from public.profiles where active=true and role='admin' order by created_at limit 1),true);
insert into storage.objects(id,bucket_id,name,owner,metadata)
select gen_random_uuid(),'sbbk-documents',p.facility_id::text||'/stage72-test/own-'||gen_random_uuid()||'.pdf',
       p.id,'{"mimetype":"application/pdf","size":123}'::jsonb
from public.profiles p where p.id=auth.uid() and p.active=true and p.role='admin';
insert into storage.objects(id,bucket_id,name,owner,metadata)
select gen_random_uuid(),'sbbk-documents','00000000-0000-0000-0000-000000000001/stage72-test/foreign-'||gen_random_uuid()||'.pdf',
       p.id,'{"mimetype":"application/pdf","size":123}'::jsonb
from public.profiles p where p.id=auth.uid() and p.active=true and p.role='admin';
set local role authenticated;
select
  (count(*) filter(where name like (select facility_id::text||'/%' from public.profiles where id=auth.uid())))=1
    as own_facility_object_visible,
  (count(*) filter(where name like '00000000-0000-0000-0000-000000000001/%'))=0
    as foreign_facility_object_hidden
from storage.objects where bucket_id='sbbk-documents';
rollback;
