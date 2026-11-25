-- SENAPHARM AI WhatsApp foundation.
-- Isolated tables; existing inventory ledger and policies are untouched.

create table if not exists public.wa_internal_contacts (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null unique,
  display_name text,
  role_label text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wa_internal_contacts_phone_e164 check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

create table if not exists public.wa_conversations (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.wa_internal_contacts(id) on delete restrict,
  contact_phone text not null,
  status text not null default 'ai_active'
    check (status in ('ai_active', 'human_takeover', 'resolved')),
  assigned_to uuid references auth.users(id) on delete set null,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contact_phone)
);

create table if not exists public.wa_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  provider_message_id text unique,
  direction text not null check (direction in ('inbound', 'outbound')),
  message_type text not null default 'text',
  body text,
  provider_timestamp timestamptz,
  delivery_status text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists wa_messages_conversation_created_idx
  on public.wa_messages (conversation_id, created_at desc);
create index if not exists wa_conversations_status_last_message_idx
  on public.wa_conversations (status, last_message_at desc);

alter table public.wa_internal_contacts enable row level security;
alter table public.wa_conversations enable row level security;
alter table public.wa_messages enable row level security;

-- No browser/mobile role can read or mutate WhatsApp data directly.
revoke all on public.wa_internal_contacts from anon, authenticated;
revoke all on public.wa_conversations from anon, authenticated;
revoke all on public.wa_messages from anon, authenticated;
grant all on public.wa_internal_contacts to service_role;
grant all on public.wa_conversations to service_role;
grant all on public.wa_messages to service_role;
