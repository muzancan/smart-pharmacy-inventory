# SENAPHARM Staging Baseline

This directory contains a point-in-time schema snapshot used ONLY to initialize Supabase project `jhbqdgmjjxnamoxcgadr` (senapharm-staging).

- Exported from Production project `xfedlqcrppdtsxmwabpb` as schema-only; no application rows or Storage objects were copied.
- The baseline was applied to Staging and recorded there as migration `20261127080143_baseline_production_schema_public_private`.
- The snapshot intentionally removes broad `anon` grants and appends explicit revokes. Authenticated grants and RLS policies are retained from the schema snapshot.
- Do NOT run this snapshot against Production or any populated database. It is not an incremental migration and must not be placed in `supabase/migrations` for automatic Production deployment.
- The separate Storage bucket/policies are recorded in `20261127080210_stage_storage_bucket_and_facility_policies.sql`.
