-- SENAPHARM: append-only inventory ledger and controlled reversal
-- Applied to Supabase project xfedlqcrppdtsxmwabpb on 2026-11-27.
-- Re-run only through the project's migration workflow after checking migration history.

alter table public.inventory_transactions
  add column if not exists reversal_of_id uuid,
  add column if not exists reversal_reason text;

do $migration$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.inventory_transactions'::regclass and conname='inventory_transactions_reversal_of_id_fkey') then
    alter table public.inventory_transactions add constraint inventory_transactions_reversal_of_id_fkey
      foreign key (reversal_of_id) references public.inventory_transactions(id);
  end if;
end
$migration$;

create unique index if not exists inventory_transactions_one_reversal_per_original
  on public.inventory_transactions(reversal_of_id)
  where reversal_of_id is not null;

alter table public.inventory_transactions
  drop constraint if exists inventory_transactions_transaction_type_check;

alter table public.inventory_transactions
  add constraint inventory_transactions_transaction_type_check
  check (transaction_type = any (array[
    'saldo_awal','penerimaan','pengeluaran','penyesuaian','retur','reversal'
  ]));

alter table public.inventory_transactions
  drop constraint if exists inventory_transactions_reversal_metadata_check;
alter table public.inventory_transactions
  add constraint inventory_transactions_reversal_metadata_check
  check (
    (transaction_type = 'reversal' and reversal_of_id is not null and nullif(trim(reversal_reason),'') is not null)
    or
    (transaction_type <> 'reversal' and reversal_of_id is null and reversal_reason is null)
  );

create or replace function private.prevent_inventory_transaction_mutation()
returns trigger language plpgsql set search_path = ''
as $function$
begin
  raise exception 'Transaksi persediaan bersifat permanen. Gunakan mekanisme reversal untuk koreksi.';
end;
$function$;

drop trigger if exists trg_inventory_transactions_no_update_delete on public.inventory_transactions;
create trigger trg_inventory_transactions_no_update_delete
before update or delete on public.inventory_transactions
for each row execute function private.prevent_inventory_transaction_mutation();

drop trigger if exists trg_inventory_transactions_no_truncate on public.inventory_transactions;
create trigger trg_inventory_transactions_no_truncate
before truncate on public.inventory_transactions
for each statement execute function private.prevent_inventory_transaction_mutation();

create or replace function private.validate_inventory_transaction_reversal()
returns trigger language plpgsql set search_path = ''
as $function$
declare v_original public.inventory_transactions%rowtype;
begin
  if new.transaction_type <> 'reversal' then return new; end if;
  select * into v_original from public.inventory_transactions
  where id = new.reversal_of_id for update;
  if not found then raise exception 'Transaksi asal untuk reversal tidak ditemukan'; end if;
  if v_original.transaction_type = 'reversal' or v_original.reversal_of_id is not null then
    raise exception 'Reversal berantai tidak diperbolehkan';
  end if;
  if new.facility_id <> v_original.facility_id
     or new.location_id <> v_original.location_id
     or new.item_id <> v_original.item_id
     or new.batch_id <> v_original.batch_id
     or new.unit <> v_original.unit
     or new.quantity_delta <> -v_original.quantity_delta
     or new.source_type <> 'reversal'
     or new.source_id <> v_original.id then
    raise exception 'Data reversal tidak sesuai dengan transaksi asal';
  end if;
  if nullif(trim(new.reversal_reason),'') is null then
    raise exception 'Alasan reversal wajib diisi';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_validate_inventory_transaction_reversal on public.inventory_transactions;
create trigger trg_validate_inventory_transaction_reversal
before insert on public.inventory_transactions
for each row execute function private.validate_inventory_transaction_reversal();

create or replace function private.reverse_inventory_transaction(p_transaction_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_original public.inventory_transactions%rowtype;
  v_balance numeric;
  v_reversal_id uuid := gen_random_uuid();
begin
  if v_uid is null then raise exception 'Sesi login tidak valid'; end if;
  select * into v_profile from public.profiles where id=v_uid and active=true;
  if not found or v_profile.role not in ('admin','apoteker') then
    raise exception 'Hanya admin atau apoteker aktif yang dapat melakukan reversal';
  end if;
  if nullif(trim(p_reason),'') is null or length(trim(p_reason)) < 10 then
    raise exception 'Alasan reversal wajib diisi minimal 10 karakter';
  end if;
  select * into v_original from public.inventory_transactions
  where id=p_transaction_id and facility_id=v_profile.facility_id for update;
  if not found then raise exception 'Transaksi tidak ditemukan pada fasilitas aktif'; end if;
  if v_original.transaction_type='reversal' or v_original.reversal_of_id is not null then
    raise exception 'Transaksi reversal tidak dapat dibalik kembali';
  end if;
  if exists(select 1 from public.inventory_transactions where reversal_of_id=v_original.id) then
    raise exception 'Transaksi ini sudah memiliki reversal';
  end if;
  perform 1 from public.stock_locations
  where id=v_original.location_id and facility_id=v_original.facility_id and is_active=true for update;
  if not found then raise exception 'Lokasi transaksi tidak valid atau tidak aktif'; end if;
  select coalesce(sum(current_quantity),0) into v_balance from public.v_stock_balances
  where facility_id=v_original.facility_id and location_id=v_original.location_id
    and item_id=v_original.item_id and batch_id=v_original.batch_id;
  if v_original.quantity_delta > 0 and v_balance < v_original.quantity_delta then
    raise exception 'Reversal ditolak: saldo batch saat ini tidak cukup untuk membalik penerimaan. Saldo: %, jumlah koreksi: %',
      v_balance,v_original.quantity_delta;
  end if;
  insert into public.inventory_transactions(
    id,facility_id,location_id,item_id,batch_id,transaction_type,quantity_delta,unit,
    transaction_date,source_type,source_id,notes,created_by,reversal_of_id,reversal_reason
  ) values (
    v_reversal_id,v_original.facility_id,v_original.location_id,v_original.item_id,v_original.batch_id,
    'reversal',-v_original.quantity_delta,v_original.unit,now(),'reversal',v_original.id,
    'Pembalikan transaksi '||v_original.id::text||' | Alasan: '||trim(p_reason),
    v_uid,v_original.id,trim(p_reason)
  );
  return jsonb_build_object('reversal_id',v_reversal_id,'original_transaction_id',v_original.id,
    'quantity_delta',-v_original.quantity_delta,'status','posted');
end;
$function$;

revoke all on function private.reverse_inventory_transaction(uuid,text) from public,anon;
grant execute on function private.reverse_inventory_transaction(uuid,text) to authenticated;
revoke all on function private.prevent_inventory_transaction_mutation() from public,anon,authenticated;
revoke all on function private.validate_inventory_transaction_reversal() from public,anon,authenticated;

grant usage on schema private to authenticated;

create or replace function public.reverse_inventory_transaction(p_transaction_id uuid,p_reason text)
returns jsonb language sql security invoker set search_path = ''
as $function$
  select private.reverse_inventory_transaction(p_transaction_id,p_reason);
$function$;
revoke all on function public.reverse_inventory_transaction(uuid,text) from public,anon;
grant execute on function public.reverse_inventory_transaction(uuid,text) to authenticated;
