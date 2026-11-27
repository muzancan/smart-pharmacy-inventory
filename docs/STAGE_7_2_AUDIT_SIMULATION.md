# SENAPHARM Stage 7.2 — Audit Simulation & Evidence Validation

## Purpose
Validate the complete inventory audit trail without retaining test data in the facility ledger.

## Automated database simulation
Run `supabase/tests/stage72_audit_simulation.sql` only against an isolated test project or an explicitly approved test environment. The script uses an active admin profile and active stock location, creates uniquely named temporary test item/receipt/batch/transactions/opname records, and ends with ROLLBACK.

### Scenario and expected balances
| Step | Expected balance |
|---|---:|
| Receive 10 units from SBBK after physical confirmation | 10 |
| Issue 2 units | 8 |
| Reverse the issue with a reason | 10 |
| Post stock opname: physical 9 vs system 10 | 9 |
| Reconciliation variance | -1 |

The script also checks that an incomplete receipt cannot be approved or create a ledger transaction, duplicate reversal is rejected, receipt header/detail audit events exist, and end-to-end audit events are recorded.

## Stage 7.2 execution record (2026-11-27)
- Database simulation executed against the hosted SENAPHARM project inside a single transaction.
- The SQL execution completed without an assertion exception.
- Follow-up counts after rollback: inventory_transactions=0, audit_events=0, receipt_documents=0, receipt_lines=0, stock_opname_sessions=0, stock_opname_lines=0, simulation inventory_items=0, simulation inventory_batches=0.
- This proves the SQL workflow and rollback isolation under the database execution context. It is not an authenticated browser end-to-end test and does not prove that a real user can upload/open a file.

## Storage access validation
- Storage objects RLS is enabled.
- Reproducible test: `supabase/tests/stage72_storage_rls.sql`.
- Executed the repository test file against the hosted project: `own_facility_object_visible=true`; `foreign_facility_object_hidden=true`.
- The synthetic metadata rows were rolled back; no binary object was uploaded.
- The bucket is private. Actual binary upload, signed URL creation/opening in a logged-in browser session remains a manual acceptance test.

## Explicit limitations / acceptance items
1. Use a dedicated non-production Supabase project and dedicated test users for repeatable browser E2E tests.
2. Upload a harmless approved PDF test document through the UI, verify it opens through a short-lived signed URL, and verify another facility cannot access it.
3. Validate role matrix with real admin, apoteker, and gudang accounts.
4. Verify source document metadata, receipt approval, ledger, reversal and posted opname in UI.
5. Do not treat this simulation as proof of physical stock, official evidence authenticity, or audit certification.
6. Existing Security Advisor warnings remain: two legacy public SECURITY DEFINER admin functions and leaked-password protection disabled. Remediate separately with regression tests.
