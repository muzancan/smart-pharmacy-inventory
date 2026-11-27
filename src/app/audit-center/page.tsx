"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import ThemeToggle from "@/components/ThemeToggle";
import { ArrowLeft, ShieldCheck, RefreshCw, Download, FileText, Package, ClipboardCheck, AlertTriangle, Search, ExternalLink } from "lucide-react";
import "./audit-center.css";

type Tx = { id:string; transaction_date:string; transaction_type:string; quantity_delta:number|string; unit:string; source_type:string; source_id:string; notes:string|null; created_at:string; item_id:string; batch_id:string; location_id:string; created_by:string };
type Item = { id:string; item_name:string; item_code:string|null };
type Batch = { id:string; batch_number:string; expiry_date:string|null };
type Location = { id:string; name:string };
const db=createClient();
const fmt=(n:number)=>n.toLocaleString("id-ID",{maximumFractionDigits:3});
const dateFmt=(s:string)=>new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Jakarta"}).format(new Date(s));
export default function AuditCenterPage(){
 const router=useRouter();
 const [busy,setBusy]=useState(true),[error,setError]=useState(""),[facility,setFacility]=useState(""),[txs,setTxs]=useState<Tx[]>([]),[items,setItems]=useState<Item[]>([]),[batches,setBatches]=useState<Batch[]>([]),[locations,setLocations]=useState<Location[]>([]),[docs,setDocs]=useState<any[]>([]),[sessions,setSessions]=useState<any[]>([]),[auditEvents,setAuditEvents]=useState<any[]>([]),[query,setQuery]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState("");
 const load=useCallback(async()=>{
  setBusy(true);setError("");
  try{
   const {data:{user},error:authError}=await db.auth.getUser(); if(authError||!user) {router.replace("/");return;}
   const {data:profile,error:profileError}=await db.from("profiles").select("facility_id").eq("id",user.id).eq("active",true).single();
   if(profileError||!profile?.facility_id) throw new Error("Profil fasilitas aktif tidak ditemukan.");
   setFacility(profile.facility_id);
   const [t,i,b,l,d,s,a]=await Promise.all([
    db.from("inventory_transactions").select("id,transaction_date,transaction_type,quantity_delta,unit,source_type,source_id,notes,created_at,item_id,batch_id,location_id,created_by").eq("facility_id",profile.facility_id).order("transaction_date",{ascending:false}).limit(1000),
    db.from("inventory_items").select("id,item_name,item_code").eq("facility_id",profile.facility_id),
    db.from("inventory_batches").select("id,batch_number,expiry_date").eq("facility_id",profile.facility_id),
    db.from("stock_locations").select("id,name").eq("facility_id",profile.facility_id),
    db.from("receipt_documents").select("id,document_number,document_date,source_name,source_document,storage_path,status,created_at,verified_at,posted_at").eq("facility_id",profile.facility_id).order("created_at",{ascending:false}).limit(500),
    db.from("stock_opname_sessions").select("id,opname_number,opname_date,status,notes,created_at,posted_at").eq("facility_id",profile.facility_id).order("opname_date",{ascending:false}).limit(200)
   ]);
   for(const x of [t,i,b,l,d,s]) if(x.error) throw x.error;
   setTxs(t.data||[]);setItems(i.data||[]);setBatches(b.data||[]);setLocations(l.data||[]);setDocs(d.data||[]);setSessions(s.data||[]);
  }catch(e:any){setError(e?.message||"Gagal memuat data audit.");}
  finally{setBusy(false);}
 },[router]);
 useEffect(()=>{void load()},[load]);
 const itemMap=useMemo(()=>new Map(items.map(x=>[x.id,x])),[items]),batchMap=useMemo(()=>new Map(batches.map(x=>[x.id,x])),[batches]),locMap=useMemo(()=>new Map(locations.map(x=>[x.id,x])),[locations]);
 const filtered=useMemo(()=>txs.filter(x=>{const d=x.transaction_date.slice(0,10);const q=query.toLowerCase();const name=itemMap.get(x.item_id)?.item_name||"";return (!from||d>=from)&&(!to||d<=to)&&(!q||name.toLowerCase().includes(q)||x.transaction_type.includes(q)||x.source_id.toLowerCase().includes(q));}),[txs,from,to,query,itemMap]);
 const postedDocs=docs.filter(x=>x.posted_at).length,missingDocs=docs.filter(x=>!x.storage_path).length,postedOpname=sessions.filter(x=>x.status==="posted").length,draftOpname=sessions.filter(x=>x.status==="draft").length;
 const exportCsv=()=>{const rows=[["Tanggal","Jenis transaksi","Kode item","Nama item","Batch","ED","Lokasi","Jumlah (+/-)","Satuan","Sumber","ID sumber","Catatan","ID transaksi"],...filtered.map(x=>[x.transaction_date,x.transaction_type,itemMap.get(x.item_id)?.item_code||"",itemMap.get(x.item_id)?.item_name||"",batchMap.get(x.batch_id)?.batch_number||"",batchMap.get(x.batch_id)?.expiry_date||"",locMap.get(x.location_id)?.name||"",String(x.quantity_delta),x.unit,x.source_type,x.source_id,x.notes||"",x.id])];const csv="\uFEFF"+rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(";")).join("\r\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="SENAPHARM_mutasi_persediaan_audit.csv";a.click();URL.revokeObjectURL(url);};
 return <main className="audit-page"><header className="audit-top"><button onClick={()=>router.push("/dashboard")}><ArrowLeft size={17}/> Dashboard</button><div><ThemeToggle/></div></header><section className="audit-wrap">
 <div className="audit-heading"><div><span className="audit-kicker"><ShieldCheck size={15}/> SENAPHARM · PENGENDALIAN INTERNAL</span><h1>Pusat Audit & Pengawasan</h1><p>Penelusuran transaksi persediaan, dokumen sumber, dan hasil stok opname.</p></div><button className="audit-refresh" onClick={()=>void load()} disabled={busy}><RefreshCw size={15}/> Perbarui data</button></div>
 <div className="audit-disclaimer"><AlertTriangle size={17}/><span>Panel ini menyajikan data yang tersedia pada database. Status kelengkapan bukan opini audit dan tidak menggantikan verifikasi dokumen fisik maupun pemeriksaan persediaan.</span></div>
 {error&&<div className="audit-error">{error}</div>}
 <div className="audit-stats"><article><span>Transaksi tercatat</span><b>{busy?"—":fmt(txs.length)}</b><small>Data yang berhasil dimuat · maks. 1.000</small></article><article><span>Dokumen penerimaan</span><b>{busy?"—":fmt(docs.length)}</b><small>{postedDocs} sudah diposting</small></article><article><span>Dokumen tanpa lampiran</span><b>{busy?"—":fmt(missingDocs)}</b><small>Perlu pemeriksaan kelengkapan</small></article><article><span>Peristiwa audit</span><b>{busy?"—":fmt(auditEvents.length)}</b><small>Log permanen · maks. 500 terbaru</small></article></div>
 <div className="audit-grid"><section className="audit-panel"><div className="audit-panel-title"><div><FileText/><h2>Jejak transaksi persediaan</h2></div><span>{filtered.length} baris</span></div><div className="audit-filters"><label><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cari nama item, jenis, ID sumber"/></label><input aria-label="Dari tanggal" type="date" value={from} onChange={e=>setFrom(e.target.value)}/><input aria-label="Sampai tanggal" type="date" value={to} onChange={e=>setTo(e.target.value)}/><button onClick={exportCsv} disabled={!filtered.length}><Download size={15}/> Ekspor CSV</button></div>
 <div className="audit-table-wrap"><table><thead><tr><th>Tanggal</th><th>Item</th><th>Jenis</th><th>Batch / ED</th><th>Lokasi</th><th>Qty</th><th>ID sumber</th></tr></thead><tbody>{filtered.slice(0,250).map(x=>{const it=itemMap.get(x.item_id),ba=batchMap.get(x.batch_id);return <tr key={x.id}><td>{dateFmt(x.transaction_date)}</td><td><b>{it?.item_name||"Item tidak ditemukan"}</b><small>{it?.item_code||"Tanpa kode"}</small></td><td><span className="audit-type">{x.transaction_type}</span></td><td>{ba?.batch_number||"—"}<small>{ba?.expiry_date||"ED tidak tercatat"}</small></td><td>{locMap.get(x.location_id)?.name||"—"}</td><td className={Number(x.quantity_delta)<0?"negative":"positive"}>{Number(x.quantity_delta)>0?"+":""}{fmt(Number(x.quantity_delta))} {x.unit}</td><td><code>{x.source_id.slice(0,8)}…</code></td></tr>})}{!busy&&!filtered.length&&<tr><td colSpan={7} className="audit-empty">Tidak ada transaksi sesuai filter.</td></tr>}</tbody></table></div>{filtered.length>250&&<p className="audit-note">Tampilan dibatasi 250 baris. Ekspor CSV memuat seluruh hasil filter yang berhasil dimuat.</p>}</section>
 <aside className="audit-side"><section className="audit-panel"><div className="audit-panel-title"><div><ClipboardCheck/><h2>Kontrol dokumen</h2></div></div><div className="audit-check"><span>Dokumen penerimaan sudah diposting</span><b>{postedDocs}/{docs.length}</b></div><div className="audit-check"><span>Dokumen tanpa file lampiran</span><b>{missingDocs}</b></div><div className="audit-check"><span>Stok opname draft</span><b>{draftOpname}</b></div><p className="audit-note">Dokumen penerimaan dan hasil opname perlu diperiksa terhadap bukti asli, tanda tangan, serta berita acara yang berlaku.</p><button className="audit-link" onClick={()=>router.push("/receipts")}>Buka penerimaan <ExternalLink size={14}/></button><button className="audit-link" onClick={()=>router.push("/stock-opname")}>Buka stok opname <ExternalLink size={14}/></button></section>
 <section className="audit-panel"><div className="audit-panel-title"><div><ShieldCheck/><h2>Audit trail permanen</h2></div><span>{auditEvents.length} event</span></div><p className="audit-note">Log otomatis dari perubahan transaksi persediaan, dokumen penerimaan, dan sesi stok opname. Pengguna aplikasi hanya dapat membaca; perubahan/penghapusan log ditolak oleh database.</p><div className="audit-event-list">{auditEvents.slice(0,15).map(ev=><div className="audit-event" key={ev.id}><span className="audit-event-dot"/><div><b>{ev.action} · {ev.table_name}</b><small>{dateFmt(ev.occurred_at)} · {ev.actor_id?ev.actor_id.slice(0,8)+"…":"aktor sistem/tidak tersedia"}</small><small>Record: {ev.record_id.slice(0,8)}… {ev.changed_columns?.length? "· Kolom: "+ev.changed_columns.join(", "):""}</small></div></div>)}{!busy&&!auditEvents.length&&<p className="audit-note">Belum ada peristiwa audit. Log akan terisi otomatis ketika transaksi atau dokumen mulai dibuat/diubah.</p>}</div></section><section className="audit-panel"><div className="audit-panel-title"><div><Package/><h2>Lingkup data</h2></div></div><p className="audit-note">Fasilitas aktif: <b>UPTD Puskesmas Senayang</b></p><p className="audit-note">Data ditarik berdasarkan facility_id profil pengguna. Daftar transaksi ditampilkan terbaru lebih dahulu.</p><p className="audit-note">Audit trail perubahan sebelum/sesudah belum tersedia pada skema saat ini; panel ini menampilkan ledger transaksi yang sudah tersimpan.</p></section></aside></div>
 <footer className="audit-footer">SENAPHARM · PUSAT AUDIT DAN PENGAWASAN <span>Read-only overview · {facility? "Facility scoped":"Memuat fasilitas"}</span></footer>
 </section></main>;
}
