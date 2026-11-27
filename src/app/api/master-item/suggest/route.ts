import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => cookieStore.getAll(), setAll: (values) => values.forEach(({ name, value, options }) => cookieStore.set(name, value, options)) }
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesi login tidak valid." }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("role,active").eq("id", user.id).single();
  if (!profile?.active || !["admin","apoteker"].includes(profile.role)) return NextResponse.json({ error: "Akses tidak diizinkan." }, { status: 403 });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return NextResponse.json({ error: "AI belum dikonfigurasi. Tambahkan GEMINI_API_KEY pada environment Vercel." }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  const itemName = String(body.item_name || "").trim();
  const itemType = body.item_type === "bmhp" ? "bmhp" : "obat";
  if (!itemName || itemName.length > 180) return NextResponse.json({ error: "Nama item wajib diisi (maksimal 180 karakter)." }, { status: 400 });
  const prompt = `Bantu menyiapkan DRAF master farmasi Indonesia dari teks nama item berikut. Nama sumber: "${itemName}". Jenis usulan: ${itemType}. Keluarkan JSON saja dengan field generic_name, ingredient_text, strength, dosage_form, route_of_administration, proposed_inventory_category. Hanya isi atribut yang benar-benar eksplisit atau dapat diidentifikasi dengan keyakinan tinggi dari nama sumber. Jangan menebak komposisi merek, konsentrasi, rute, atau kategori jika tidak jelas. Untuk BMHP, jangan mengisi zat aktif obat. Kategori hanya obat, bmhp, alkes, reagen, lainnya, atau belum_diklasifikasi. Jika ragu, gunakan string kosong atau belum_diklasifikasi. Ini hanya saran draf, bukan verifikasi apoteker.`;
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.1 } }),
      signal: AbortSignal.timeout(18000)
    });
    type GeminiPayload = { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const payload = await response.json().catch(() => ({})) as GeminiPayload;
    if (!response.ok) return NextResponse.json({ error: "AI tidak berhasil menganalisis nama item. Periksa konfigurasi Gemini atau coba lagi." }, { status: 502 });
    const raw = payload?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("").trim() || "{}";
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return NextResponse.json({ generic_name: String(parsed.generic_name || ""), ingredient_text: String(parsed.ingredient_text || ""), dosage_form: String(parsed.dosage_form || ""), strength: String(parsed.strength || ""), route_of_administration: String(parsed.route_of_administration || ""), proposed_inventory_category: ["obat","bmhp","alkes","reagen","lainnya","belum_diklasifikasi"].includes(String(parsed.proposed_inventory_category || "")) ? String(parsed.proposed_inventory_category) : "belum_diklasifikasi" });
  } catch {
    return NextResponse.json({ error: "Koneksi AI gagal atau waktu analisis habis." }, { status: 503 });
  }
}
