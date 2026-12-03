alter table public.inventory_batches
  add column if not exists status text not null default 'active',
  add column if not exists status_note text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.inventory_batches drop constraint if exists inventory_batches_status_check;
alter table public.inventory_batches add constraint inventory_batches_status_check
  check (status in ('active','quarantined','recalled','damaged'));
create index if not exists inventory_batches_facility_expiry_idx
  on public.inventory_batches (facility_id, expiry_date);

create or replace function public.set_inventory_batch_status(p_batch_id uuid,p_status text,p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_batch public.inventory_batches%rowtype;
  v_old jsonb;
  v_new jsonb;
begin
  if v_uid is null then raise exception 'Sesi login tidak valid'; end if;
  if p_status not in ('active','quarantined','recalled','damaged') then raise exception 'Status batch tidak valid'; end if;
  if p_status <> 'active' and nullif(btrim(coalesce(p_note,'')), '') is null then raise exception 'Alasan perubahan status wajib diisi'; end if;
  select * into v_profile from public.profiles where id=v_uid and active=true;
  if not found or v_profile.role not in ('admin','apoteker') then raise exception 'Hanya admin/apoteker aktif yang dapat mengubah status batch'; end if;
  select * into v_batch from public.inventory_batches where id=p_batch_id and facility_id=v_profile.facility_id for update;
  if not found then raise exception 'Batch tidak ditemukan pada fasilitas ini'; end if;
  if p_status='active' and v_batch.expiry_date is not null and v_batch.expiry_date<current_date then raise exception 'Batch kedaluwarsa tidak dapat diaktifkan kembali'; end if;
  v_old:=to_jsonb(v_batch);
  update public.inventory_batches set status=p_status,status_note=nullif(btrim(coalesce(p_note,'')),''),updated_at=now()
    where id=p_batch_id returning * into v_batch;
  v_new:=to_jsonb(v_batch);
  insert into public.audit_events(facility_id,table_name,record_id,action,actor_id,old_data,new_data,changed_columns)
    values(v_profile.facility_id,'inventory_batches',v_batch.id,'status_changed',v_uid,v_old,v_new,array['status','status_note','updated_at']);
  return jsonb_build_object('batch_id',v_batch.id,'status',v_batch.status);
end; $$;
revoke all on function public.set_inventory_batch_status(uuid,text,text) from public;
revoke all on function public.set_inventory_batch_status(uuid,text,text) from anon;
grant execute on function public.set_inventory_batch_status(uuid,text,text) to authenticated;
