"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ClipboardList, Search, ShieldCheck, X, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type CatalogRow = {
  id: string; source_item_code: string; raw_item_name: string; normalized_item_name: string | null;
  proposed_inventory_category: string; proposed_therapeutic_class: string | null;
  proposed_therapeutic_subclass: string | null; ingredient_text: string | null; generic_name: string | null;
  strength: string | null; dosage_form: string | null; route_of_administration: string | null;
  proposed_base_unit: string | null; linked_inventory_item_id: string | null;
  fornas_status: string; review_status: string; review_notes: string | null;
};
const categories = ["obat", "bmhp", "alkes", "reagen", "lainnya", "belum_diklasifikasi"];
const fornasStatuses = ["belum_diverifikasi", "sesuai", "tidak_tercantum", "perlu_klarifikasi", "bukan_objek_fornas"];
const reviewStatuses = ["pending", "in_review", "approved", "needs_correction", "not_a_drug"];
const fieldClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100";
const labelClass = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500";

export default function CatalogReviewPage() {
  const router = useRouter();
  const db = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [facilityId, setFacilityId] = useState("");
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("semua");
  const [categoryFilter, setCategoryFilter] = useState("semua");
  const [fornasFilter, setFornasFilter] = useState("semua");
  const [sortOrder, setSortOrder] = useState("name");
  const [selected, setSelected] = useState<CatalogRow | null>(null);
  const [draft, setDraft] = useState<Partial<CatalogRow>>({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const { data: { user } } = await db.auth.getUser();
    if (!user) { router.replace("/"); return; }
    const { data: profile, error: profileError } = await db.from("profiles")
      .select("facility_id,role,active").eq("id", user.id).single();
    if (profileError || !profile?.active || !profile.facility_id) {
      setError("Profil fasilitas tidak aktif atau tidak ditemukan."); setLoading(false); return;
    }
    setFacilityId(profile.facility_id); setRole(profile.role);
    const { data, error: queryError } = await db.from("catalog_staging")
      .select("id,source_item_code,raw_item_name,normalized_item_name,proposed_inventory_category,proposed_therapeutic_class,proposed_therapeutic_subclass,ingredient_text,generic_name,strength,dosage_form,route_of_administration,proposed_base_unit,linked_inventory_item_id,fornas_status,review_status,review_notes")
      .eq("facility_id", profile.facility_id).order("raw_item_name");
    if (queryError) setError(queryError.message); else setRows((data ?? []) as CatalogRow[]);
    setLoading(false);
  }, [db, router]);

  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  const canReview = ["admin", "apoteker"].includes(role);
  const filtered = rows.filter(row => (statusFilter === "semua" || row.review_status === statusFilter) && (categoryFilter === "semua" || row.proposed_inventory_category === categoryFilter) && (fornasFilter === "semua" || row.fornas_status === fornasFilter) && [row.source_item_code, row.raw_item_name, row.normalized_item_name ?? "", row.generic_name ?? "", row.ingredient_text ?? "", row.proposed_therapeutic_class ?? ""].join(" ").toLowerCase().includes(query.toLowerCase())).sort((a,b) => sortOrder === "name" ? (a.normalized_item_name || a.raw_item_name).localeCompare(b.normalized_item_name || b.raw_item_name, "id") : sortOrder === "pending" ? Number(a.review_status !== "pending") - Number(b.review_status !== "pending") || a.raw_item_name.localeCompare(b.raw_item_name, "id") : a.source_item_code.localeCompare(b.source_item_code, "id"));
  const counts = { total: rows.length, pending: rows.filter(r => r.review_status === "pending").length, approved: rows.filter(r => r.review_status === "approved").length, correction: rows.filter(r => r.review_status === "needs_correction").length };

  function openReview(row: CatalogRow) { setSelected(row); setDraft({ ...row, review_status: row.review_status === "pending" ? "in_review" : row.review_status }); setNotice(""); setError(""); }
  async function suggestWithAI() {
    if (!selected || aiBusy) return;
    setAiBusy(true); setError("");
    try {
      const response = await fetch("/api/master-item/suggest", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_name: draft.normalized_item_name || selected.raw_item_name, item_type: draft.proposed_inventory_category === "bmhp" ? "bmhp" : "obat" })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Saran AI tidak tersedia.");
      setDraft(v => ({
        ...v,
        generic_name: v.generic_name || data.generic_name || "",
        ingredient_text: v.ingredient_text || data.ingredient_text || "",
        strength: v.strength || data.strength || "",
        dosage_form: v.dosage_form || data.dosage_form || "",
        route_of_administration: v.route_of_administration || data.route_of_administration || "",
        proposed_inventory_category: v.proposed_inventory_category === "belum_diklasifikasi" ? (data.proposed_inventory_category || v.proposed_inventory_category) : v.proposed_inventory_category,
        review_notes: [v.review_notes, "Saran AI dibuat sebagai draf; wajib dicocokkan dengan label/kemasan."].filter(Boolean).join(" ")
      }));
      setNotice("Saran AI dimasukkan sebagai draf. Periksa kemasan dan koreksi sebelum menyetujui.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal meminta saran AI.");
    } finally { setAiBusy(false); }
  }

  async function saveReview(nextStatus?: string) {
    if (!selected || !facilityId || !canReview || saving) return;
    const status = nextStatus ?? String(draft.review_status ?? selected.review_status);
    if (status === "approved" && (!draft.normalized_item_name?.trim() || !draft.proposed_inventory_category || !["obat","bmhp"].includes(String(draft.proposed_inventory_category)) || !draft.proposed_base_unit?.trim())) {
      setError("Sebelum disetujui, lengkapi nama standar, kategori Obat/BMHP, dan satuan dasar inventaris."); return;
    }
    if (status === "approved" && draft.proposed_inventory_category === "obat" && (!draft.generic_name?.trim() || !draft.ingredient_text?.trim() || !draft.strength?.trim() || !draft.dosage_form?.trim() || !draft.route_of_administration?.trim())) {
      setError("Untuk obat, lengkapi nama generik, bahan aktif/komposisi, kekuatan, bentuk sediaan, dan rute pemberian sebelum disetujui."); return;
    }
    if (status === "approved" && ["belum_diverifikasi", "perlu_klarifikasi"].includes(String(draft.fornas_status))) {
      setError("Status Fornas masih belum diverifikasi atau perlu klarifikasi. Verifikasi terlebih dahulu sebelum menyetujui item."); return;
    }
    setSaving(true); setError("");
    const { data: { user } } = await db.auth.getUser();
    const payload = {
      normalized_item_name: draft.normalized_item_name?.trim() || null,
      proposed_inventory_category: draft.proposed_inventory_category,
      proposed_therapeutic_class: draft.proposed_therapeutic_class?.trim() || null,
      proposed_therapeutic_subclass: draft.proposed_therapeutic_subclass?.trim() || null,
      ingredient_text: draft.ingredient_text?.trim() || null,
      generic_name: draft.generic_name?.trim() || null,
      strength: draft.strength?.trim() || null,
      dosage_form: draft.dosage_form?.trim() || null,
      route_of_administration: draft.route_of_administration?.trim() || null,
      proposed_base_unit: draft.proposed_base_unit?.trim() || null,
      fornas_status: draft.fornas_status,
      review_status: status,
      review_notes: draft.review_notes?.trim() || null,
      reviewer_id: user?.id ?? null,
      reviewed_at: new Date().toISOString()
    };
    const { error: updateError } = await db.from("catalog_staging").update(payload)
      .eq("id", selected.id).eq("facility_id", facilityId);
    if (updateError) setError(updateError.message);
    else { setNotice(status === "approved" ? "Item disetujui dan berhasil disinkronkan ke Master Inventaris. Saldo stok tidak berubah." : "Review tersimpan."); setSelected(null); await load(); }
    setSaving(false);
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-800 md:px-8">
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <button onClick={() => router.push("/dashboard")} className="mb-3 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft size={16}/> Kembali ke Dashboard</button>
          <div className="flex items-center gap-2 text-xs font-semibold tracking-[.16em] text-emerald-700"><ShieldCheck size={15}/> SENAPHARM · KATALOG FARMASI</div>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Review Master Obat</h1>
          <p className="mt-1 text-sm text-slate-500">Verifikasi identitas item, kelas terapi, dan status Fornas sebelum masuk ke master inventaris.</p>
        </div>
        <button onClick={() => void load()} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium hover:bg-slate-100">Muat ulang</button>
      </header>

      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[["TOTAL ITEM", counts.total, "semua"],["MENUNGGU REVIEW",counts.pending,"pending"],["DISETUJUI",counts.approved,"approved"],["PERLU KOREKSI",counts.correction,"needs_correction"]].map(([label,value,status])=><button type="button" key={label} onClick={()=>setStatusFilter(String(status))} className={`rounded-2xl border bg-white p-4 text-left transition hover:border-emerald-300 hover:shadow-sm ${statusFilter===status?"border-emerald-400 ring-2 ring-emerald-100":"border-slate-200"}`}><div className="text-xs font-semibold tracking-wide text-slate-500">{label}</div><div className="mt-2 text-3xl font-semibold tabular-nums">{value}</div></button>)}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3"><div className="mb-2 flex items-center justify-between text-xs text-slate-500"><span>Progress persetujuan katalog</span><strong className="text-slate-700">{counts.total ? Math.round(counts.approved/counts.total*100) : 0}%</strong></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600 transition-all" style={{width:`${counts.total ? counts.approved/counts.total*100 : 0}%`}} /></div><p className="mt-2 text-xs text-slate-400">{counts.approved} dari {counts.total} item disetujui · persetujuan tetap dilakukan manual</p></div>
      </section>

      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 md:flex-row">
          <div className="relative flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17}/><input className={fieldClass+" pl-10"} placeholder="Cari nama obat, kode, bahan aktif..." value={query} onChange={e=>setQuery(e.target.value)}/></div>
          <div className="grid grid-cols-2 gap-2 md:w-[520px] md:grid-cols-4"><select aria-label="Filter status review" className={fieldClass} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="semua">Semua status</option>{reviewStatuses.map(s=><option key={s} value={s}>{s.replaceAll("_"," ")}</option>)}</select><select aria-label="Filter kategori" className={fieldClass} value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="semua">Semua kategori</option>{categories.map(s=><option key={s} value={s}>{s.replaceAll("_"," ")}</option>)}</select><select aria-label="Filter Fornas" className={fieldClass} value={fornasFilter} onChange={e=>setFornasFilter(e.target.value)}><option value="semua">Semua Fornas</option>{fornasStatuses.map(s=><option key={s} value={s}>{s.replaceAll("_"," ")}</option>)}</select><select aria-label="Urutkan katalog" className={fieldClass} value={sortOrder} onChange={e=>setSortOrder(e.target.value)}><option value="name">Nama A–Z</option><option value="pending">Pending dahulu</option><option value="code">Kode item</option></select></div>
        </div>
        {loading ? <div className="p-12 text-center text-sm text-slate-500">Memuat katalog...</div> : filtered.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Kode / Nama item</th><th className="px-4 py-3">Kategori</th><th className="px-4 py-3">Kelas terapi</th><th className="px-4 py-3">Fornas</th><th className="px-4 py-3">Status review</th><th className="px-4 py-3"></th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.map(row=><tr key={row.id} className="hover:bg-slate-50"><td className="px-4 py-3"><div className="font-semibold text-slate-800">{row.normalized_item_name || row.raw_item_name}</div><div className="mt-1 text-xs text-slate-400">{row.source_item_code}</div></td><td className="px-4 py-3">{row.proposed_inventory_category.replaceAll("_"," ")}</td><td className="px-4 py-3">{row.proposed_therapeutic_class || "—"}</td><td className="px-4 py-3">{row.fornas_status.replaceAll("_"," ")}</td><td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{row.review_status.replaceAll("_"," ")}</span>{row.linked_inventory_item_id && <div className="mt-1 text-[11px] font-medium text-emerald-700">Tersinkron ke inventaris</div>}</td><td className="px-4 py-3 text-right"><button onClick={()=>openReview(row)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:border-emerald-400 hover:text-emerald-700">Review</button></td></tr>)}</tbody></table></div> : <div className="p-12 text-center"><ClipboardList className="mx-auto text-slate-300" size={32}/><p className="mt-3 font-medium">Belum ada item staging</p><p className="mt-1 text-sm text-slate-500">Data akan tampil setelah file master obat diimpor ke catalog_staging.</p></div>}
        <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-400">Menampilkan {filtered.length} dari {rows.length} item · Fasilitas aktif dibatasi melalui RLS Supabase</div>
      </section>
      {!canReview && <p className="text-sm text-amber-700">Akun Anda hanya dapat melihat katalog. Review memerlukan role admin atau apoteker.</p>}
    </div>

    {selected && <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-3 py-8 md:p-8" role="dialog" aria-modal="true" aria-label="Review item katalog">
      <section className="my-auto w-full max-w-4xl rounded-2xl bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-100 p-5"><div><div className="text-xs font-semibold tracking-widest text-emerald-700">VERIFIKASI KATALOG</div><h2 className="mt-1 text-xl font-semibold">{selected.raw_item_name}</h2><p className="text-xs text-slate-400">Kode sumber: {selected.source_item_code}</p></div><button onClick={()=>setSelected(null)} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Tutup"><X/></button></header>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3"><p className="text-xs text-slate-500">AI hanya memberi usulan. Verifikasi akhir tetap dilakukan petugas berwenang.</p><button onClick={()=>void suggestWithAI()} disabled={aiBusy} className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-800 disabled:opacity-50"><Sparkles size={15}/>{aiBusy ? "Menganalisis..." : "Bantu identifikasi dengan AI"}</button></div><div className="grid gap-4 p-5 md:grid-cols-2">
          <label><span className={labelClass}>Nama item normalisasi</span><input className={fieldClass} value={draft.normalized_item_name??""} onChange={e=>setDraft(v=>({...v,normalized_item_name:e.target.value}))}/></label>
          <label><span className={labelClass}>Kategori</span><select className={fieldClass} value={draft.proposed_inventory_category??"belum_diklasifikasi"} onChange={e=>setDraft(v=>({...v,proposed_inventory_category:e.target.value}))}>{categories.map(v=><option key={v} value={v}>{v.replaceAll("_"," ")}</option>)}</select></label>
          <label><span className={labelClass}>Nama generik</span><input className={fieldClass} value={draft.generic_name??""} onChange={e=>setDraft(v=>({...v,generic_name:e.target.value}))}/></label>
          <label><span className={labelClass}>Bahan aktif / komposisi</span><input className={fieldClass} value={draft.ingredient_text??""} onChange={e=>setDraft(v=>({...v,ingredient_text:e.target.value}))}/></label>
          <label><span className={labelClass}>Kekuatan</span><input className={fieldClass} placeholder="Contoh: 500 mg" value={draft.strength??""} onChange={e=>setDraft(v=>({...v,strength:e.target.value}))}/></label>
          <label><span className={labelClass}>Bentuk sediaan</span><input className={fieldClass} placeholder="Contoh: tablet" value={draft.dosage_form??""} onChange={e=>setDraft(v=>({...v,dosage_form:e.target.value}))}/></label>
          <label><span className={labelClass}>Satuan dasar inventaris *</span><input className={fieldClass} placeholder="Contoh: tablet, kapsul, botol, vial, pcs, mL" value={draft.proposed_base_unit??""} onChange={e=>setDraft(v=>({...v,proposed_base_unit:e.target.value}))}/></label>
          <label><span className={labelClass}>Rute pemberian</span><input className={fieldClass} placeholder="Contoh: oral" value={draft.route_of_administration??""} onChange={e=>setDraft(v=>({...v,route_of_administration:e.target.value}))}/></label>
          <label><span className={labelClass}>Kelas terapi</span><input className={fieldClass} value={draft.proposed_therapeutic_class??""} onChange={e=>setDraft(v=>({...v,proposed_therapeutic_class:e.target.value}))}/></label>
          <label><span className={labelClass}>Subkelas terapi</span><input className={fieldClass} value={draft.proposed_therapeutic_subclass??""} onChange={e=>setDraft(v=>({...v,proposed_therapeutic_subclass:e.target.value}))}/></label>
          <label><span className={labelClass}>Status Fornas</span><select className={fieldClass} value={draft.fornas_status??"belum_diverifikasi"} onChange={e=>setDraft(v=>({...v,fornas_status:e.target.value}))}>{fornasStatuses.map(v=><option key={v} value={v}>{v.replaceAll("_"," ")}</option>)}</select></label>
          <label><span className={labelClass}>Status review</span><select className={fieldClass} value={draft.review_status??"pending"} onChange={e=>setDraft(v=>({...v,review_status:e.target.value}))}>{reviewStatuses.map(v=><option key={v} value={v}>{v.replaceAll("_"," ")}</option>)}</select></label>
          <label className="md:col-span-2"><span className={labelClass}>Catatan reviewer</span><textarea className={fieldClass} rows={3} value={draft.review_notes??""} onChange={e=>setDraft(v=>({...v,review_notes:e.target.value}))}/></label>
        </div>
        <footer className="flex flex-wrap justify-between gap-2 border-t border-slate-100 p-5">
          <button onClick={()=>void saveReview("needs_correction")} disabled={!canReview||saving} className="rounded-xl border border-amber-300 px-4 py-2.5 text-sm font-semibold text-amber-800 disabled:opacity-50">Perlu koreksi</button>
          <div className="flex gap-2"><button onClick={()=>setSelected(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Batal</button><button onClick={()=>void saveReview()} disabled={!canReview||saving} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving?"Menyimpan...":"Simpan review"}</button><button onClick={()=>void saveReview("approved")} disabled={!canReview||saving} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Check size={16}/> Setujui</button></div>
        </footer>
      </section>
    </div>}
    {error && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-md" role="alertdialog" aria-modal="true" aria-labelledby="catalog-error-title" aria-describedby="catalog-error-description">
      <section className="w-full max-w-md rounded-2xl border border-rose-100 bg-white p-6 shadow-2xl shadow-slate-950/30">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700"><ShieldCheck size={20}/></div>
          <div className="min-w-0 flex-1">
            <h2 id="catalog-error-title" className="text-lg font-semibold text-slate-900">Terjadi kesalahan</h2>
            <p id="catalog-error-description" className="mt-2 break-words text-sm leading-6 text-slate-600">{error}</p>
          </div>
          <button type="button" onClick={()=>setError("")} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Tutup pesan kesalahan"><X size={19}/></button>
        </div>
        <div className="mt-6 flex justify-end"><button type="button" onClick={()=>setError("")} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-700">Mengerti</button></div>
      </section>
    </div>}
  </main>;
}
