# SENAPHARM AI WhatsApp — Phase 1

## Scope
This phase prepares an isolated WhatsApp Cloud API ingress for **internal staff only**. It does not change inventory tables, stock ledger logic, existing authentication, or existing UI. It does not send automatic replies yet.

## Architecture
- Meta WhatsApp Cloud API sends webhook events to Supabase Edge Function `whatsapp-webhook`.
- GET verifies Meta's webhook challenge using `WHATSAPP_VERIFY_TOKEN`.
- POST validates `X-Hub-Signature-256` against `META_APP_SECRET` before parsing or persisting the event.
- Only active E.164 phone numbers in `wa_internal_contacts` are accepted.
- Inbound message IDs are unique, making retries idempotent.
- WhatsApp tables deny direct `anon` and `authenticated` access; only server-side service role can access them.

## Meta setup required
1. Create or select a Meta Business Portfolio for the health facility.
2. Create a Meta Developer App and add the WhatsApp product.
3. Create a **new dedicated WhatsApp Business Platform number**. Do not connect a staff member's personal WhatsApp number.
4. Complete the number registration and business display-name review required by Meta.
5. In WhatsApp > Configuration, set the callback URL to:
   `https://xfedlqcrppdtsxmwabpb.supabase.co/functions/v1/whatsapp-webhook`
6. Set a long random verify token. Save it as `WHATSAPP_VERIFY_TOKEN` in Supabase Edge Function secrets.
7. Save the Meta App Secret as `META_APP_SECRET` in Supabase Edge Function secrets. Never commit either secret.
8. Subscribe the WhatsApp webhook to the `messages` field.
9. Add each authorized staff WhatsApp number to `wa_internal_contacts` in E.164 format (example format: `+628xxxxxxxxxx`). Do not add public/patient numbers in this internal deployment.

## Supabase deployment
Apply the migration in this directory to project `xfedlqcrppdtsxmwabpb`, then deploy function `whatsapp-webhook`. The function needs the standard Supabase Edge Function environment variables plus `META_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN`.

## Verification checklist
- Meta GET challenge returns the exact challenge only for the correct verify token.
- POST without a valid `X-Hub-Signature-256` returns 401.
- Valid event from a non-allowlisted number is acknowledged but not stored.
- Valid event from an active allowlisted number creates/updates its conversation and stores one message.
- Replaying the same provider message ID does not create a duplicate.
- Existing inventory tables and transactions remain unchanged.

## Next phase
Add Gemini response generation, admin inbox and human takeover. Do not enable AI replies until staff allowlist, message retention policy, AI safety prompt, and operator handoff have been reviewed.
