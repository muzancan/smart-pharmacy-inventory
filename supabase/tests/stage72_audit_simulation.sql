-- SENAPHARM Stage 7.2 audit simulation.
-- Run only against an isolated test project or with an authorized admin test profile.
-- Every inserted record, ledger event, and audit event is rolled back at the end.
begin;

select set_config(
  'request.jwt.claim.sub',
  (select id::text from public.profiles where active=true and role='admin' order by created_at limit 1),
  true
);

do $$
declare
  v_user uuid := auth.uid();
  v_fac uuid;
  v_loc uuid;
  v_item uuid := gen_random_uuid();
  v_receipt uuid := gen_random_uuid();
  v_line uuid := gen_random_uuid();
  v_bad_receipt uuid := gen_random_uuid();
  v_bad_line uuid := gen_random_uuid();
  v_batch uuid;
  v_issue uuid := gen_random_uuid();
  v_session uuid := gen_random_uuid();
  v_opline uuid := gen_random_uuid();
  v_result jsonb;
  v_balance numeric;
  v_variance numeric;
  v_receipt_audit integer;
  v_total_audit integer;
begin
  select facility_id into v_fac from public.profiles where id=v_user and active=true and role='admin';
  if v_fac is null then raise exception 'No active admin test profile'; end if;
  select id into v_loc from public.stock_locations where facility_id=v_fac and is_active=true order by name limit 1;
  if v_loc is null then raise exception 'No active stock location for test facility'; end if;

  insert into public.inventory_items(id,facility_id,item_code,item_name,item_type,base_unit,is_active,catalog_origin)
  values(v_item,v_fac,'SIM72-'||substr(gen_random_uuid()::text,1,8),'SIMULASI AUDIT TABLET','obat','tablet',true,'local');

  insert into public.receipt_documents(id,facility_id,location_id,document_number,document_date,source_name,reference_number,source_document,status,created_by,storage_path,original_filename,mime_type)
  values(v_receipt,v_fac,v_loc,'SIM72-'||substr(gen_random_uuid()::text,1,8),current_date,'PBF SIMULASI','REF-SIM72','SBBK','draft',v_user,v_fac::text||'/simulation/evidence.pdf','evidence.pdf','application/pdf');

  insert into public.receipt_lines(id,facility_id,receipt_id,line_number,item_id,document_item_name,document_batch_number,document_expiry_date,document_quantity,physical_quantity,unit,physical_batch_number,physical_expiry_date,physical_item_confirmed,physical_quantity_confirmed,verification_note)
  values(v_line,v_fac,v_receipt,1,v_item,'SIMULASI AUDIT TABLET','BATCH-SIM72',current_date+365,10,10,'tablet','BATCH-SIM72',current_date+365,true,true,'Pemeriksaan fisik simulasi cocok dengan dokumen');

  update public.receipt_documents set status='submitted',submitted_at=now() where id=v_receipt;
  v_result := public.approve_and_post_receipt(v_receipt);
  -- Negative test: incomplete physical verification must block receipt posting.
  insert into public.receipt_documents(id,facility_id,location_id,document_number,document_date,source_name,source_document,status,created_by)
  values(v_bad_receipt,v_fac,v_loc,'SIM72-BAD-'||substr(gen_random_uuid()::text,1,8),current_date,'PBF SIMULASI','SBBK','draft',v_user);
  insert into public.receipt_lines(id,facility_id,receipt_id,line_number,item_id,document_item_name,document_batch_number,document_expiry_date,document_quantity,unit)
  values(v_bad_line,v_fac,v_bad_receipt,1,v_item,'SIMULASI BARIS TIDAK LENGKAP','BATCH-BAD-SIM72',current_date+365,5,'tablet');
  update public.receipt_documents set status='submitted',submitted_at=now() where id=v_bad_receipt;
  begin
    perform public.approve_and_post_receipt(v_bad_receipt);
    raise exception 'FAIL incomplete receipt unexpectedly posted';
  exception when others then
    if sqlerrm like 'FAIL %' then raise; end if;
  end;
  if exists(select 1 from public.inventory_transactions where source_id=v_bad_receipt) then
    raise exception 'FAIL incomplete receipt created ledger transaction';
  end if;

  select id into v_batch from public.inventory_batches where facility_id=v_fac and item_id=v_item and batch_number='BATCH-SIM72';
  select coalesce(sum(current_quantity),0) into v_balance from public.v_stock_balances where facility_id=v_fac and location_id=v_loc and item_id=v_item and batch_id=v_batch;
  if v_balance <> 10 then raise exception 'FAIL receipt balance: expected 10, got %',v_balance; end if;

  insert into public.inventory_transactions(id,facility_id,location_id,item_id,batch_id,transaction_type,quantity_delta,unit,source_type,source_id,notes,created_by)
  values(v_issue,v_fac,v_loc,v_item,v_batch,'pengeluaran',-2,'tablet','manual_issue',gen_random_uuid(),'Pengeluaran uji Stage 7.2',v_user);
  select coalesce(sum(current_quantity),0) into v_balance from public.v_stock_balances where facility_id=v_fac and location_id=v_loc and item_id=v_item and batch_id=v_batch;
  if v_balance <> 8 then raise exception 'FAIL issue balance: expected 8, got %',v_balance; end if;

  v_result := public.reverse_inventory_transaction(v_issue,'Koreksi simulasi pengeluaran salah minimal 10 karakter');
  select coalesce(sum(current_quantity),0) into v_balance from public.v_stock_balances where facility_id=v_fac and location_id=v_loc and item_id=v_item and batch_id=v_batch;
  if v_balance <> 10 then raise exception 'FAIL reversal balance: expected 10, got %',v_balance; end if;

  begin
    perform public.reverse_inventory_transaction(v_issue,'Percobaan reversal duplikat untuk uji kontrol');
    raise exception 'FAIL duplicate reversal unexpectedly succeeded';
  exception when others then
    if sqlerrm like 'FAIL %' then raise; end if;
  end;

  insert into public.stock_opname_sessions(id,facility_id,location_id,opname_number,opname_date,opname_type,status,notes,created_by)
  values(v_session,v_fac,v_loc,'SIM72-OP-'||substr(gen_random_uuid()::text,1,8),current_date,'berkala','draft','Sesi simulasi audit Stage 7.2',v_user);
  insert into public.stock_opname_lines(id,facility_id,session_id,item_id,batch_id,physical_quantity,unit,line_notes,system_quantity,system_snapshot_at,counted_by,counted_at)
  values(v_opline,v_fac,v_session,v_item,v_batch,9,'tablet','Selisih simulasi minus satu',10,now(),v_user,now());

  v_result := public.post_stock_opname(v_session);
  select coalesce(sum(current_quantity),0) into v_balance from public.v_stock_balances where facility_id=v_fac and location_id=v_loc and item_id=v_item and batch_id=v_batch;
  if v_balance <> 9 then raise exception 'FAIL opname final balance: expected 9, got %',v_balance; end if;

  select variance_quantity into v_variance from public.v_audit_opname_reconciliation where session_id=v_session and line_id=v_opline;
  if v_variance <> -1 then raise exception 'FAIL reconciliation variance: expected -1, got %',v_variance; end if;

  select count(*) into v_receipt_audit from public.audit_events where facility_id=v_fac and record_id in (v_receipt,v_line);
  if v_receipt_audit < 3 then raise exception 'FAIL receipt audit events: expected >=3, got %',v_receipt_audit; end if;
  select count(*) into v_total_audit from public.audit_events where facility_id=v_fac and record_id in (v_receipt,v_line,v_issue,v_session,v_opline);
  if v_total_audit < 8 then raise exception 'FAIL total audit events: expected >=8, got %',v_total_audit; end if;

  raise notice 'PASS Stage 7.2: valid receipt=10; incomplete receipt blocked; issue=8; reversal=10; opname=9; variance=-1; receipt_audit=%; total_audit=%',
    v_receipt_audit,v_total_audit;
end $$;

-- The transaction is intentionally not committed. This also removes all audit events.
rollback;
