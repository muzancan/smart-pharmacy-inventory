-- Capture edits to detail rows that carry the actual stock evidence.
drop trigger if exists trg_audit_receipt_lines on public.receipt_lines;
create trigger trg_audit_receipt_lines
after insert or update or delete on public.receipt_lines
for each row execute function private.capture_audit_event();

drop trigger if exists trg_audit_stock_opname_lines on public.stock_opname_lines;
create trigger trg_audit_stock_opname_lines
after insert or update or delete on public.stock_opname_lines
for each row execute function private.capture_audit_event();
