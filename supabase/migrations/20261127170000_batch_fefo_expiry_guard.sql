-- Prevent expired stock from being issued through the database RPC, not only the UI.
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
as $$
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
  if p_quantity is null or p_quantity <= 0 then raise exception 'Jumlah pengeluaran harus lebih dari nol'; end if;
  if p_issue_date is null or p_issue_date > current_date then raise exception 'Tanggal pengeluaran tidak valid'; end if;
  if nullif(trim(p_recipient),'') is null then raise exception 'Tujuan atau penerima wajib diisi'; end if;
  perform 1 from public.stock_locations where id=p_location_id and facility_id=v_profile.facility_id and is_active for update;
  if not found then raise exception 'Lokasi asal tidak valid atau tidak aktif'; end if;
  select * into v_item from public.inventory_items where id=p_item_id and facility_id=v_profile.facility_id and is_active;
  if not found then raise exception 'Master barang tidak valid'; end if;
  select * into v_batch from public.inventory_batches where id=p_batch_id and facility_id=v_profile.facility_id and item_id=p_item_id for update;
  if not found then raise exception 'Batch tidak valid untuk barang ini'; end if;
  if v_batch.expiry_date is not null and v_batch.expiry_date < p_issue_date then
    raise exception 'Batch % telah kedaluwarsa pada %. Pengeluaran ditolak.',v_batch.batch_number,v_batch.expiry_date;
  end if;
  select coalesce(sum(current_quantity),0) into v_balance
  from public.v_stock_balances
  where facility_id=v_profile.facility_id and location_id=p_location_id and item_id=p_item_id and batch_id=p_batch_id;
  if v_balance < p_quantity then raise exception 'Stok tidak mencukupi. Tersedia: % %',v_balance,v_item.base_unit; end if;
  insert into public.inventory_transactions(id,facility_id,location_id,item_id,batch_id,transaction_type,quantity_delta,unit,transaction_date,source_type,source_id,notes,created_by)
  values(v_tx,v_profile.facility_id,p_location_id,p_item_id,p_batch_id,'pengeluaran',-p_quantity,v_item.base_unit,p_issue_date::timestamptz,'manual_issue',v_tx,
    'Penerima: '||trim(p_recipient)||case when nullif(trim(p_notes),'') is not null then ' | '||trim(p_notes) else '' end,v_uid);
  return jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity,'balance_after',v_balance-p_quantity,'status','posted');
end;
$$;

comment on function private.post_manual_issue(uuid,uuid,uuid,numeric,date,text,text)
is 'Posts facility-scoped manual issues with locked batch balance checks and rejects expired batches.';
