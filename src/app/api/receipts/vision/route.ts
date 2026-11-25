import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

export const maxDuration = 120;

const schema = {
  type: "OBJECT",
  properties: {
    documentNumber: { type: "STRING" },
    documentDate: { type: "STRING", description: "Tanggal dokumen YYYY-MM-DD; kosong jika tidak terbaca." },
    sourceName: { type: "STRING" },
    documentText: { type: "STRING" },
    pageCount: { type: "INTEGER" },
    rows: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          line_number: { type: "INTEGER" },
          name: { type: "STRING" },
          batch: { type: "STRING" },
          form: { type: "STRING" },
          expiry: { type: "STRING" },
          quantity: { type: "STRING" },
          unit: { type: "STRING" },
          unit_price: { type: "STRING" },
          total_price: { type: "STRING" },
          funding: { type: "STRING" },
          raw: { type: "STRING" }
        },
        required: ["line_number", "name", "batch", "form", "expiry", "quantity", "unit", "unit_price", "total_price", "funding", "raw"]
      }
    }
  },
  required: ["documentNumber", "documentDate", "sourceName", "documentText", "pageCount", "rows"]
};

const extractionPrompt = `Analisis SBBK farmasi Indonesia dengan kemampuan visual AI. Baca seluruh halaman dan seluruh baris tabel. Urutan kolom: No, No. Batch, Nama Obat/Barang, Sediaan, Expired/ED, Jumlah Distribusi, Harga Satuan (Rp), Jumlah (Rp), Sumber Dana. Ambil hanya nilai yang benar-benar terlihat. Jangan menebak atau melengkapi digit kabur; jika tidak terbaca isi string kosong. Pertahankan nomor batch alfanumerik persis. Tanggal lengkap yang jelas menjadi YYYY-MM-DD; tanggal bulan/tahun saja kosongkan. Angka quantity/harga/total berupa digit tanpa simbol mata uang atau pemisah ribuan, desimal gunakan titik. Satu objek rows untuk setiap barang, jangan masukkan header atau total rekap sebagai barang. documentText berisi ringkasan header dan catatan ketidakjelasan. pageCount jumlah halaman.`;

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll: () => cookieStore.getAll(),
          setAll: (values) => values.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
        }
      }
    );

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sesi login tidak valid." }, { status: 401 });

    const { data: profile } = await supabase.from("profiles").select("role,active").eq("id", user.id).single();
    if (!profile?.active || !["admin", "apoteker", "petugas_gudang"].includes(profile.role)) {
      return NextResponse.json({ error: "Akses analisis SBBK tidak diizinkan." }, { status: 403 });
    }

    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      return NextResponse.json({ error: "Gemini Vision belum dikonfigurasi. Tambahkan GEMINI_API_KEY pada environment server lalu redeploy." }, { status: 503 });
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "File SBBK tidak ditemukan." }, { status: 400 });
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
      return NextResponse.json({ error: "Format harus PDF, JPG, atau PNG." }, { status: 400 });
    }
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "Ukuran dokumen maksimal 15 MB." }, { status: 400 });

    const bytes = Buffer.from(await file.arrayBuffer());
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_VISION_MODEL || "gemini-3.8-flash"}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [
              { text: extractionPrompt },
              { inline_data: { mime_type: file.type, data: bytes.toString("base64") } }
            ]
          }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: schema,
            temperature: 0.1,
            maxOutputTokens: 12000
          }
        }),
        signal: AbortSignal.timeout(110000)
      }
    );

    const payload = await response.json();
    if (!response.ok) {
      const message = payload?.error?.message || "Layanan Gemini Vision gagal.";
      return NextResponse.json({ error: message }, { status: response.status === 429 ? 429 : 502 });
    }

    const outputText = payload?.candidates?.[0]?.content?.parts
      ?.map((part: { text?: string }) => part.text || "")
      .join("")
      .trim();

    if (!outputText) {
      return NextResponse.json({ error: "Gemini tidak mengembalikan hasil. Coba unggah ulang dokumen yang lebih jelas." }, { status: 502 });
    }

    const result = JSON.parse(outputText);
    return NextResponse.json({ ...result, engine: "gemini-vision" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Kesalahan saat menganalisis SBBK." }, { status: 500 });
  }
}
