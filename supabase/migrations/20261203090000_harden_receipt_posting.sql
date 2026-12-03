-- Harden SBBK receipt approval and posting.
-- Inventory ledger quantities are always stored in each item's base unit.
-- Approval and posting remain one atomic PostgreSQL transaction.

create or replace function public.approve_and_post_receipt(p_receipt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_doc public.receipt_documents%rowtype;
  v_line public.receipt_lines%rowtype;
  v_item public.inventory_items%rowtype;
  v_location public.stock_locations%rowtype;
  v_batch_id uuid;
  v_conversion numeric;
  v_posted_quantity numeric;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Sesi login tidak valid';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_uid and active = true;

  if not found or v_profile.role not in ('admin', 'apoteker') then
    raise exception 'Hanya apoteker atau administrator aktif yang dapat menyetujui penerimaan';
  end if;

  select * into v_doc
  from public.receipt_documents
  where id = p_receipt_id
    and facility_id = v_profile.facility_id
  for update;

  if not found then
    raise exception 'Dokumen tidak ditemukan';
  end if;

  if v_doc.status <> 'submitted' then
    raise exception 'Dokumen harus berstatus diajukan dan belum pernah diposting';
  end if;

  if v_doc.created_by = v_uid then
    raise exception 'Penerimaan harus disetujui oleh petugas lain (pemisahan pembuat dan penyetuju)';
  end if;

  select * into v_location
  from public.stock_locations
  where id = v_doc.location_id
    and facility_id = v_doc.facility_id
    and is_active = true
  for update;

  if not found then
    raise exception 'Lokasi penyimpanan tidak aktif atau bukan milik fasilitas ini';
  end if;

  if not exists (
    select 1 from public.receipt_lines
    where receipt_id = v_doc.id
      and facility_id = v_doc.facility_id
  ) then
    raise exception 'Dokumen belum memiliki rincian barang';
  end if;

  if exists (
    select 1
    from public.receipt_lines
    where receipt_id = v_doc.id
      and (
        facility_id <> v_doc.facility_id
        or item_id is null
        or document_quantity <= 0
        or physical_quantity is null
        or physical_quantity <= 0
        or not physical_item_confirmed
        or not physical_quantity_confirmed
        or nullif(btrim(physical_batch_number), '') is null
        or physical_expiry_date is null
        or physical_expiry_date < current_date
      )
  ) then
    raise exception 'Ada baris yang belum lengkap atau batch sudah kedaluwarsa: periksa identitas, jumlah, batch, ED, dan konfirmasi fisik';
  end if;

  if exists (
    select 1
    from public.receipt_lines
    where receipt_id = v_doc.id
      and physical_quantity <> document_quantity
      and nullif(btrim(verification_note), '') is null
  ) then
    raise exception 'Setiap selisih jumlah dengan dokumen wajib diberi catatan';
  end if;

  for v_line in
    select *
    from public.receipt_lines
    where receipt_id = v_doc.id
      and facility_id = v_doc.facility_id
    order by line_number
  loop
    select * into v_item
    from public.inventory_items
    where id = v_line.item_id
      and facility_id = v_doc.facility_id
      and is_active = true;

    if not found then
      raise exception 'Master barang tidak valid atau nonaktif pada baris %', v_line.line_number;
    end if;

    if nullif(btrim(v_item.base_unit), '') is null then
      raise exception 'Satuan dasar master barang belum diisi pada baris %', v_line.line_number;
    end if;

    if lower(btrim(v_line.unit)) = lower(btrim(v_item.base_unit)) then
      v_conversion := 1;
    else
      select iu.conversion_to_base into v_conversion
      from public.item_units iu
      where iu.facility_id = v_doc.facility_id
        and iu.item_id = v_item.id
        and lower(btrim(iu.unit_name)) = lower(btrim(v_line.unit))
        and iu.conversion_to_base > 0
      limit 1;

      if v_conversion is null then
        raise exception 'Satuan "%" pada baris % belum memiliki konversi ke satuan dasar "%"',
          v_line.unit, v_line.line_number, v_item.base_unit;
      end if;
    end if;

    v_posted_quantity := v_line.physical_quantity * v_conversion;

    select id into v_batch_id
    from public.inventory_batches
    where facility_id = v_doc.facility_id
      and item_id = v_line.item_id
      and batch_number = btrim(v_line.physical_batch_number)
      and expiry_date = v_line.physical_expiry_date
    limit 1;

    if v_batch_id is null then
      insert into public.inventory_batches (
        facility_id, item_id, batch_number, expiry_date
      )
      values (
        v_doc.facility_id, v_line.item_id,
        btrim(v_line.physical_batch_number), v_line.physical_expiry_date
      )
      on conflict (facility_id, item_id, batch_number, expiry_date)
      do update set batch_number = excluded.batch_number
      returning id into v_batch_id;
    end if;

    insert into public.inventory_transactions (
      facility_id, location_id, item_id, batch_id,
      transaction_type, quantity_delta, unit, transaction_date,
      source_type, source_id, notes, created_by
    )
    values (
      v_doc.facility_id, v_doc.location_id, v_line.item_id, v_batch_id,
      'penerimaan', v_posted_quantity, v_item.base_unit,
      v_doc.document_date::timestamptz, 'sbbk', v_doc.id,
      'SBBK ' || v_doc.document_number || ' | Baris ' || v_line.line_number
        || ' | Diterima ' || v_line.physical_quantity || ' ' || v_line.unit
        || case when v_conversion <> 1
          then ' | Konversi ' || v_conversion || ' ' || v_item.base_unit || '/' || v_line.unit
          else ''
        end
        || case when nullif(btrim(v_line.verification_note), '') is not null
          then ' | ' || btrim(v_line.verification_note)
          else ''
        end,
      v_uid
    );

    v_count := v_count + 1;
    v_batch_id := null;
    v_conversion := null;
  end loop;

  update public.receipt_documents
  set status = 'posted',
      verified_by = v_uid,
      verified_at = now(),
      posted_by = v_uid,
      posted_at = now(),
      updated_at = now()
  where id = v_doc.id;

  return jsonb_build_object(
    'receipt_id', v_doc.id,
    'posted_lines', v_count,
    'status', 'posted'
  );
end;
$function$;

comment on function public.approve_and_post_receipt(uuid) is
  'Approves and posts a submitted SBBK receipt atomically. Enforces independent approver, active facility/location/item, non-expired batches, and base-unit conversion.';

revoke all on function public.approve_and_post_receipt(uuid) from public;
revoke all on function public.approve_and_post_receipt(uuid) from anon;
grant execute on function public.approve_and_post_receipt(uuid) to authenticated;
