import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";


export const maxDuration = 120;

const schema = {
  type: "object",
  additionalProperties: false,
  properties: {
    documentNumber: { type: "string" },
    documentDate: { type: "string", description: "Tanggal dokumen YYYY-MM-DD; kosong jika tidak terbaca." },
    sourceName: { type: "string" },
    documentText: { type: "string" },
    pageCount: { type: "integer" },
    rows: { type: "array", items: {
      type: "object", additionalProperties: false,
      properties: {
        line_number: { type: "integer" }, name: { type: "string" }, batch: { type: "string" },
        form: { type: "string" }, expiry: { type: "string" }, quantity: { type: "string" },
        unit: { type: "string" }, unit_price: { type: "string" }, total_price: { type: "string" },
        funding: { type: "string" }, raw: { type: "string" }
      },
      required: ["line_number","name","batch","form","expiry","quantity","unit","unit_price","total_price","funding","raw"]
    }}
  },
  required: ["documentNumber","documentDate","sourceName","documentText","pageCount","rows"]
};

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => cookieStore.getAll(), setAll: (values) => values.forEach(({ name, value, options }) => cookieStore.set(name, value, options)) } });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sesi login tidak valid." }, { status: 401 });
    const { data: profile } = await supabase.from("profiles").select("role,active").eq("id", user.id).single();
    if (!profile?.active || !["admin","apoteker","petugas_gudang"].includes(profile.role)) return NextResponse.json({ error: "Akses analisis SBBK tidak diizinkan." }, { status: 403 });
    const key = process.env.OPENAI_API_KEY;
    if (!key) return NextResponse.json({ error: "AI Vision belum dikonfigurasi. Tambahkan OPENAI_API_KEY pada environment server dan redeploy." }, { status: 503 });
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "File SBBK tidak ditemukan." }, { status: 400 });
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) return NextResponse.json({ error: "Format harus PDF, JPG, atau PNG." }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "Ukuran dokumen maksimal 15 MB." }, { status: 400 });

    const bytes = Buffer.from(await file.arrayBuffer());
    const dataUrl = `data:${file.type};base64,${bytes.toString("base64")}`;
    const fileContent = file.type === "application/pdf"
      ? { type: "input_file", filename: file.name.replace(/[^a-zA-Z0-9._-]/g, "_"), file_data: dataUrl, detail: "high" }
      : { type: "input_image", image_url: dataUrl, detail: "high" };

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_VISION_MODEL || "gpt-4.1-mini",
        store: false,
        input: [{ role: "user", content: [
          fileContent,
          { type: "input_text", text: "Analisis SBBK farmasi Indonesia dengan kemampuan visual AI. Baca seluruh halaman dan seluruh baris tabel. Urutan kolom: No, No. Batch, Nama Obat/Barang, Sediaan, Expired/ED, Jumlah Distribusi, Harga Satuan (Rp), Jumlah (Rp), Sumber Dana. Ambil hanya nilai yang benar-benar terlihat. Jangan menebak atau melengkapi digit kabur; jika tidak terbaca isi string kosong. Pertahankan nomor batch alfanumerik persis. Tanggal lengkap yang jelas menjadi YYYY-MM-DD; tanggal bulan/tahun saja kosongkan. Angka quantity/harga/total berupa digit tanpa simbol mata uang atau pemisah ribuan, desimal gunakan titik. Satu objek rows untuk setiap barang, jangan masukkan header atau total rekap sebagai barang. documentText berisi ringkasan header dan catatan ketidakjelasan. pageCount jumlah halaman." }
        ]}],
        text: { format: { type: "json_schema", name: "sbbk_vision_extraction", strict: true, schema } },
        max_output_tokens: 12000
      })
    });
    const payload = await response.json();
    if (!response.ok) return NextResponse.json({ error: payload?.error?.message || "Layanan AI Vision gagal." }, { status: 502 });
    const outputText = (payload.output || []).flatMap((item: { content?: Array<{ type?: string; text?: string }> }) => item.content || []).find((part: { type?: string }) => part.type === "output_text")?.text;
    if (!outputText) return NextResponse.json({ error: "AI tidak mengembalikan hasil terstruktur. Coba unggah ulang dokumen yang lebih jelas." }, { status: 502 });
    return NextResponse.json({ ...JSON.parse(outputText), engine: "openai-vision" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Kesalahan saat menganalisis SBBK." }, { status: 500 });
  }
}
