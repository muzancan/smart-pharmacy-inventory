import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://smart-pharmacy-inventory-alpha.vercel.app",
  "Access-Control-Allow-Headers": "content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function hex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyMetaSignature(rawBody: string, signature: string, appSecret: string) {
  if (!signature.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const expected = `sha256=${hex(digest)}`;
  if (expected.length !== signature.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return mismatch === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN");
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (!verifyToken || mode !== "subscribe" || token !== verifyToken || !challenge) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }
    return new Response(challenge, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  const appSecret = Deno.env.get("META_APP_SECRET");
  const signature = req.headers.get("x-hub-signature-256") ?? "";
  const rawBody = await req.text();
  if (!appSecret || !(await verifyMetaSignature(rawBody, signature, appSecret))) {
    return new Response("Invalid signature", { status: 401, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Server configuration incomplete" }, 500);

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Acknowledge non-message events (e.g. delivery/read receipts) without storing them.
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  for (const entry of entries) {
    for (const change of entry?.changes ?? []) {
      if (change?.field !== "messages") continue;
      const value = change?.value ?? {};
      for (const message of value?.messages ?? []) {
        const phone = typeof message?.from === "string" ? `+${message.from.replace(/^\+/, "")}` : "";
        if (!phone || !message?.id) continue;

        const { data: contact, error: contactError } = await supabase
          .from("wa_internal_contacts")
          .select("id")
          .eq("phone_e164", phone)
          .eq("is_active", true)
          .maybeSingle();

        // Internal-only allowlist: silently ignore unknown numbers.
        if (contactError || !contact) continue;

        const { data: conversation, error: conversationError } = await supabase
          .from("wa_conversations")
          .upsert({
            contact_id: contact.id,
            contact_phone: phone,
            last_message_at: new Date(Number(message.timestamp ?? Date.now() / 1000) * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          }, { onConflict: "contact_phone" })
          .select("id")
          .single();

        if (conversationError || !conversation) {
          console.error("Conversation persistence failed", conversationError?.message);
          continue;
        }

        const messageType = typeof message.type === "string" ? message.type : "unknown";
        const body = messageType === "text" && typeof message.text?.body === "string"
          ? message.text.body.slice(0, 8000)
          : null;

        const { error: messageError } = await supabase.from("wa_messages").upsert({
          conversation_id: conversation.id,
          provider_message_id: message.id,
          direction: "inbound",
          message_type: messageType,
          body,
          provider_timestamp: message.timestamp
            ? new Date(Number(message.timestamp) * 1000).toISOString()
            : null,
          metadata: { from: phone, type: messageType },
        }, { onConflict: "provider_message_id", ignoreDuplicates: true });

        if (messageError) console.error("Message persistence failed", messageError.message);
      }
    }
  }

  return json({ received: true });
});
