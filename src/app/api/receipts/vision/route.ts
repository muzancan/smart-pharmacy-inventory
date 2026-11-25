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
          expiry: { type: "STRING", description: "Tanggal ED dalam YYYY-MM-DD. Untuk sumber hanya bulan/tahun, gunakan hari terakhir bulan tersebut. Untuk angka serial Excel yang jelas merupakan tanggal, konversi ke tanggal kalender. Jangan menebak bila ambigu." },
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

const extractionPrompt = `Anda adalah sistem ekstraksi dokumen farmasi. Baca dokumen SBBK dari gambar/PDF secara teliti. Tabel memiliki kolom berurutan: No | No. Batch | Nama Obat/Barang | Sediaan | Expired/ED | Jumlah Distribusi | Harga Satuan (Rp) | Jumlah (Rp) | Sumber Dana.\n\nATURAN PENTING:\n1. Ekstrak satu objek rows untuk SETIAP baris barang, pertahankan nomor baris asli; jangan hilangkan baris dan jangan membuat baris dari header/total. Periksa urutan baris dari atas ke bawah.\n2. Jangan menukar kolom. Nomor batch harus diambil hanya dari kolom No. Batch; nama barang hanya dari kolom Nama Obat/Barang; sediaan hanya dari kolom Sediaan; ED hanya dari kolom Expired/ED.\n3. Pertahankan nama obat, kekuatan, bentuk sediaan, nomor batch, sumber dana, dan digit sebagaimana tercetak. Jangan menyimpulkan nama atau batch dari pengetahuan farmasi.\n4. Normalisasi ED: hasilkan YYYY-MM-DD. Jika dokumen hanya menampilkan YYYY-MM atau MM/YYYY, gunakan hari terakhir pada bulan tersebut sebagai tanggal ED dan catat format sumber pada raw. Jika angka berupa serial tanggal Excel yang jelas, konversi ke tanggal kalender (sistem tanggal Excel 1900). Jika tidak yakin, isi expiry kosong dan catat teks sumber persis di raw. Jangan mengarang tanggal.\n5. Normalisasi angka Indonesia: hilangkan titik pemisah ribuan dan ubah koma desimal menjadi titik. Contoh 6.000 menjadi 6000; 336,33 menjadi 336.33; 2.017.980,00 menjadi 2017980.00. Jangan menggeser digit antar kolom.\n6. quantity adalah jumlah distribusi, unit_price adalah harga satuan, total_price adalah jumlah rupiah pada kolom Jumlah (Rp). Salin nilai yang terlihat; jangan menghitung untuk mengganti nilai dokumen.\n7. Untuk setiap baris, raw harus memuat transkripsi ringkas satu baris sesuai urutan kolom agar dapat diaudit. Jika satu karakter tidak jelas, tandai [tidak terbaca] di raw dan kosongkan hanya field terkait.\n8. documentText memuat nomor dokumen, tanggal, instansi pengirim, tujuan, dan catatan kualitas/ketidakjelasan. pageCount adalah jumlah halaman. Jangan menambahkan data yang tidak terlihat.`;

const verificationPrompt = (candidate: any) => \`Anda adalah pemeriksa dokumen kedua yang independen. Baca GAMBAR/PDF SBBK yang sama dari awal, jangan menganggap transkripsi kandidat benar. Kandidat hanya petunjuk untuk menemukan baris, bukan sumber kebenaran.

Tugas:
1. Hitung dan transkripsikan ulang setiap baris barang dari dokumen asli. Pertahankan urutan, jangan menghilangkan atau menambah baris.
2. Periksa setiap kolom secara visual sesuai batas kolom: No Batch, Nama Obat/Barang, Sediaan, ED, Jumlah Distribusi, Harga Satuan, Jumlah Rupiah, Sumber Dana.
3. Bandingkan hasil baca Anda dengan kandidat berikut dan koreksi hanya jika gambar jelas mendukung koreksi. Jangan salin kandidat secara otomatis.
4. Jangan menebak karakter yang kabur. Kosongkan field tersebut dan jelaskan pada raw.
5. Untuk angka Indonesia, pertahankan digit dan normalisasi 6.000 menjadi 6000; 336,33 menjadi 336.33; 2.017.980,00 menjadi 2017980.00.
6. Keluaran harus mengikuti schema JSON yang sama. raw harus memuat transkripsi ringkas dari gambar asli, bukan mengulang kandidat.
7. Jangan menghitung untuk mengganti angka dokumen; hanya lakukan pemeriksaan aritmetika sebagai kontrol.

KANDIDAT PEMBACAAN PERTAMA:
\${JSON.stringify(candidate)}

Sekarang baca ulang gambar sumber dan keluarkan hasil yang sudah Anda verifikasi.\`;


const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type GeminiAttempt = {
  ok: boolean;
  status: number;
  payload: any;
  message: string;
};

async function callGemini(model: string, key: string, mimeType: string, base64: string, prompt = extractionPrompt): Promise<GeminiAttempt> {
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: base64 } }
            ]
          }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: schema,
            temperature: 0.1,
            maxOutputTokens: 12000
          }
        }),
        signal: AbortSignal.timeout(35000)
      }
    );

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        payload,
        message: String(payload?.error?.message || "Layanan Gemini tidak dapat memproses dokumen.")
      };
    }
    return { ok: true, status: response.status, payload, message: "" };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      ok: false,
      status: timedOut ? 504 : 503,
      payload: null,
      message: timedOut ? "Waktu respons Gemini habis." : "Koneksi ke layanan Gemini terputus."
    };
  }
}

function isRetryable(result: GeminiAttempt) {
  if (RETRYABLE_STATUS.has(result.status)) return true;
  const message = result.message.toLowerCase();
  return /high demand|overload|temporar|try again|unavailable|rate limit|resource_exhausted/.test(message);
}

function friendlyProviderError(result: GeminiAttempt) {
  const message = result.message.toLowerCase();
  if (result.status === 429 || /resource_exhausted|quota/.test(message)) {
    return "Kuota atau batas permintaan Gemini sedang tercapai. Tunggu sebentar lalu coba lagi.";
  }
  if (result.status === 503 || /high demand|overload|unavailable/.test(message)) {
    return "Server Gemini sedang padat. Sistem sudah mencoba ulang dan model cadangan; silakan coba lagi beberapa saat.";
  }
  if (result.status === 504 || /waktu respons/.test(message)) {
    return "Analisis melewati batas waktu. Coba dokumen dengan ukuran lebih kecil atau ulangi beberapa saat lagi.";
  }
  if (result.status === 400) return "Format permintaan ditolak Gemini. Periksa format dokumen dan konfigurasi model.";
  if (result.status === 401 || result.status === 403) return "Gemini menolak autentikasi. Periksa konfigurasi API key pada environment Vercel.";
  if (result.status === 404) return "Model Gemini tidak tersedia untuk API key ini. Periksa GEMINI_VISION_MODEL pada environment Vercel.";
  return "Gemini Vision belum berhasil menganalisis dokumen. Silakan coba lagi.";
}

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
      return NextResponse.json({
        error: "Gemini Vision belum dikonfigurasi. Tambahkan GEMINI_API_KEY pada environment server lalu redeploy.",
        retryable: false
      }, { status: 503 });
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "File SBBK tidak ditemukan." }, { status: 400 });
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
      return NextResponse.json({ error: "Format harus PDF, JPG, atau PNG." }, { status: 400 });
    }
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "Ukuran dokumen maksimal 15 MB." }, { status: 400 });

    const bytes = Buffer.from(await file.arrayBuffer());
    const base64 = bytes.toString("base64");
    const primaryModel = process.env.GEMINI_VISION_MODEL || "gemini-3.8-flash";
    const fallbackModel = process.env.GEMINI_VISION_FALLBACK_MODEL || "gemini-3.5-flash-lite";
    const models = [primaryModel, ...(fallbackModel !== primaryModel ? [fallbackModel] : [])];
    let lastFailure: GeminiAttempt | null = null;
    let attempts = 0;
    let successfulPayload: any = null;
    let successfulModel = "";

    // Maximum three calls overall: retry the primary once, then use one fallback attempt.
    for (const [modelIndex, model] of models.entries()) {
      const attemptsForModel = modelIndex === 0 ? 2 : 1;
      for (let attemptIndex = 0; attemptIndex < attemptsForModel; attemptIndex++) {
        attempts += 1;
        const result = await callGemini(model, key, file.type, base64);
        if (result.ok) {
          successfulPayload = result.payload;
          successfulModel = model;
          break;
        }
        lastFailure = result;
        console.error("[SENAPHARM AI Vision]", {
          model,
          status: result.status,
          attempt: attempts,
          message: result.message.slice(0, 240)
        });
        if (!isRetryable(result)) break;
        if (attemptIndex < attemptsForModel - 1) await sleep(1200);
      }
      if (successfulPayload) break;
      if (lastFailure && !isRetryable(lastFailure)) break;
      if (modelIndex === 0 && models.length > 1) await sleep(700);
    }

    if (!successfulPayload) {
      const failure = lastFailure || {
        ok: false, status: 503, payload: null, message: "Layanan Gemini tidak merespons."
      };
      const status = failure.status === 429 ? 429 : failure.status === 504 ? 504 : 503;
      return NextResponse.json({
        error: friendlyProviderError(failure),
        code: failure.status,
        retryable: isRetryable(failure),
        attempts
      }, { status });
    }

    const outputText = successfulPayload?.candidates?.[0]?.content?.parts
      ?.map((part: { text?: string }) => part.text || "")
      .join("")
      .trim();

    if (!outputText) {
      return NextResponse.json({
        error: "Gemini tidak mengembalikan hasil. Coba unggah ulang dokumen yang lebih jelas.",
        retryable: true,
        attempts
      }, { status: 502 });
    }

    let result: any;
    try {
      result = JSON.parse(outputText);
    } catch {
      return NextResponse.json({
        error: "Hasil AI tidak berbentuk data yang valid. Ulangi analisis; dokumen asli tetap aman.",
        retryable: true,
        attempts
      }, { status: 502 });
    }

    // Independent second reading: the original document remains the only source of truth.
    let verificationStatus: "verified" | "discrepancies" | "unavailable" = "unavailable";
    let verificationModel = "";
    let flaggedRows = 0;
    let comparedRows = 0;
    const verifierModel = fallbackModel || primaryModel;
    const secondPass = await callGemini(verifierModel, key, file.type, base64, verificationPrompt(result));
    if (secondPass.ok) {
      const secondText = secondPass.payload?.candidates?.[0]?.content?.parts
        ?.map((part: { text?: string }) => part.text || "").join("").trim();
      let secondResult: any = null;
      try { secondResult = secondText ? JSON.parse(secondText) : null; } catch { secondResult = null; }
      if (secondResult && Array.isArray(secondResult.rows)) {
        verificationModel = verifierModel;
        const fields = ["name", "batch", "form", "expiry", "quantity", "unit", "unit_price", "total_price", "funding"];
        const labels: Record<string, string> = {
          name: "Nama obat/barang", batch: "Nomor batch", form: "Sediaan", expiry: "ED",
          quantity: "Jumlah distribusi", unit: "Satuan", unit_price: "Harga satuan",
          total_price: "Jumlah rupiah", funding: "Sumber dana"
        };
        const normalize = (field: string, value: unknown) => {
          const text = String(value ?? "").trim().toLocaleLowerCase("id-ID");
          return ["quantity", "unit_price", "total_price"].includes(field)
            ? text.replace(/[.\s]/g, "").replace(",", ".")
            : text.normalize("NFKC").replace(/\s+/g, " ");
        };
        const secondRows = new Map<number, any>(secondResult.rows.map((row: any, index: number) => [Number(row.line_number) || index + 1, row]));
        const firstRows = Array.isArray(result.rows) ? result.rows : [];
        const firstNumbers = new Set<number>();
        const mergedRows = firstRows.map((row: any, index: number) => {
          const line = Number(row.line_number) || index + 1;
          firstNumbers.add(line);
          const other = secondRows.get(line);
          const flags: string[] = [];
          if (!other) flags.push("Baris ini tidak ditemukan pada pembacaan AI kedua.");
          else {
            comparedRows += 1;
            for (const field of fields) {
              if (normalize(field, row[field]) !== normalize(field, other[field])) {
                flags.push(labels[field] + " berbeda antar pembacaan AI; periksa foto asli.");
              }
            }
          }
          return { ...row, review_flags: flags };
        });
        for (const [line, other] of secondRows) {
          if (!firstNumbers.has(line)) {
            mergedRows.push({
              ...other,
              review_flags: ["Baris hanya ditemukan pada pembacaan AI kedua; pastikan bukan duplikasi."]
            });
          }
        }
        if (firstRows.length !== secondResult.rows.length) {
          for (const row of mergedRows) {
            row.review_flags = [...(row.review_flags || []), "Jumlah baris berbeda antara dua pembacaan AI."];
          }
        }
        flaggedRows = mergedRows.filter((row: any) => row.review_flags?.length).length;
        result.rows = mergedRows.sort((a: any, b: any) => Number(a.line_number) - Number(b.line_number));
        verificationStatus = flaggedRows ? "discrepancies" : "verified";
        result.documentText = [result.documentText, "Verifikasi silang AI: " +
          (verificationStatus === "verified" ? "dua pembacaan sepakat pada seluruh kolom." :
            flaggedRows + " baris memiliki perbedaan yang harus dicocokkan dengan dokumen asli.")].filter(Boolean).join("\n");
      }
    } else {
      console.warn("[SENAPHARM AI Vision] Second-pass verification failed:", secondPass.status, secondPass.message);
    }

    return NextResponse.json({
      ...result,
      engine: "gemini-vision-double-pass",
      model: successfulModel,
      verification: { status: verificationStatus, model: verificationModel || null, comparedRows, flaggedRows },
      attempts: attempts + 1
    });
  } catch (error) {
    console.error("[SENAPHARM AI Vision] Request failed:", error);
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json({
      error: timedOut ? "Permintaan analisis melewati batas waktu. Silakan coba lagi." : "Terjadi kesalahan internal saat menyiapkan analisis SBBK.",
      retryable: true
    }, { status: timedOut ? 504 : 500 });
  }
}
