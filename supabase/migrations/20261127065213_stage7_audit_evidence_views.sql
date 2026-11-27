-- Stage 7: facility-scoped audit evidence and stock-opname reconciliation views.
-- Both views use security_invoker so underlying table grants and RLS policies apply.
create or replace view public.v_audit_opname_reconciliation
with (security_invoker = true)
as
select
  s.id as session_id, s.facility_id, s.location_id, l.name as location_name,
  s.opname_number, s.opname_date, s.opname_type, s.posted_at, s.posted_by,
  x.id as line_id, x.item_id, i.item_code, i.item_name, x.batch_id,
  b.batch_number, b.expiry_date, x.unit, x.system_quantity,
  x.physical_quantity, (x.physical_quantity - x.system_quantity) as variance_quantity,
  x.line_notes, x.counted_by, x.counted_at, x.system_snapshot_at
from public.stock_opname_sessions s
join public.stock_opname_lines x on x.session_id=s.id and x.facility_id=s.facility_id
join public.stock_locations l on l.id=s.location_id and l.facility_id=s.facility_id
join public.inventory_items i on i.id=x.item_id and i.facility_id=s.facility_id
join public.inventory_batches b on b.id=x.batch_id and b.facility_id=s.facility_id
where s.status='posted';

create or replace view public.v_audit_receipt_evidence
with (security_invoker = true)
as
select
  d.id as receipt_id, d.facility_id, d.location_id, l.name as location_name,
  d.document_number, d.document_date, d.source_name, d.reference_number,
  d.source_document, d.storage_path, d.original_filename, d.mime_type,
  d.status, d.created_by, d.submitted_at, d.verified_by, d.verified_at,
  d.verification_notes, d.posted_by, d.posted_at,
  x.id as line_id, x.line_number, x.item_id, i.item_code,
  coalesce(i.item_name,x.document_item_name) as item_name, x.document_item_name,
  x.document_batch_number, x.document_expiry_date, x.document_quantity,
  x.physical_quantity, x.unit, x.unit_price, x.source_fund,
  x.physical_batch_number, x.physical_expiry_date,
  x.physical_item_confirmed, x.physical_quantity_confirmed, x.verification_note
from public.receipt_documents d
join public.receipt_lines x on x.receipt_id=d.id and x.facility_id=d.facility_id
join public.stock_locations l on l.id=d.location_id and l.facility_id=d.facility_id
left join public.inventory_items i on i.id=x.item_id and i.facility_id=d.facility_id;

grant select on public.v_audit_opname_reconciliation to authenticated;
grant select on public.v_audit_receipt_evidence to authenticated;
