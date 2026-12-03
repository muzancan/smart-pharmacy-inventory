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


-- Enforce batch eligibility at the database boundary, not only in the UI.
create or replace function private.post_manual_issue(
  p_location_id uuid,
  p_item_id uuid,
  p_batch_id uuid,
  p_quantity numeric,
  p_issue_date date,
  p_recipient text,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_item public.inventory_items%rowtype;
  v_batch public.inventory_batches%rowtype;
  v_balance numeric;
  v_tx uuid := gen_random_uuid();
begin
  if v_uid is null then raise exception 'Sesi login tidak valid'; end if;
  select * into v_profile from public.profiles where id=v_uid and active=true;
  if not found or v_profile.role not in ('admin','apoteker','petugas_gudang') then
    raise exception 'Akun tidak memiliki hak mencatat pengeluaran';
  end if;
  if p_quantity is null or p_quantity<=0 then raise exception 'Jumlah pengeluaran harus lebih dari nol'; end if;
  if p_issue_date is null or p_issue_date>current_date then raise exception 'Tanggal pengeluaran tidak valid'; end if;
  if nullif(trim(p_recipient),'') is null then raise exception 'Tujuan atau penerima wajib diisi'; end if;
  perform 1 from public.stock_locations where id=p_location_id and facility_id=v_profile.facility_id and is_active for update;
  if not found then raise exception 'Lokasi asal tidak valid atau tidak aktif'; end if;
  select * into v_item from public.inventory_items where id=p_item_id and facility_id=v_profile.facility_id and is_active;
  if not found then raise exception 'Master barang tidak valid'; end if;
  select * into v_batch from public.inventory_batches where id=p_batch_id and facility_id=v_profile.facility_id and item_id=p_item_id for update;
  if not found then raise exception 'Batch tidak valid untuk barang ini'; end if;
  if v_batch.status <> 'active' then raise exception 'Batch tidak aktif untuk pengeluaran: %',v_batch.status; end if;
  if v_batch.expiry_date is null then raise exception 'Tanggal kedaluwarsa batch belum dicatat'; end if;
  if v_batch.expiry_date<p_issue_date then raise exception 'Batch sudah kedaluwarsa pada tanggal pengeluaran'; end if;
  select coalesce(sum(current_quantity),0) into v_balance
  from public.v_stock_balances
  where facility_id=v_profile.facility_id and location_id=p_location_id and item_id=p_item_id and batch_id=p_batch_id;
  if v_balance<p_quantity then raise exception 'Stok tidak mencukupi. Tersedia: % %',v_balance,v_item.base_unit; end if;
  insert into public.inventory_transactions(id,facility_id,location_id,item_id,batch_id,transaction_type,quantity_delta,unit,transaction_date,source_type,source_id,notes,created_by)
  values(v_tx,v_profile.facility_id,p_location_id,p_item_id,p_batch_id,'pengeluaran',-p_quantity,v_item.base_unit,p_issue_date::timestamptz,'manual_issue',v_tx,
    'Penerima: '||trim(p_recipient)||case when nullif(trim(p_notes),'') is not null then ' | '||trim(p_notes) else '' end,v_uid);
  return jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity,'balance_after',v_balance-p_quantity,'status','posted');
end;
$function$;
