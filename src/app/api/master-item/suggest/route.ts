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
  const prompt = `Identifikasi atribut master farmasi Indonesia dari nama item berikut. Jangan menebak atribut yang tidak didukung teks. Nama: "${itemName}". Jenis: ${itemType}. Keluarkan JSON saja dengan field dosage_form, strength, base_unit. dosage_form adalah bentuk sediaan jika eksplisit (tablet, kapsul, sirup, injeksi, salep, dll), strength adalah kekuatan/spesifikasi persis yang bisa dikenali (mis. 500 mg, 10 mg/mL, 5%), base_unit adalah satuan hitung dasar yang paling masuk akal (tablet, kapsul, mL, vial, ampul, pcs, lembar). Jika tidak jelas, isi string kosong. Jangan mengarang dosis atau komposisi.`;
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.1 } }),
      signal: AbortSignal.timeout(18000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return NextResponse.json({ error: "AI tidak berhasil menganalisis nama item. Periksa konfigurasi Gemini atau coba lagi." }, { status: 502 });
    const raw = payload?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("").trim() || "{}";
    const parsed = JSON.parse(raw);
    return NextResponse.json({ dosage_form: String(parsed.dosage_form || ""), strength: String(parsed.strength || ""), base_unit: String(parsed.base_unit || "") });
  } catch {
    return NextResponse.json({ error: "Koneksi AI gagal atau waktu analisis habis." }, { status: 503 });
  }
}
