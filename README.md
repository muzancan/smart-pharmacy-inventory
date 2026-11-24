# Smart Pharmacy Inventory

Aplikasi manajemen persediaan Obat dan BMHP untuk UPTD Puskesmas Senayang.

## Stack
- Next.js App Router + TypeScript
- Tailwind CSS
- Supabase Auth + PostgreSQL
- Framer Motion, Lucide React

## Local development
1. Install Node.js LTS.
2. Run `npm install`.
3. Copy the Supabase project URL and publishable key into `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Run `npm run dev`.
5. Open `http://localhost:3000`.

Never add a Supabase service-role or secret key to frontend environment variables or commit any `.env.local` file.

## Existing backend
Supabase project: `smart-pharmacy-inventory`
Project ref: `xfedlqcrppdtsxmwabpb`
Database is the source of truth. Keep the immutable inventory transaction ledger, RLS policies, batch/expiry tracking, and atomic opening-stock posting workflow. Do not replace the Supabase PostgreSQL ledger with a builder-managed MongoDB database.

## Current UI scope
- Login using Supabase email/password authentication
- Responsive dashboard shell
- Navigation for item master, stock opname, receipts, issues, stock card, stock transfers, locations, reports, and access management
- Summary cards currently show empty initial-state values; live database queries and transaction forms are the next implementation phase.

## Emergent handoff
Import this Next.js project from a private Git repository into Emergent when the repository is connected. Keep Supabase as the external PostgreSQL/Auth backend. Configure the same environment variable names in Emergent's project secrets. Set Supabase Auth Site URL and Redirect URLs to the deployed application origin before using email invitations/password recovery in production.
