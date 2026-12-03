


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "private";


ALTER SCHEMA "private" OWNER TO "postgres";


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "private"."approve_and_post_receipt"("p_receipt_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
 v_uid uuid := auth.uid();
 v_profile public.profiles%rowtype;
 v_doc public.receipt_documents%rowtype;
 v_line public.receipt_lines%rowtype;
 v_batch_id uuid;
 v_count integer := 0;
begin
 if v_uid is null then raise exception 'Sesi login tidak valid'; end if;
 select * into v_profile from public.profiles where id=v_uid and active=true;
 if not found or v_profile.role not in ('admin','apoteker') then raise exception 'Hanya apoteker atau administrator aktif yang dapat menyetujui penerimaan'; end if;
 select * into v_doc from public.receipt_documents where id=p_receipt_id and facility_id=v_profile.facility_id for update;
 if not found then raise exception 'Dokumen tidak ditemukan'; end if;
 if v_doc.status <> 'submitted' then raise exception 'Dokumen harus berstatus diajukan dan belum pernah diposting'; end if;
 if not exists(select 1 from public.receipt_lines where receipt_id=v_doc.id) then raise exception 'Dokumen belum memiliki rincian barang'; end if;
 if exists(select 1 from public.receipt_lines where receipt_id=v_doc.id and (item_id is null or physical_quantity is null or physical_quantity <= 0 or not physical_item_confirmed or not physical_quantity_confirmed or coalesce(physical_batch_number,document_batch_number) is null or coalesce(physical_expiry_date,document_expiry_date) is null)) then
   raise exception 'Masih ada barang yang belum lengkap: identitas, jumlah fisik, batch, kedaluwarsa, atau konfirmasi pemeriksaan';
 end if;
 if exists(select 1 from public.receipt_lines where receipt_id=v_doc.id and physical_quantity <> document_quantity and nullif(trim(verification_note),'') is null) then
   raise exception 'Setiap selisih jumlah dengan dokumen wajib diberi catatan';
 end if;
 for v_line in select * from public.receipt_lines where receipt_id=v_doc.id order by line_number loop
   if not exists(select 1 from public.inventory_items i where i.id=v_line.item_id and i.facility_id=v_doc.facility_id and i.is_active) then
     raise exception 'Master barang tidak valid pada baris %',v_line.line_number;
   end if;
   select id into v_batch_id from public.inventory_batches
    where facility_id=v_doc.facility_id and item_id=v_line.item_id
      and batch_number=coalesce(nullif(v_line.physical_batch_number,''),v_line.document_batch_number)
      and expiry_date=coalesce(v_line.physical_expiry_date,v_line.document_expiry_date)
    limit 1;
   if v_batch_id is null then
     insert into public.inventory_batches(facility_id,item_id,batch_number,expiry_date)
     values(v_doc.facility_id,v_line.item_id,coalesce(nullif(v_line.physical_batch_number,''),v_line.document_batch_number),coalesce(v_line.physical_expiry_date,v_line.document_expiry_date))
     returning id into v_batch_id;
   end if;
   insert into public.inventory_transactions(facility_id,location_id,item_id,batch_id,transaction_type,quantity_delta,unit,transaction_date,source_type,source_id,notes,created_by)
   values(v_doc.facility_id,v_doc.location_id,v_line.item_id,v_batch_id,'penerimaan',v_line.physical_quantity,v_line.unit,v_doc.document_date::timestamptz,'sbbk',v_doc.id,
     'SBBK '||v_doc.document_number||' | Baris '||v_line.line_number||case when nullif(trim(v_line.verification_note),'') is not null then ' | '||v_line.verification_note else '' end,v_uid);
   v_count := v_count + 1;
   v_batch_id := null;
 end loop;
 update public.receipt_documents set status='posted',verified_by=v_uid,verified_at=now(),posted_by=v_uid,posted_at=now(),updated_at=now()
 where id=v_doc.id;
 return jsonb_build_object('receipt_id',v_doc.id,'posted_lines',v_count,'status','posted');
end;
$$;


ALTER FUNCTION "private"."approve_and_post_receipt"("p_receipt_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."capture_audit_event"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog'
    AS $$
declare
  v_old jsonb;
  v_new jsonb;
  v_facility uuid;
  v_record uuid;
  v_actor uuid;
  v_changed text[] := '{}';
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_facility := (v_new ->> 'facility_id')::uuid;
    v_record := (v_new ->> 'id')::uuid;
    v_actor := coalesce(auth.uid(), nullif(v_new ->> 'created_by','')::uuid);
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_facility := coalesce((v_new ->> 'facility_id')::uuid, (v_old ->> 'facility_id')::uuid);
    v_record := (v_new ->> 'id')::uuid;
    v_actor := coalesce(auth.uid(), nullif(v_new ->> 'updated_by','')::uuid, nullif(v_new ->> 'created_by','')::uuid);
    select coalesce(array_agg(k order by k), '{}')
      into v_changed
      from jsonb_object_keys(v_new) as k
     where v_old -> k is distinct from v_new -> k;
  else
    v_old := to_jsonb(old);
    v_facility := (v_old ->> 'facility_id')::uuid;
    v_record := (v_old ->> 'id')::uuid;
    v_actor := coalesce(auth.uid(), nullif(v_old ->> 'updated_by','')::uuid, nullif(v_old ->> 'created_by','')::uuid);
  end if;

  if v_facility is null or v_record is null then
    raise exception 'Audit event requires facility_id and record id';
  end if;

  insert into public.audit_events
    (facility_id, table_name, record_id, action, actor_id, old_data, new_data, changed_columns, request_id)
  values
    (v_facility, tg_table_name, v_record, tg_op, v_actor, v_old, v_new, v_changed,
     nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-request-id');

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."capture_audit_event"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."lock_inventory_location_before_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform 1
  from public.stock_locations
  where id = new.location_id
    and facility_id = new.facility_id
  for update;
  if not found then
    raise exception 'Lokasi transaksi tidak valid untuk fasilitas ini';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "private"."lock_inventory_location_before_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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
  if nullif(trim(p_recipient),'') is null then raise exception 'Tujuan atau penerima wajib diisi'; end if;
  perform 1 from public.stock_locations where id=p_location_id and facility_id=v_profile.facility_id and is_active for update;
  if not found then raise exception 'Lokasi asal tidak valid atau tidak aktif'; end if;
  select * into v_item from public.inventory_items where id=p_item_id and facility_id=v_profile.facility_id and is_active;
  if not found then raise exception 'Master barang tidak valid'; end if;
  select * into v_batch from public.inventory_batches where id=p_batch_id and facility_id=v_profile.facility_id and item_id=p_item_id for update;
  if not found then raise exception 'Batch tidak valid untuk barang ini'; end if;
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


ALTER FUNCTION "private"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."post_opening_stock_opname"("p_session_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_session public.stock_opname_sessions%rowtype;
  v_user uuid := auth.uid();
  v_role text;
  v_count integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_user and p.active = true;

  if v_role is null or v_role not in ('admin','apoteker') then
    raise exception 'Only admin or apoteker can post opening stock';
  end if;

  select * into v_session
  from public.stock_opname_sessions
  where id = p_session_id
    and facility_id = (select p.facility_id from public.profiles p where p.id = v_user)
  for update;

  if not found then raise exception 'Stock opname not found'; end if;
  if v_session.status <> 'draft' then raise exception 'Only draft session can be posted'; end if;

  if not exists (
    select 1 from public.stock_locations sl
    where sl.id = v_session.location_id and sl.facility_id = v_session.facility_id
  ) then raise exception 'Location does not belong to this facility'; end if;

  select count(*) into v_count
  from public.stock_opname_lines l
  where l.session_id = p_session_id and l.facility_id = v_session.facility_id;

  if v_count = 0 then raise exception 'Stock opname has no detail lines'; end if;

  if exists (
    select 1
    from public.stock_opname_lines l
    join public.inventory_batches b on b.id = l.batch_id
    join public.inventory_items i on i.id = l.item_id
    where l.session_id = p_session_id
      and (l.facility_id <> v_session.facility_id or b.facility_id <> v_session.facility_id
           or i.facility_id <> v_session.facility_id or b.item_id <> l.item_id)
  ) then raise exception 'Invalid item, batch, or facility mapping'; end if;

  insert into public.inventory_transactions
    (facility_id, location_id, item_id, batch_id, transaction_type,
     quantity_delta, unit, source_type, source_id, source_line_id, notes, created_by)
  select l.facility_id, v_session.location_id, l.item_id, l.batch_id, 'saldo_awal',
         l.physical_quantity, l.unit, 'stock_opname_awal', p_session_id, l.id,
         coalesce(l.line_notes, v_session.notes), v_user
  from public.stock_opname_lines l
  where l.session_id = p_session_id and l.physical_quantity > 0;

  update public.stock_opname_sessions
  set status = 'posted', posted_by = v_user, posted_at = now()
  where id = p_session_id;

  return jsonb_build_object('session_id', p_session_id, 'status', 'posted', 'lines_counted', v_count);
end;
$$;


ALTER FUNCTION "private"."post_opening_stock_opname"("p_session_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."post_stock_opname"("p_session_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_session public.stock_opname_sessions%rowtype;
  v_line public.stock_opname_lines%rowtype;
  v_balance numeric(18,3);
  v_delta numeric(18,3);
  v_count integer := 0;
begin
  if v_uid is null then raise exception 'Sesi login tidak valid'; end if;
  select * into v_profile from public.profiles where id=v_uid and active=true;
  if not found or v_profile.role not in ('admin','apoteker') then
    raise exception 'Hanya apoteker atau administrator aktif yang dapat mengesahkan dan memposting stock opname';
  end if;
  select * into v_session from public.stock_opname_sessions
    where id=p_session_id and facility_id=v_profile.facility_id for update;
  if not found then raise exception 'Sesi stock opname tidak ditemukan'; end if;
  if v_session.status <> 'draft' then raise exception 'Sesi bukan draft atau sudah pernah diposting'; end if;
  perform 1 from public.stock_locations
    where id=v_session.location_id and facility_id=v_profile.facility_id and is_active for update;
  if not found then raise exception 'Lokasi opname tidak valid atau tidak aktif'; end if;
  if not exists(select 1 from public.stock_opname_lines where session_id=v_session.id) then
    raise exception 'Sesi belum memiliki rincian hitung fisik';
  end if;
  if exists(select 1 from public.stock_opname_lines
      where session_id=v_session.id and (physical_quantity is null or physical_quantity < 0 or system_snapshot_at is null or counted_at is null)) then
    raise exception 'Masih ada baris yang belum dihitung atau belum memiliki snapshot saldo sistem';
  end if;

  for v_line in
    select * from public.stock_opname_lines where session_id=v_session.id order by created_at, id
  loop
    if not exists(select 1 from public.inventory_items i
      where i.id=v_line.item_id and i.facility_id=v_profile.facility_id) then
      raise exception 'Master barang tidak valid';
    end if;
    if not exists(select 1 from public.inventory_batches b
      where b.id=v_line.batch_id and b.facility_id=v_profile.facility_id and b.item_id=v_line.item_id) then
      raise exception 'Batch tidak sesuai dengan master barang';
    end if;
    select coalesce(sum(current_quantity),0) into v_balance
      from public.v_stock_balances
      where facility_id=v_profile.facility_id and location_id=v_session.location_id
        and item_id=v_line.item_id and batch_id=v_line.batch_id;
    if v_balance <> v_line.system_quantity then
      raise exception 'Saldo sistem berubah setelah snapshot untuk item % batch %. Muat ulang atau hitung ulang sesi sebelum posting.',
        v_line.item_id, v_line.batch_id;
    end if;
    v_delta := v_line.physical_quantity - v_line.system_quantity;
    if v_delta <> 0 then
      insert into public.inventory_transactions
        (facility_id,location_id,item_id,batch_id,transaction_type,quantity_delta,unit,
         transaction_date,source_type,source_id,source_line_id,notes,created_by)
      values
        (v_profile.facility_id,v_session.location_id,v_line.item_id,v_line.batch_id,
         'penyesuaian',v_delta,v_line.unit,v_session.opname_date::timestamptz,
         'stock_opname',v_session.id,v_line.id,
         'Stock Opname '||v_session.opname_number||' | Saldo sistem: '||v_line.system_quantity||
         ' | Fisik: '||v_line.physical_quantity||
         case when nullif(trim(v_line.line_notes),'') is not null then ' | '||trim(v_line.line_notes) else '' end,
         v_uid);
      v_count := v_count + 1;
    end if;
  end loop;

  update public.stock_opname_sessions
    set status='posted',posted_by=v_uid,posted_at=now()
    where id=v_session.id and status='draft';
  return jsonb_build_object('session_id',v_session.id,'adjustment_transactions',v_count,'status','posted');
end;
$$;


ALTER FUNCTION "private"."post_stock_opname"("p_session_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."prevent_audit_event_mutation"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'pg_catalog'
    AS $$
begin
  raise exception 'Audit events are immutable; corrections must be recorded as new events.';
end;
$$;


ALTER FUNCTION "private"."prevent_audit_event_mutation"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."prevent_inventory_transaction_mutation"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  raise exception 'Transaksi persediaan bersifat permanen. Gunakan mekanisme reversal untuk koreksi.';
end;
$$;


ALTER FUNCTION "private"."prevent_inventory_transaction_mutation"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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
$$;


ALTER FUNCTION "private"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "private"."validate_inventory_transaction_reversal"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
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
$$;


ALTER FUNCTION "private"."validate_inventory_transaction_reversal"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_list_facility_users"() RETURNS TABLE("user_id" "uuid", "email" "text", "full_name" "text", "role" "text", "active" boolean, "facility_id" "uuid", "created_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_facility_id uuid;
begin
  select p.facility_id into v_facility_id
  from public.profiles p
  where p.id = (select auth.uid())
    and p.active = true
    and p.role = 'admin';

  if v_facility_id is null then
    raise exception 'Akses ditolak: hanya administrator aktif yang dapat melihat pengguna.' using errcode = '42501';
  end if;

  return query
  select p.id, u.email::text, p.full_name, p.role, p.active, p.facility_id, p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.facility_id = v_facility_id
  order by p.created_at asc;
end;
$$;


ALTER FUNCTION "public"."admin_list_facility_users"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_update_facility_user"("p_user_id" "uuid", "p_role" "text", "p_active" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_facility_id uuid;
begin
  select p.facility_id into v_facility_id
  from public.profiles p
  where p.id = (select auth.uid())
    and p.active = true
    and p.role = 'admin';

  if v_facility_id is null then
    raise exception 'Akses ditolak: hanya administrator aktif yang dapat mengubah pengguna.' using errcode = '42501';
  end if;

  if p_role not in ('admin', 'apoteker', 'petugas_gudang', 'viewer') or p_active is null then
    raise exception 'Role atau status pengguna tidak valid.' using errcode = '22023';
  end if;

  if p_user_id = (select auth.uid()) and (p_role <> 'admin' or p_active = false) then
    raise exception 'Administrator tidak dapat menonaktifkan atau menurunkan role akunnya sendiri.' using errcode = '42501';
  end if;

  update public.profiles
  set role = p_role, active = p_active
  where id = p_user_id and facility_id = v_facility_id;

  if not found then
    raise exception 'Pengguna tidak ditemukan pada fasilitas ini.' using errcode = 'P0002';
  end if;
end;
$$;


ALTER FUNCTION "public"."admin_update_facility_user"("p_user_id" "uuid", "p_role" "text", "p_active" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."approve_and_post_receipt"("p_receipt_id" "uuid") RETURNS "jsonb"
    LANGUAGE "sql"
    SET "search_path" TO ''
    AS $$
 select private.approve_and_post_receipt(p_receipt_id);
$$;


ALTER FUNCTION "public"."approve_and_post_receipt"("p_receipt_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "sql"
    SET "search_path" TO ''
    AS $$
  select private.post_manual_issue(p_location_id,p_item_id,p_batch_id,p_quantity,p_issue_date,p_recipient,p_notes);
$$;


ALTER FUNCTION "public"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."post_stock_opname"("p_session_id" "uuid") RETURNS "jsonb"
    LANGUAGE "sql"
    SET "search_path" TO ''
    AS $$
  select private.post_stock_opname(p_session_id);
$$;


ALTER FUNCTION "public"."post_stock_opname"("p_session_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") RETURNS "jsonb"
    LANGUAGE "sql"
    SET "search_path" TO ''
    AS $$
  select private.reverse_inventory_transaction(p_transaction_id,p_reason);
$$;


ALTER FUNCTION "public"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."audit_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "uuid" NOT NULL,
    "action" "text" NOT NULL,
    "actor_id" "uuid",
    "occurred_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "transaction_id" bigint DEFAULT "txid_current"() NOT NULL,
    "old_data" "jsonb",
    "new_data" "jsonb",
    "changed_columns" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "request_id" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_events_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);


ALTER TABLE "public"."audit_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."catalog_staging" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "source_item_code" "text" NOT NULL,
    "raw_item_name" "text" NOT NULL,
    "normalized_item_name" "text",
    "proposed_inventory_category" "text" DEFAULT 'belum_diklasifikasi'::"text" NOT NULL,
    "proposed_therapeutic_class" "text",
    "proposed_therapeutic_subclass" "text",
    "ingredient_text" "text",
    "generic_name" "text",
    "strength" "text",
    "dosage_form" "text",
    "route_of_administration" "text",
    "fornas_status" "text" DEFAULT 'belum_diverifikasi'::"text" NOT NULL,
    "review_status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "source_workbook" "text" DEFAULT 'STOK OBAT GUDANG.xlsx'::"text" NOT NULL,
    "source_version" "text" DEFAULT 'Tahap 4'::"text" NOT NULL,
    "reviewer_id" "uuid",
    "reviewed_at" timestamp with time zone,
    "review_notes" "text",
    "linked_inventory_item_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "catalog_staging_fornas_status_check" CHECK (("fornas_status" = ANY (ARRAY['sesuai'::"text", 'tidak_tercantum'::"text", 'perlu_klarifikasi'::"text", 'bukan_objek_fornas'::"text", 'belum_diverifikasi'::"text"]))),
    CONSTRAINT "catalog_staging_proposed_inventory_category_check" CHECK (("proposed_inventory_category" = ANY (ARRAY['obat'::"text", 'bmhp'::"text", 'alkes'::"text", 'reagen'::"text", 'lainnya'::"text", 'belum_diklasifikasi'::"text"]))),
    CONSTRAINT "catalog_staging_review_status_check" CHECK (("review_status" = ANY (ARRAY['pending'::"text", 'in_review'::"text", 'approved'::"text", 'needs_correction'::"text", 'not_a_drug'::"text"])))
);


ALTER TABLE "public"."catalog_staging" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."facilities" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "code" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."facilities" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inventory_batches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "item_id" "uuid" NOT NULL,
    "batch_number" "text" NOT NULL,
    "expiry_date" "date",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."inventory_batches" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inventory_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "item_code" "text",
    "item_name" "text" NOT NULL,
    "item_type" "text" NOT NULL,
    "dosage_form" "text",
    "strength" "text",
    "base_unit" "text" NOT NULL,
    "manufacturer" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "catalog_origin" "text" DEFAULT 'local'::"text" NOT NULL,
    "national_catalog" "text",
    "national_code" "text",
    "generic_name" "text",
    "brand_name" "text",
    "route_of_administration" "text",
    "therapeutic_class" "text",
    "registration_number" "text",
    "item_attributes" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "source_updated_at" timestamp with time zone,
    CONSTRAINT "inventory_items_catalog_origin_check" CHECK (("catalog_origin" = ANY (ARRAY['local'::"text", 'kfa'::"text", 'hybrid'::"text"]))),
    CONSTRAINT "inventory_items_item_type_check" CHECK (("item_type" = ANY (ARRAY['obat'::"text", 'bmhp'::"text"])))
);


ALTER TABLE "public"."inventory_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inventory_transactions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "location_id" "uuid" NOT NULL,
    "item_id" "uuid" NOT NULL,
    "batch_id" "uuid" NOT NULL,
    "transaction_type" "text" NOT NULL,
    "quantity_delta" numeric(18,3) NOT NULL,
    "unit" "text" NOT NULL,
    "transaction_date" timestamp with time zone DEFAULT "now"() NOT NULL,
    "source_type" "text" NOT NULL,
    "source_id" "uuid" NOT NULL,
    "source_line_id" "uuid",
    "notes" "text",
    "created_by" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "reversal_of_id" "uuid",
    "reversal_reason" "text",
    CONSTRAINT "inventory_transactions_quantity_delta_check" CHECK (("quantity_delta" <> (0)::numeric)),
    CONSTRAINT "inventory_transactions_reversal_metadata_check" CHECK (((("transaction_type" = 'reversal'::"text") AND ("reversal_of_id" IS NOT NULL) AND (NULLIF(TRIM(BOTH FROM "reversal_reason"), ''::"text") IS NOT NULL)) OR (("transaction_type" <> 'reversal'::"text") AND ("reversal_of_id" IS NULL) AND ("reversal_reason" IS NULL)))),
    CONSTRAINT "inventory_transactions_transaction_type_check" CHECK (("transaction_type" = ANY (ARRAY['saldo_awal'::"text", 'penerimaan'::"text", 'pengeluaran'::"text", 'penyesuaian'::"text", 'retur'::"text", 'reversal'::"text"])))
);


ALTER TABLE "public"."inventory_transactions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."item_aliases" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "item_id" "uuid" NOT NULL,
    "alias_name" "text" NOT NULL,
    "normalized_alias" "text" NOT NULL,
    "alias_source" "text" DEFAULT 'local'::"text" NOT NULL,
    "is_verified" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "item_aliases_nonempty" CHECK (("length"(TRIM(BOTH FROM "alias_name")) > 0)),
    CONSTRAINT "item_aliases_source_check" CHECK (("alias_source" = ANY (ARRAY['local'::"text", 'kfa'::"text", 'sbbk'::"text", 'manual'::"text"])))
);


ALTER TABLE "public"."item_aliases" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."item_barcodes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "item_id" "uuid" NOT NULL,
    "barcode_value" "text" NOT NULL,
    "barcode_type" "text" DEFAULT 'unknown'::"text" NOT NULL,
    "is_primary" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "item_barcodes_barcode_type_check" CHECK (("barcode_type" = ANY (ARRAY['ean13'::"text", 'upc'::"text", 'qr'::"text", 'datamatrix'::"text", 'other'::"text", 'unknown'::"text"])))
);


ALTER TABLE "public"."item_barcodes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."item_units" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "item_id" "uuid" NOT NULL,
    "unit_name" "text" NOT NULL,
    "unit_type" "text" DEFAULT 'packaging'::"text" NOT NULL,
    "conversion_to_base" numeric(18,6) DEFAULT 1 NOT NULL,
    "is_base_unit" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "item_units_conversion_to_base_check" CHECK (("conversion_to_base" > (0)::numeric)),
    CONSTRAINT "item_units_type_check" CHECK (("unit_type" = ANY (ARRAY['base'::"text", 'packaging'::"text", 'distribution'::"text"])))
);


ALTER TABLE "public"."item_units" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "full_name" "text" NOT NULL,
    "role" "text" NOT NULL,
    "active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "profiles_role_check" CHECK (("role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text", 'viewer'::"text"])))
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."receipt_documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "location_id" "uuid" NOT NULL,
    "document_number" "text" NOT NULL,
    "document_date" "date" NOT NULL,
    "source_name" "text",
    "reference_number" "text",
    "source_document" "text" DEFAULT 'SBBK'::"text" NOT NULL,
    "storage_path" "text",
    "original_filename" "text",
    "mime_type" "text",
    "ocr_status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "ocr_payload" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "notes" "text",
    "created_by" "uuid" NOT NULL,
    "submitted_at" timestamp with time zone,
    "verified_by" "uuid",
    "verified_at" timestamp with time zone,
    "verification_notes" "text",
    "posted_by" "uuid",
    "posted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "receipt_documents_ocr_status_check" CHECK (("ocr_status" = ANY (ARRAY['pending'::"text", 'processed'::"text", 'needs_review'::"text", 'failed'::"text"]))),
    CONSTRAINT "receipt_documents_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'submitted'::"text", 'approved'::"text", 'rejected'::"text", 'posted'::"text"])))
);


ALTER TABLE "public"."receipt_documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."receipt_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "receipt_id" "uuid" NOT NULL,
    "line_number" integer NOT NULL,
    "item_id" "uuid",
    "barcode_value" "text",
    "document_item_name" "text" NOT NULL,
    "document_batch_number" "text",
    "document_expiry_date" "date",
    "dosage_form" "text",
    "document_quantity" numeric(14,3) DEFAULT 0 NOT NULL,
    "physical_quantity" numeric(14,3),
    "unit" "text" NOT NULL,
    "unit_price" numeric(14,2),
    "source_fund" "text",
    "physical_batch_number" "text",
    "physical_expiry_date" "date",
    "physical_item_confirmed" boolean DEFAULT false NOT NULL,
    "physical_quantity_confirmed" boolean DEFAULT false NOT NULL,
    "verification_note" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "receipt_lines_document_quantity_check" CHECK (("document_quantity" >= (0)::numeric))
);


ALTER TABLE "public"."receipt_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_locations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "location_type" "text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "stock_locations_location_type_check" CHECK (("location_type" = ANY (ARRAY['gudang'::"text", 'apotek'::"text", 'pustu'::"text", 'lainnya'::"text"])))
);


ALTER TABLE "public"."stock_locations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_opname_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "session_id" "uuid" NOT NULL,
    "item_id" "uuid" NOT NULL,
    "batch_id" "uuid" NOT NULL,
    "physical_quantity" numeric(18,3) NOT NULL,
    "unit" "text" NOT NULL,
    "line_notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "system_quantity" numeric(18,3) DEFAULT 0 NOT NULL,
    "system_snapshot_at" timestamp with time zone,
    "counted_by" "uuid",
    "counted_at" timestamp with time zone,
    CONSTRAINT "stock_opname_lines_physical_quantity_check" CHECK (("physical_quantity" >= (0)::numeric))
);


ALTER TABLE "public"."stock_opname_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_opname_sessions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "location_id" "uuid" NOT NULL,
    "opname_number" "text" NOT NULL,
    "opname_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "opname_type" "text" DEFAULT 'awal'::"text" NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "notes" "text",
    "created_by" "uuid" NOT NULL,
    "posted_by" "uuid",
    "posted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "stock_opname_sessions_opname_type_check" CHECK (("opname_type" = ANY (ARRAY['awal'::"text", 'berkala'::"text", 'insidental'::"text"]))),
    CONSTRAINT "stock_opname_sessions_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'posted'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."stock_opname_sessions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."therapeutic_classes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "facility_id" "uuid" NOT NULL,
    "class_code" "text" NOT NULL,
    "class_name" "text" NOT NULL,
    "subclass_code" "text",
    "subclass_name" "text",
    "source_name" "text" DEFAULT 'Fornas 2025'::"text" NOT NULL,
    "source_decision" "text" DEFAULT 'HK.01.07/MENKES/1199/2025'::"text" NOT NULL,
    "verification_status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "verified_by" "uuid",
    "verified_at" timestamp with time zone,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "therapeutic_classes_verification_status_check" CHECK (("verification_status" = ANY (ARRAY['draft'::"text", 'verified'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."therapeutic_classes" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."v_audit_opname_reconciliation" WITH ("security_invoker"='true') AS
 SELECT "s"."id" AS "session_id",
    "s"."facility_id",
    "s"."location_id",
    "l"."name" AS "location_name",
    "s"."opname_number",
    "s"."opname_date",
    "s"."opname_type",
    "s"."posted_at",
    "s"."posted_by",
    "x"."id" AS "line_id",
    "x"."item_id",
    "i"."item_code",
    "i"."item_name",
    "x"."batch_id",
    "b"."batch_number",
    "b"."expiry_date",
    "x"."unit",
    "x"."system_quantity",
    "x"."physical_quantity",
    ("x"."physical_quantity" - "x"."system_quantity") AS "variance_quantity",
    "x"."line_notes",
    "x"."counted_by",
    "x"."counted_at",
    "x"."system_snapshot_at"
   FROM (((("public"."stock_opname_sessions" "s"
     JOIN "public"."stock_opname_lines" "x" ON ((("x"."session_id" = "s"."id") AND ("x"."facility_id" = "s"."facility_id"))))
     JOIN "public"."stock_locations" "l" ON ((("l"."id" = "s"."location_id") AND ("l"."facility_id" = "s"."facility_id"))))
     JOIN "public"."inventory_items" "i" ON ((("i"."id" = "x"."item_id") AND ("i"."facility_id" = "s"."facility_id"))))
     JOIN "public"."inventory_batches" "b" ON ((("b"."id" = "x"."batch_id") AND ("b"."facility_id" = "s"."facility_id"))))
  WHERE ("s"."status" = 'posted'::"text");


ALTER VIEW "public"."v_audit_opname_reconciliation" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."v_audit_receipt_evidence" WITH ("security_invoker"='true') AS
 SELECT "d"."id" AS "receipt_id",
    "d"."facility_id",
    "d"."location_id",
    "l"."name" AS "location_name",
    "d"."document_number",
    "d"."document_date",
    "d"."source_name",
    "d"."reference_number",
    "d"."source_document",
    "d"."storage_path",
    "d"."original_filename",
    "d"."mime_type",
    "d"."status",
    "d"."created_by",
    "d"."submitted_at",
    "d"."verified_by",
    "d"."verified_at",
    "d"."verification_notes",
    "d"."posted_by",
    "d"."posted_at",
    "x"."id" AS "line_id",
    "x"."line_number",
    "x"."item_id",
    "i"."item_code",
    COALESCE("i"."item_name", "x"."document_item_name") AS "item_name",
    "x"."document_item_name",
    "x"."document_batch_number",
    "x"."document_expiry_date",
    "x"."document_quantity",
    "x"."physical_quantity",
    "x"."unit",
    "x"."unit_price",
    "x"."source_fund",
    "x"."physical_batch_number",
    "x"."physical_expiry_date",
    "x"."physical_item_confirmed",
    "x"."physical_quantity_confirmed",
    "x"."verification_note"
   FROM ((("public"."receipt_documents" "d"
     JOIN "public"."receipt_lines" "x" ON ((("x"."receipt_id" = "d"."id") AND ("x"."facility_id" = "d"."facility_id"))))
     JOIN "public"."stock_locations" "l" ON ((("l"."id" = "d"."location_id") AND ("l"."facility_id" = "d"."facility_id"))))
     LEFT JOIN "public"."inventory_items" "i" ON ((("i"."id" = "x"."item_id") AND ("i"."facility_id" = "d"."facility_id"))));


ALTER VIEW "public"."v_audit_receipt_evidence" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."v_stock_balances" WITH ("security_invoker"='true') AS
 SELECT "facility_id",
    "location_id",
    "item_id",
    "batch_id",
    "unit",
    "sum"("quantity_delta") AS "current_quantity",
    "min"("transaction_date") AS "first_transaction_at",
    "max"("transaction_date") AS "last_transaction_at"
   FROM "public"."inventory_transactions"
  GROUP BY "facility_id", "location_id", "item_id", "batch_id", "unit";


ALTER VIEW "public"."v_stock_balances" OWNER TO "postgres";


ALTER TABLE ONLY "public"."audit_events"
    ADD CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."catalog_staging"
    ADD CONSTRAINT "catalog_staging_facility_id_source_item_code_key" UNIQUE ("facility_id", "source_item_code");



ALTER TABLE ONLY "public"."catalog_staging"
    ADD CONSTRAINT "catalog_staging_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."facilities"
    ADD CONSTRAINT "facilities_code_key" UNIQUE ("code");



ALTER TABLE ONLY "public"."facilities"
    ADD CONSTRAINT "facilities_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inventory_batches"
    ADD CONSTRAINT "inventory_batches_facility_id_item_id_batch_number_expiry_d_key" UNIQUE ("facility_id", "item_id", "batch_number", "expiry_date");



ALTER TABLE ONLY "public"."inventory_batches"
    ADD CONSTRAINT "inventory_batches_id_facility_id_item_id_key" UNIQUE ("id", "facility_id", "item_id");



ALTER TABLE ONLY "public"."inventory_batches"
    ADD CONSTRAINT "inventory_batches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inventory_items"
    ADD CONSTRAINT "inventory_items_facility_id_item_code_key" UNIQUE ("facility_id", "item_code");



ALTER TABLE ONLY "public"."inventory_items"
    ADD CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_source_line_id_key" UNIQUE ("source_line_id");



ALTER TABLE ONLY "public"."item_aliases"
    ADD CONSTRAINT "item_aliases_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."item_barcodes"
    ADD CONSTRAINT "item_barcodes_facility_id_barcode_value_key" UNIQUE ("facility_id", "barcode_value");



ALTER TABLE ONLY "public"."item_barcodes"
    ADD CONSTRAINT "item_barcodes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."item_units"
    ADD CONSTRAINT "item_units_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."receipt_documents"
    ADD CONSTRAINT "receipt_documents_facility_id_document_number_key" UNIQUE ("facility_id", "document_number");



ALTER TABLE ONLY "public"."receipt_documents"
    ADD CONSTRAINT "receipt_documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."receipt_lines"
    ADD CONSTRAINT "receipt_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."receipt_lines"
    ADD CONSTRAINT "receipt_lines_receipt_id_line_number_key" UNIQUE ("receipt_id", "line_number");



ALTER TABLE ONLY "public"."stock_locations"
    ADD CONSTRAINT "stock_locations_facility_id_name_key" UNIQUE ("facility_id", "name");



ALTER TABLE ONLY "public"."stock_locations"
    ADD CONSTRAINT "stock_locations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_opname_lines"
    ADD CONSTRAINT "stock_opname_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_opname_lines"
    ADD CONSTRAINT "stock_opname_lines_session_id_item_id_batch_id_key" UNIQUE ("session_id", "item_id", "batch_id");



ALTER TABLE ONLY "public"."stock_opname_sessions"
    ADD CONSTRAINT "stock_opname_sessions_facility_id_opname_number_key" UNIQUE ("facility_id", "opname_number");



ALTER TABLE ONLY "public"."stock_opname_sessions"
    ADD CONSTRAINT "stock_opname_sessions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."therapeutic_classes"
    ADD CONSTRAINT "therapeutic_classes_facility_id_class_code_subclass_code_key" UNIQUE ("facility_id", "class_code", "subclass_code");



ALTER TABLE ONLY "public"."therapeutic_classes"
    ADD CONSTRAINT "therapeutic_classes_pkey" PRIMARY KEY ("id");



CREATE INDEX "audit_events_facility_time_idx" ON "public"."audit_events" USING "btree" ("facility_id", "occurred_at" DESC);



CREATE INDEX "audit_events_record_idx" ON "public"."audit_events" USING "btree" ("table_name", "record_id", "occurred_at" DESC);



CREATE INDEX "catalog_staging_facility_review_idx" ON "public"."catalog_staging" USING "btree" ("facility_id", "review_status");



CREATE INDEX "catalog_staging_linked_item_idx" ON "public"."catalog_staging" USING "btree" ("linked_inventory_item_id");



CREATE INDEX "catalog_staging_name_idx" ON "public"."catalog_staging" USING "gin" ("to_tsvector"('"simple"'::"regconfig", COALESCE("normalized_item_name", "raw_item_name")));



CREATE INDEX "catalog_staging_reviewer_idx" ON "public"."catalog_staging" USING "btree" ("reviewer_id");



CREATE INDEX "idx_barcodes_item" ON "public"."item_barcodes" USING "btree" ("item_id");



CREATE INDEX "idx_batches_item" ON "public"."inventory_batches" USING "btree" ("facility_id", "item_id", "expiry_date");



CREATE INDEX "idx_batches_item_fk" ON "public"."inventory_batches" USING "btree" ("item_id");



CREATE INDEX "idx_items_facility_name" ON "public"."inventory_items" USING "btree" ("facility_id", "item_name");



CREATE INDEX "idx_locations_facility" ON "public"."stock_locations" USING "btree" ("facility_id");



CREATE INDEX "idx_opname_created_by" ON "public"."stock_opname_sessions" USING "btree" ("created_by");



CREATE INDEX "idx_opname_facility_status" ON "public"."stock_opname_sessions" USING "btree" ("facility_id", "status", "opname_date");



CREATE INDEX "idx_opname_lines_batch" ON "public"."stock_opname_lines" USING "btree" ("batch_id");



CREATE INDEX "idx_opname_lines_facility" ON "public"."stock_opname_lines" USING "btree" ("facility_id");



CREATE INDEX "idx_opname_lines_item" ON "public"."stock_opname_lines" USING "btree" ("item_id");



CREATE INDEX "idx_opname_lines_session" ON "public"."stock_opname_lines" USING "btree" ("session_id");



CREATE INDEX "idx_opname_location" ON "public"."stock_opname_sessions" USING "btree" ("location_id");



CREATE INDEX "idx_opname_posted_by" ON "public"."stock_opname_sessions" USING "btree" ("posted_by");



CREATE INDEX "idx_profiles_facility" ON "public"."profiles" USING "btree" ("facility_id");



CREATE INDEX "idx_stock_opname_lines_counted_by" ON "public"."stock_opname_lines" USING "btree" ("counted_by");



CREATE INDEX "idx_transactions_balance" ON "public"."inventory_transactions" USING "btree" ("facility_id", "location_id", "item_id", "batch_id", "transaction_date");



CREATE INDEX "idx_transactions_batch" ON "public"."inventory_transactions" USING "btree" ("batch_id");



CREATE INDEX "idx_transactions_created_by" ON "public"."inventory_transactions" USING "btree" ("created_by");



CREATE INDEX "idx_transactions_item" ON "public"."inventory_transactions" USING "btree" ("item_id");



CREATE INDEX "idx_transactions_location" ON "public"."inventory_transactions" USING "btree" ("location_id");



CREATE UNIQUE INDEX "inventory_items_national_code_unique" ON "public"."inventory_items" USING "btree" ("facility_id", "national_catalog", "national_code") WHERE ("national_code" IS NOT NULL);



CREATE UNIQUE INDEX "inventory_transactions_one_reversal_per_original" ON "public"."inventory_transactions" USING "btree" ("reversal_of_id") WHERE ("reversal_of_id" IS NOT NULL);



CREATE UNIQUE INDEX "item_aliases_facility_normalized_unique" ON "public"."item_aliases" USING "btree" ("facility_id", "normalized_alias", "item_id");



CREATE INDEX "item_aliases_normalized_search" ON "public"."item_aliases" USING "btree" ("facility_id", "normalized_alias");



CREATE INDEX "receipt_documents_created_by_idx" ON "public"."receipt_documents" USING "btree" ("created_by");



CREATE INDEX "receipt_documents_facility_status_created_idx" ON "public"."receipt_documents" USING "btree" ("facility_id", "status", "created_at" DESC);



CREATE INDEX "receipt_documents_facility_status_idx" ON "public"."receipt_documents" USING "btree" ("facility_id", "status", "document_date" DESC);



CREATE INDEX "receipt_documents_location_idx" ON "public"."receipt_documents" USING "btree" ("location_id");



CREATE INDEX "receipt_documents_posted_by_idx" ON "public"."receipt_documents" USING "btree" ("posted_by");



CREATE INDEX "receipt_documents_verified_by_idx" ON "public"."receipt_documents" USING "btree" ("verified_by");



CREATE INDEX "receipt_lines_item_fk_idx" ON "public"."receipt_lines" USING "btree" ("item_id");



CREATE INDEX "receipt_lines_item_idx" ON "public"."receipt_lines" USING "btree" ("facility_id", "item_id");



CREATE INDEX "receipt_lines_receipt_id_idx" ON "public"."receipt_lines" USING "btree" ("receipt_id");



CREATE INDEX "receipt_lines_receipt_idx" ON "public"."receipt_lines" USING "btree" ("receipt_id", "line_number");



CREATE INDEX "therapeutic_classes_facility_idx" ON "public"."therapeutic_classes" USING "btree" ("facility_id", "class_code");



CREATE INDEX "therapeutic_classes_verified_by_idx" ON "public"."therapeutic_classes" USING "btree" ("verified_by");



CREATE OR REPLACE TRIGGER "audit_events_no_mutation" BEFORE DELETE OR UPDATE ON "public"."audit_events" FOR EACH ROW EXECUTE FUNCTION "private"."prevent_audit_event_mutation"();



CREATE OR REPLACE TRIGGER "audit_events_no_truncate" BEFORE TRUNCATE ON "public"."audit_events" FOR EACH STATEMENT EXECUTE FUNCTION "private"."prevent_audit_event_mutation"();



CREATE OR REPLACE TRIGGER "audit_inventory_transactions" AFTER INSERT OR DELETE OR UPDATE ON "public"."inventory_transactions" FOR EACH ROW EXECUTE FUNCTION "private"."capture_audit_event"();



CREATE OR REPLACE TRIGGER "audit_receipt_documents" AFTER INSERT OR DELETE OR UPDATE ON "public"."receipt_documents" FOR EACH ROW EXECUTE FUNCTION "private"."capture_audit_event"();



CREATE OR REPLACE TRIGGER "audit_stock_opname_sessions" AFTER INSERT OR DELETE OR UPDATE ON "public"."stock_opname_sessions" FOR EACH ROW EXECUTE FUNCTION "private"."capture_audit_event"();



CREATE OR REPLACE TRIGGER "trg_audit_receipt_lines" AFTER INSERT OR DELETE OR UPDATE ON "public"."receipt_lines" FOR EACH ROW EXECUTE FUNCTION "private"."capture_audit_event"();



CREATE OR REPLACE TRIGGER "trg_audit_stock_opname_lines" AFTER INSERT OR DELETE OR UPDATE ON "public"."stock_opname_lines" FOR EACH ROW EXECUTE FUNCTION "private"."capture_audit_event"();



CREATE OR REPLACE TRIGGER "trg_inventory_transactions_no_truncate" BEFORE TRUNCATE ON "public"."inventory_transactions" FOR EACH STATEMENT EXECUTE FUNCTION "private"."prevent_inventory_transaction_mutation"();



CREATE OR REPLACE TRIGGER "trg_inventory_transactions_no_update_delete" BEFORE DELETE OR UPDATE ON "public"."inventory_transactions" FOR EACH ROW EXECUTE FUNCTION "private"."prevent_inventory_transaction_mutation"();



CREATE OR REPLACE TRIGGER "trg_lock_inventory_location_before_insert" BEFORE INSERT ON "public"."inventory_transactions" FOR EACH ROW EXECUTE FUNCTION "private"."lock_inventory_location_before_insert"();



CREATE OR REPLACE TRIGGER "trg_validate_inventory_transaction_reversal" BEFORE INSERT ON "public"."inventory_transactions" FOR EACH ROW EXECUTE FUNCTION "private"."validate_inventory_transaction_reversal"();



ALTER TABLE ONLY "public"."audit_events"
    ADD CONSTRAINT "audit_events_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."catalog_staging"
    ADD CONSTRAINT "catalog_staging_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."catalog_staging"
    ADD CONSTRAINT "catalog_staging_linked_inventory_item_id_fkey" FOREIGN KEY ("linked_inventory_item_id") REFERENCES "public"."inventory_items"("id");



ALTER TABLE ONLY "public"."catalog_staging"
    ADD CONSTRAINT "catalog_staging_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."inventory_batches"
    ADD CONSTRAINT "inventory_batches_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."inventory_batches"
    ADD CONSTRAINT "inventory_batches_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id");



ALTER TABLE ONLY "public"."inventory_items"
    ADD CONSTRAINT "inventory_items_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "public"."inventory_batches"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "public"."inventory_transactions"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_source_line_id_fkey" FOREIGN KEY ("source_line_id") REFERENCES "public"."stock_opname_lines"("id");



ALTER TABLE ONLY "public"."item_aliases"
    ADD CONSTRAINT "item_aliases_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."item_aliases"
    ADD CONSTRAINT "item_aliases_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."item_barcodes"
    ADD CONSTRAINT "item_barcodes_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."item_barcodes"
    ADD CONSTRAINT "item_barcodes_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."item_units"
    ADD CONSTRAINT "item_units_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."item_units"
    ADD CONSTRAINT "item_units_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."receipt_documents"
    ADD CONSTRAINT "receipt_documents_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."receipt_documents"
    ADD CONSTRAINT "receipt_documents_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."receipt_documents"
    ADD CONSTRAINT "receipt_documents_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id");



ALTER TABLE ONLY "public"."receipt_documents"
    ADD CONSTRAINT "receipt_documents_posted_by_fkey" FOREIGN KEY ("posted_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."receipt_documents"
    ADD CONSTRAINT "receipt_documents_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."receipt_lines"
    ADD CONSTRAINT "receipt_lines_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."receipt_lines"
    ADD CONSTRAINT "receipt_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id");



ALTER TABLE ONLY "public"."receipt_lines"
    ADD CONSTRAINT "receipt_lines_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipt_documents"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stock_locations"
    ADD CONSTRAINT "stock_locations_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."stock_opname_lines"
    ADD CONSTRAINT "stock_opname_lines_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "public"."inventory_batches"("id");



ALTER TABLE ONLY "public"."stock_opname_lines"
    ADD CONSTRAINT "stock_opname_lines_counted_by_fkey" FOREIGN KEY ("counted_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."stock_opname_lines"
    ADD CONSTRAINT "stock_opname_lines_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."stock_opname_lines"
    ADD CONSTRAINT "stock_opname_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id");



ALTER TABLE ONLY "public"."stock_opname_lines"
    ADD CONSTRAINT "stock_opname_lines_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."stock_opname_sessions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stock_opname_sessions"
    ADD CONSTRAINT "stock_opname_sessions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."stock_opname_sessions"
    ADD CONSTRAINT "stock_opname_sessions_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id");



ALTER TABLE ONLY "public"."stock_opname_sessions"
    ADD CONSTRAINT "stock_opname_sessions_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id");



ALTER TABLE ONLY "public"."stock_opname_sessions"
    ADD CONSTRAINT "stock_opname_sessions_posted_by_fkey" FOREIGN KEY ("posted_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."therapeutic_classes"
    ADD CONSTRAINT "therapeutic_classes_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "public"."facilities"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."therapeutic_classes"
    ADD CONSTRAINT "therapeutic_classes_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "auth"."users"("id");



ALTER TABLE "public"."audit_events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "audit_events_facility_read" ON "public"."audit_events" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "audit_events"."facility_id") AND ("p"."active" = true) AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "barcodes_admin_delete" ON "public"."item_barcodes" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "item_barcodes"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "barcodes_admin_insert" ON "public"."item_barcodes" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "item_barcodes"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "barcodes_admin_update" ON "public"."item_barcodes" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "item_barcodes"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "item_barcodes"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "barcodes_member_read" ON "public"."item_barcodes" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "item_barcodes"."facility_id") AND "p"."active"))));



CREATE POLICY "batches_admin_delete" ON "public"."inventory_batches" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_batches"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "batches_admin_insert" ON "public"."inventory_batches" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_batches"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "batches_admin_update" ON "public"."inventory_batches" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_batches"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_batches"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "batches_member_read" ON "public"."inventory_batches" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_batches"."facility_id") AND "p"."active"))));



ALTER TABLE "public"."catalog_staging" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "catalog_staging_admin_delete" ON "public"."catalog_staging" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "catalog_staging"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "catalog_staging_admin_insert" ON "public"."catalog_staging" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "catalog_staging"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "catalog_staging_admin_update" ON "public"."catalog_staging" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "catalog_staging"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "catalog_staging"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "catalog_staging_member_read" ON "public"."catalog_staging" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "catalog_staging"."facility_id") AND "p"."active"))));



ALTER TABLE "public"."facilities" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "facility_read_member" ON "public"."facilities" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "facilities"."id") AND "p"."active"))));



ALTER TABLE "public"."inventory_batches" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."inventory_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."inventory_transactions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."item_aliases" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "item_aliases_admin_delete" ON "public"."item_aliases" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_aliases"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "item_aliases_admin_insert" ON "public"."item_aliases" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_aliases"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "item_aliases_admin_update" ON "public"."item_aliases" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_aliases"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_aliases"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "item_aliases_member_read" ON "public"."item_aliases" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_aliases"."facility_id") AND "p"."active"))));



ALTER TABLE "public"."item_barcodes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."item_units" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "item_units_admin_delete" ON "public"."item_units" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_units"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "item_units_admin_insert" ON "public"."item_units" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_units"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "item_units_admin_update" ON "public"."item_units" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_units"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_units"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "item_units_member_read" ON "public"."item_units" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."facility_id" = "item_units"."facility_id") AND "p"."active"))));



CREATE POLICY "items_admin_delete" ON "public"."inventory_items" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_items"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "items_admin_insert" ON "public"."inventory_items" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_items"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "items_admin_update" ON "public"."inventory_items" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_items"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_items"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "items_member_read" ON "public"."inventory_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_items"."facility_id") AND "p"."active"))));



CREATE POLICY "locations_admin_delete" ON "public"."stock_locations" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_locations"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "locations_admin_insert" ON "public"."stock_locations" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_locations"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "locations_admin_update" ON "public"."stock_locations" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_locations"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_locations"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "locations_member_read" ON "public"."stock_locations" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_locations"."facility_id") AND "p"."active"))));



CREATE POLICY "opname_admin_update" ON "public"."stock_opname_sessions" FOR UPDATE TO "authenticated" USING ((("status" = 'draft'::"text") AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_sessions"."facility_id") AND ("p"."active" = true) AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"]))))))) WITH CHECK ((("status" = ANY (ARRAY['draft'::"text", 'cancelled'::"text"])) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_sessions"."facility_id") AND ("p"."active" = true) AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])))))));



CREATE POLICY "opname_lines_draft_delete" ON "public"."stock_opname_lines" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM ("public"."profiles" "p"
     JOIN "public"."stock_opname_sessions" "s" ON (("s"."id" = "stock_opname_lines"."session_id")))
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_lines"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])) AND ("s"."status" = 'draft'::"text")))));



CREATE POLICY "opname_lines_draft_insert" ON "public"."stock_opname_lines" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."profiles" "p"
     JOIN "public"."stock_opname_sessions" "s" ON (("s"."id" = "stock_opname_lines"."session_id")))
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_lines"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])) AND ("s"."status" = 'draft'::"text")))));



CREATE POLICY "opname_lines_draft_update" ON "public"."stock_opname_lines" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM ("public"."profiles" "p"
     JOIN "public"."stock_opname_sessions" "s" ON (("s"."id" = "stock_opname_lines"."session_id")))
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_lines"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])) AND ("s"."status" = 'draft'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."profiles" "p"
     JOIN "public"."stock_opname_sessions" "s" ON (("s"."id" = "stock_opname_lines"."session_id")))
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_lines"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])) AND ("s"."status" = 'draft'::"text")))));



CREATE POLICY "opname_lines_member_read" ON "public"."stock_opname_lines" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_lines"."facility_id") AND "p"."active"))));



CREATE POLICY "opname_member_read" ON "public"."stock_opname_sessions" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_sessions"."facility_id") AND "p"."active"))));



CREATE POLICY "opname_staff_create" ON "public"."stock_opname_sessions" FOR INSERT TO "authenticated" WITH CHECK ((("created_by" = ( SELECT "auth"."uid"() AS "uid")) AND ("status" = 'draft'::"text") AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "stock_opname_sessions"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])))))));



ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "profiles_read_self" ON "public"."profiles" FOR SELECT TO "authenticated" USING (("id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "receipt_docs_member_read" ON "public"."receipt_documents" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_documents"."facility_id") AND "p"."active"))));



CREATE POLICY "receipt_docs_staff_insert" ON "public"."receipt_documents" FOR INSERT TO "authenticated" WITH CHECK ((("created_by" = ( SELECT "auth"."uid"() AS "uid")) AND ("status" = 'draft'::"text") AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_documents"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"]))))) AND (EXISTS ( SELECT 1
   FROM "public"."stock_locations" "l"
  WHERE (("l"."id" = "receipt_documents"."location_id") AND ("l"."facility_id" = "receipt_documents"."facility_id") AND "l"."is_active")))));



CREATE POLICY "receipt_docs_staff_update" ON "public"."receipt_documents" FOR UPDATE TO "authenticated" USING ((("status" = ANY (ARRAY['draft'::"text", 'rejected'::"text"])) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_documents"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"]))))))) WITH CHECK ((("status" = ANY (ARRAY['draft'::"text", 'rejected'::"text", 'submitted'::"text"])) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_documents"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])))))));



ALTER TABLE "public"."receipt_documents" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."receipt_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "receipt_lines_draft_delete" ON "public"."receipt_lines" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM ("public"."profiles" "p"
     JOIN "public"."receipt_documents" "d" ON (("d"."id" = "receipt_lines"."receipt_id")))
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_lines"."facility_id") AND ("d"."facility_id" = "receipt_lines"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])) AND ("d"."status" = ANY (ARRAY['draft'::"text", 'rejected'::"text"]))))));



CREATE POLICY "receipt_lines_draft_insert" ON "public"."receipt_lines" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."profiles" "p"
     JOIN "public"."receipt_documents" "d" ON (("d"."id" = "receipt_lines"."receipt_id")))
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_lines"."facility_id") AND ("d"."facility_id" = "receipt_lines"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])) AND ("d"."status" = ANY (ARRAY['draft'::"text", 'rejected'::"text"]))))));



CREATE POLICY "receipt_lines_draft_update" ON "public"."receipt_lines" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM ("public"."profiles" "p"
     JOIN "public"."receipt_documents" "d" ON (("d"."id" = "receipt_lines"."receipt_id")))
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_lines"."facility_id") AND ("d"."facility_id" = "receipt_lines"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])) AND ("d"."status" = ANY (ARRAY['draft'::"text", 'rejected'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."profiles" "p"
     JOIN "public"."receipt_documents" "d" ON (("d"."id" = "receipt_lines"."receipt_id")))
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_lines"."facility_id") AND ("d"."facility_id" = "receipt_lines"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text", 'petugas_gudang'::"text"])) AND ("d"."status" = ANY (ARRAY['draft'::"text", 'rejected'::"text"]))))));



CREATE POLICY "receipt_lines_member_read" ON "public"."receipt_lines" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "receipt_lines"."facility_id") AND "p"."active"))));



ALTER TABLE "public"."stock_locations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."stock_opname_lines" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."stock_opname_sessions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."therapeutic_classes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "therapeutic_classes_admin_delete" ON "public"."therapeutic_classes" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "therapeutic_classes"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "therapeutic_classes_admin_insert" ON "public"."therapeutic_classes" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "therapeutic_classes"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "therapeutic_classes_admin_update" ON "public"."therapeutic_classes" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "therapeutic_classes"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "therapeutic_classes"."facility_id") AND "p"."active" AND ("p"."role" = ANY (ARRAY['admin'::"text", 'apoteker'::"text"]))))));



CREATE POLICY "therapeutic_classes_member_read" ON "public"."therapeutic_classes" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "therapeutic_classes"."facility_id") AND "p"."active"))));



CREATE POLICY "transactions_member_read" ON "public"."inventory_transactions" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = ( SELECT "auth"."uid"() AS "uid")) AND ("p"."facility_id" = "inventory_transactions"."facility_id") AND "p"."active"))));



GRANT USAGE ON SCHEMA "private" TO "authenticated";



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "private"."approve_and_post_receipt"("p_receipt_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."approve_and_post_receipt"("p_receipt_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."capture_audit_event"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."post_opening_stock_opname"("p_session_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."post_opening_stock_opname"("p_session_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."prevent_audit_event_mutation"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."prevent_inventory_transaction_mutation"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "private"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "private"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "private"."validate_inventory_transaction_reversal"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."admin_list_facility_users"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_list_facility_users"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_list_facility_users"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_update_facility_user"("p_user_id" "uuid", "p_role" "text", "p_active" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_update_facility_user"("p_user_id" "uuid", "p_role" "text", "p_active" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_update_facility_user"("p_user_id" "uuid", "p_role" "text", "p_active" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."approve_and_post_receipt"("p_receipt_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."approve_and_post_receipt"("p_receipt_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."approve_and_post_receipt"("p_receipt_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."post_manual_issue"("p_location_id" "uuid", "p_item_id" "uuid", "p_batch_id" "uuid", "p_quantity" numeric, "p_issue_date" "date", "p_recipient" "text", "p_notes" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."post_stock_opname"("p_session_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."post_stock_opname"("p_session_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."post_stock_opname"("p_session_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."reverse_inventory_transaction"("p_transaction_id" "uuid", "p_reason" "text") TO "service_role";



GRANT ALL ON TABLE "public"."audit_events" TO "service_role";
GRANT SELECT ON TABLE "public"."audit_events" TO "authenticated";



GRANT ALL ON TABLE "public"."catalog_staging" TO "authenticated";
GRANT ALL ON TABLE "public"."catalog_staging" TO "service_role";



GRANT ALL ON TABLE "public"."facilities" TO "authenticated";
GRANT ALL ON TABLE "public"."facilities" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_batches" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_batches" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_items" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_items" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_transactions" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_transactions" TO "service_role";



GRANT ALL ON TABLE "public"."item_aliases" TO "authenticated";
GRANT ALL ON TABLE "public"."item_aliases" TO "service_role";



GRANT ALL ON TABLE "public"."item_barcodes" TO "authenticated";
GRANT ALL ON TABLE "public"."item_barcodes" TO "service_role";



GRANT ALL ON TABLE "public"."item_units" TO "authenticated";
GRANT ALL ON TABLE "public"."item_units" TO "service_role";



GRANT ALL ON TABLE "public"."profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles" TO "service_role";



GRANT ALL ON TABLE "public"."receipt_documents" TO "authenticated";
GRANT ALL ON TABLE "public"."receipt_documents" TO "service_role";



GRANT ALL ON TABLE "public"."receipt_lines" TO "authenticated";
GRANT ALL ON TABLE "public"."receipt_lines" TO "service_role";



GRANT ALL ON TABLE "public"."stock_locations" TO "authenticated";
GRANT ALL ON TABLE "public"."stock_locations" TO "service_role";



GRANT ALL ON TABLE "public"."stock_opname_lines" TO "authenticated";
GRANT ALL ON TABLE "public"."stock_opname_lines" TO "service_role";



GRANT ALL ON TABLE "public"."stock_opname_sessions" TO "authenticated";
GRANT ALL ON TABLE "public"."stock_opname_sessions" TO "service_role";



GRANT ALL ON TABLE "public"."therapeutic_classes" TO "authenticated";
GRANT ALL ON TABLE "public"."therapeutic_classes" TO "service_role";



GRANT ALL ON TABLE "public"."v_audit_opname_reconciliation" TO "authenticated";
GRANT ALL ON TABLE "public"."v_audit_opname_reconciliation" TO "service_role";



GRANT ALL ON TABLE "public"."v_audit_receipt_evidence" TO "authenticated";
GRANT ALL ON TABLE "public"."v_audit_receipt_evidence" TO "service_role";



GRANT ALL ON TABLE "public"."v_stock_balances" TO "authenticated";
GRANT ALL ON TABLE "public"."v_stock_balances" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";








REVOKE ALL ON SCHEMA public FROM anon;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
