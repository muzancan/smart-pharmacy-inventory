"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, FileSpreadsheet, Upload, ShieldCheck, AlertTriangle, CheckCircle2, LoaderCircle, Database } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Row = {
  source_item_code: string;
  raw_item_name: string;
  normalized_item_name: string | null;
  proposed_inventory_category: string;
  proposed_therapeutic_class: string | null;
  proposed_therapeutic_subclass: string | null;
  ingredient_text: string | null;
  fornas_status: string;
  review_status: string;
  source_workbook: string;
  source_version: string;
};

function parseCSV(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"') {
      if (quoted && input[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some(v => v.trim())) rows.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(v => v.trim())) rows.push(row);
  return rows;
}

export default function CatalogImportPage() {
  const router = useRouter();
  const db = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [facility, setFacility] = useState("");
  const [role, setRole] = useState("");

  async function readFile(file?: File) {
    setError(""); setNotice(""); setRows([]);
    if (!file) return;
    setFileName(file.name);
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Format yang diterima saat ini CSV. Dari Excel pilih Save As → CSV UTF-8 (Comma delimited).");
      return;
    }
    const parsed = parseCSV(await file.text());
    if (parsed.length < 2) { setError("File tidak memiliki baris data."); return; }
    const headers = parsed[0].map(v => v.trim().replace(/^\uFEFF/, "").toLowerCase());
    const required = ["source_item_code", "raw_item_name"];
    const missing = required.filter(x => !headers.includes(x));
    if (missing.length) { setError("Kolom wajib tidak ditemukan: " + missing.join(", ")); return; }
    const get = (cells: string[], key: string) => {
      const index = headers.indexOf(key);
      return index < 0 ? "" : (cells[index] || "").trim();
    };
    const result = parsed.slice(1).map(cells => ({
      source_item_code: get(cells, "source_item_code"),
      raw_item_name: get(cells, "raw_item_name"),
      normalized_item_name: get(cells, "normalized_item_name") || null,
      proposed_inventory_category: get(cells, "proposed_inventory_category") || "belum_diklasifikasi",
      proposed_therapeutic_class: get(cells, "proposed_therapeutic_class") || null,
      proposed_therapeutic_subclass: get(cells, "proposed_therapeutic_subclass") || null,
      ingredient_text: get(cells, "ingredient_text") || null,
      fornas_status: get(cells, "fornas_status") || "belum_diverifikasi",
      review_status: "pending",
      source_workbook: get(cells, "source_workbook") || file.name,
      source_version: get(cells, "source_version") || "Import CSV"
    })).filter(r => r.source_item_code && r.raw_item_name);
    const seen = new Set<string>();
    const duplicates = result.filter(r => {
      if (seen.has(r.source_item_code)) return true;
      seen.add(r.source_item_code); return false;
    });
    if (duplicates.length) { setError("Ditemukan kode item duplikat di dalam file: " + duplicates.slice(0, 5).map(x => x.source_item_code).join(", ")); return; }
    const invalid = result.filter(r => !["obat", "bmhp", "alkes", "reagen", "lainnya", "belum_diklasifikasi"].includes(r.proposed_inventory_category));
    if (invalid.length) { setError("Ada kategori yang tidak dikenali. Periksa kolom proposed_inventory_category."); return; }
    setRows(result);
  }

  async function importRows() {
    setBusy(true); setError(""); setNotice("");
    const { data: { user } } = await db.auth.getUser();
    if (!user) { setError("Sesi login berakhir. Silakan login ulang."); setBusy(false); return; }
    const { data: profile, error: profileError } = await db.from("profiles").select("facility_id,role,active").eq("id", user.id).single();
    if (profileError || !profile?.active || !profile.facility_id || !["admin", "apoteker"].includes(profile.role)) {
      setError("Akun tidak memiliki akses impor master. Gunakan akun petugas berwenang."); setBusy(false); return;
    }
    setFacility(profile.facility_id); setRole(profile.role);
    const payload = rows.map(r => ({ ...r, facility_id: profile.facility_id, review_status: "pending", reviewer_id: null, reviewed_at: null, linked_inventory_item_id: null }));
    const { error: saveError } = await db.from("catalog_staging").upsert(payload, { onConflict: "facility_id,source_item_code", ignoreDuplicates: true });
    if (saveError) { setError("Impor belum berhasil: " + saveError.message); setBusy(false); return; }
    const { count, error: countError } = await db.from("catalog_staging").select("id", { count: "exact", head: true }).eq("facility_id", profile.facility_id);
    if (countError) setNotice(rows.length + " baris dikirim ke antrean review. Verifikasi jumlah melalui menu Review Master Obat.");
    else setNotice("Import selesai. Total antrean master fasilitas saat ini: " + (count ?? "—") + " item. Data tetap berstatus pending; stok tidak berubah.");
    setRows([]); setBusy(false);
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900">
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div><div className="text-xs font-bold tracking-[.2em] text-emerald-700">SENAPHARM / MASTER DATA</div><h1 className="mt-2 text-3xl font-bold">Import Kandidat Master</h1><p className="mt-1 text-sm text-slate-500">Masukkan data Excel lama ke antrean review tanpa mengubah saldo persediaan.</p></div>
        <button onClick={() => router.push("/dashboard")} className="inline-flex items-center gap-2 rounded-xl border bg-white px-4 py-2 text-sm font-semibold"><ArrowLeft size={16}/> Dashboard</button>
      </header>
      <section className="rounded-2xl border bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><FileSpreadsheet size={22}/></span><div><h2 className="font-semibold">1. Pilih file CSV staging</h2><p className="text-sm text-slate-500">Gunakan SENAPHARM_IMPORT_STAGING_242.csv yang sudah disiapkan.</p></div></div>
        <label className="mt-5 flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center hover:border-emerald-500">
          <Upload size={26} className="text-emerald-700"/><b>{fileName || "Pilih file CSV"}</b><span className="text-xs text-slate-500">CSV UTF-8 · kode item dan nama barang wajib tersedia</span>
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={e => void readFile(e.target.files?.[0])}/>
        </label>
        {error && <div className="mt-4 flex gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800"><AlertTriangle size={18}/>{error}</div>}
        {notice && <div className="mt-4 flex gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={18}/>{notice}</div>}
      </section>
      <section className="rounded-2xl border bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3"><span className="rounded-xl bg-blue-50 p-3 text-blue-700"><Database size={22}/></span><div><h2 className="font-semibold">2. Periksa sebelum impor</h2><p className="text-sm text-slate-500">Data akan masuk ke catalog_staging, bukan inventory_items.</p></div></div>
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-4"><div className="text-xs text-slate-500">Baris siap</div><div className="text-2xl font-bold">{rows.length}</div></div>
          <div className="rounded-xl bg-slate-50 p-4"><div className="text-xs text-slate-500">Status awal</div><div className="text-lg font-bold">Pending</div></div>
          <div className="rounded-xl bg-slate-50 p-4"><div className="text-xs text-slate-500">Saldo stok</div><div className="text-lg font-bold">Tidak berubah</div></div>
          <div className="rounded-xl bg-slate-50 p-4"><div className="text-xs text-slate-500">Perangkat</div><div className="text-lg font-bold">Web</div></div>
        </div>
        {rows.length > 0 && <div className="mt-5 overflow-x-auto rounded-xl border"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr><th className="p-3">Kode</th><th className="p-3">Nama dari Excel</th><th className="p-3">Kategori usulan</th><th className="p-3">Status</th></tr></thead><tbody>{rows.slice(0, 12).map((r, i) => <tr key={r.source_item_code} className="border-t"><td className="p-3 font-mono text-xs">{r.source_item_code}</td><td className="p-3">{r.raw_item_name}</td><td className="p-3">{r.proposed_inventory_category}</td><td className="p-3">Pending</td></tr>)}</tbody></table>{rows.length > 12 && <div className="p-3 text-center text-xs text-slate-500">Menampilkan 12 dari {rows.length} item.</div>}</div>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="max-w-xl text-xs text-slate-500"><ShieldCheck size={14} className="mr-1 inline"/> Impor hanya menyiapkan antrean verifikasi. Persetujuan master dilakukan petugas berwenang; saldo awal hanya berasal dari SO yang disahkan.</p><button disabled={!rows.length || busy} onClick={() => void importRows()} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-40">{busy ? <><LoaderCircle className="animate-spin" size={16}/> Mengimpor...</> : <><Upload size={16}/> Import {rows.length} item ke staging</>}</button></div>
      </section>
    </div>
  </main>;
}
