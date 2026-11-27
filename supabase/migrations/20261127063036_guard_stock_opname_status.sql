-- Prevent client-side promotion of a draft stock-opname session to posted.
-- Only private.post_stock_opname() may perform the posted transition.
drop policy if exists opname_admin_update on public.stock_opname_sessions;
create policy opname_admin_update
on public.stock_opname_sessions
for update
to authenticated
using (
  status = 'draft'
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.facility_id = stock_opname_sessions.facility_id
      and p.active = true
      and p.role = any (array['admin','apoteker','petugas_gudang'])
  )
)
with check (
  status in ('draft','cancelled')
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.facility_id = stock_opname_sessions.facility_id
      and p.active = true
      and p.role = any (array['admin','apoteker','petugas_gudang'])
  )
);

-- The public SQL wrapper is SECURITY INVOKER; the private function performs
-- role/facility/stock checks. No anonymous invocation is needed.
revoke all on function public.post_manual_issue(uuid,uuid,uuid,numeric,date,text,text) from anon, public;
grant execute on function public.post_manual_issue(uuid,uuid,uuid,numeric,date,text,text) to authenticated;
