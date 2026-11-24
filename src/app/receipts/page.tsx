"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, UploadCloud, FileText, Plus, Search, ScanLine, CheckCircle2, Clock3, ShieldCheck, Package, X, LoaderCircle, Send, Eye, Camera, RefreshCw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import "./receipts.css";

type Location={id:string;name:string};
type Item={id:string;item_name:string;item_code:string|null;dosage_form:string|null;strength:string|null;base_unit:string;item_barcodes?:{barcode_value:string}[]};
type Receipt={id:string;document_number:string;document_date:string;source_name:string|null;status:string;created_at:string;receipt_lines?:{id:string}[]};
type OcrRow={line_number:number;raw:string;name:string;batch:string;expiry:string;quantity:string;unit:string;item_id:string|null};
type Line={id:string;line_number:number;document_item_name:string;document_batch_number:string|null;document_expiry_date:string|null;document_quantity:number;physical_quantity:number|null;unit:string;item_id:string|null;physical_batch_number:string|null;physical_expiry_date:string|null;physical_item_confirmed:boolean;physical_quantity_confirmed:boolean;verification_note:string|null};
const db=createClient();
const today=new Date().toISOString().slice(0,10);
export default function ReceiptsPage(){
 const router=useRouter(),videoRef=useRef<HTMLVideoElement>(null),streamRef=useRef<MediaStream|null>(null);
 const [userId,setUserId]=useState(""),[facility,setFacility]=useState(""),[role,setRole]=useState(""),[locations,setLocations]=useState<Location[]>([]),[items,setItems]=useState<Item[]>([]),[receipts,setReceipts]=useState<Receipt[]>([]),[selected,setSelected]=useState<Receipt|null>(null),[lines,setLines]=useState<Line[]>([]);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[query,setQuery]=useState("");
 const [file,setFile]=useState<File|null>(null),[ocrText,setOcrText]=useState(""),[ocrBusy,setOcrBusy]=useState(false),[ocrRows,setOcrRows]=useState<OcrRow[]>([]),[docNo,setDocNo]=useState(""),[docDate,setDocDate]=useState(today),[source,setSource]=useState("UPTD Balai Pengelola Farmasi dan Alat Kesehatan Kabupaten Lingga"),[location,setLocation]=useState("");
 const [itemId,setItemId]=useState(""),[itemName,setItemName]=useState(""),[batch,setBatch]=useState(""),[expiry,setExpiry]=useState(""),[qty,setQty]=useState(""),[unit,setUnit]=useState("tablet"),[physicalQty,setPhysicalQty]=useState(""),[note,setNote]=useState("");
 const [scanOpen,setScanOpen]=useState(false),[scanError,setScanError]=useState("");
 const canWork=["admin","apoteker","petugas_gudang"].includes(role),canApprove=["admin","apoteker"].includes(role);
 const selectedItem=items.find(x=>x.id===itemId);
 const filteredItems=items.filter(x=>(x.item_name+" "+(x.item_code||"")+" "+(x.item_barcodes||[]).map(b=>b.barcode_value).join(" ")).toLowerCase().includes(itemName.toLowerCase())).slice(0,8);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const {data:{user}}=await db.auth.getUser();if(!user){router.replace("/");return;}setUserId(user.id);
  const {data:p,error:pe}=await db.from("profiles").select("facility_id,role,active").eq("id",user.id).single();
  if(pe||!p?.active){setError("Profil aktif tidak ditemukan. Hubungi administrator.");setLoading(false);return;}
  setFacility(p.facility_id);setRole(p.role);
  const [lr,ir,rr]=await Promise.all([
   db.from("stock_locations").select("id,name").eq("facility_id",p.facility_id).eq("is_active",true).order("name"),
   db.from("inventory_items").select("id,item_name,item_code,dosage_form,strength,base_unit,item_barcodes(barcode_value)").eq("facility_id",p.facility_id).eq("is_active",true).order("item_name"),
   db.from("receipt_documents").select("id,document_number,document_date,source_name,status,created_at,receipt_lines(id)").eq("facility_id",p.facility_id).order("created_at",{ascending:false})
  ]);
  if(lr.error||ir.error||rr.error)setError(lr.error?.message||ir.error?.message||rr.error?.message||"Gagal memuat data.");
  setLocations(lr.data||[]);setItems((ir.data||[]) as Item[]);setReceipts((rr.data||[]) as Receipt[]);
  if(lr.data?.length&&!location)setLocation(lr.data[0].id);
  setLoading(false);
 },[router,location]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>()=>{streamRef.current?.getTracks().forEach(t=>t.stop())},[]);
 function parseOcrRows(text:string):OcrRow[]{const lines=text.split(/\r?\n/).map(x=>x.replace(/\s+/g," ").trim()).filter(Boolean);const out:OcrRow[]=[];for(const raw of lines){if(/^(no\.?|nomor|nama obat|nama barang|jumlah distribusi|sediaan|expired|tanggal|harga|sumber dana)/i.test(raw))continue;const m=raw.match(/^\s*(\d{1,3})[.)]?\s+(.+)$/);if(!m)continue;const rest=m[2];const batchCandidate=(rest.match(/^([^ ]+)/)||[])[1]||"";const dates=[...rest.matchAll(/\b(\d{4}[-/]\d{2}[-/]\d{2}|\d{4}[-/]\d{2}|\d{2}[-/]\d{4}|\d{2}[-/]\d{2}[-/]\d{4})\b/g)].map(x=>x[1]);const qtys=[...rest.matchAll(/\b\d[\d.,]*\b/g)].map(x=>x[0]);const expiryRaw=dates[0]||"";let expiry="";if(/^\d{4}-\d{2}-\d{2}$/.test(expiryRaw))expiry=expiryRaw;else if(/^\d{4}[-/]\d{2}$/.test(expiryRaw))expiry=expiryRaw.replace("/","-")+"-01";else if(/^\d{2}[-/]\d{4}$/.test(expiryRaw)){const [mm,yy]=expiryRaw.split(/[-/]/);expiry=yy+"-"+mm.padStart(2,"0")+"-01";}else if(/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(expiryRaw)){const [dd,mm,yy]=expiryRaw.split(/[-/]/);expiry=yy+"-"+mm.padStart(2,"0")+"-"+dd.padStart(2,"0");}const cleaned=rest.replace(/^\S+\s+/,"").replace(/\b\d{4}[-/]\d{2}[-/]\d{2}\b/g,"").replace(/\b\d{4}[-/]\d{2}\b/g,"").replace(/\b\d{2}[-/]\d{4}\b/g,"").replace(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/g,"").replace(/\b\d[\d.,]*\b/g," ").replace(/\s+/g," ").trim();const qty="";if(cleaned.length<3)continue;out.push({line_number:out.length+1,raw,name:cleaned,batch:batchCandidate,expiry,quantity:qty,unit:"",item_id:null});}return out;}
 async function runOcr(){if(!file||!file.type.startsWith("image/")){setError("OCR saat ini tersedia untuk foto JPG, PNG, atau WebP. PDF tetap dapat diarsipkan dan diperiksa manual.");return;}setOcrBusy(true);setError("");try{const {createWorker}=await import("tesseract.js");const worker=await createWorker("eng");const result=await worker.recognize(file);await worker.terminate();setOcrText(result.data.text||"");setOcrRows(parseOcrRows(result.data.text||""));setNotice("OCR selesai. Periksa teks hasil ekstraksi terhadap foto asli; hasil ini belum menjadi rincian stok.");}catch(e){setError("OCR gagal: "+(e instanceof Error?e.message:"Kesalahan pemrosesan"));}finally{setOcrBusy(false);}}
 async function importOcrRows(){if(!selected||!ocrRows.length)return;setSaving(true);setError("");const payload=ocrRows.map(r=>({facility_id:facility,receipt_id:selected.id,line_number:lines.length+r.line_number,item_id:r.item_id,document_item_name:r.name,document_batch_number:r.batch||null,document_expiry_date:r.expiry||null,document_quantity:Number(r.quantity)||0,unit:r.unit||"unit",physical_quantity:null,physical_batch_number:r.batch||null,physical_expiry_date:r.expiry||null,physical_item_confirmed:false,physical_quantity_confirmed:false,verification_note:"Hasil OCR ? wajib dicocokkan dengan SBBK asli dan barang fisik"}));const {data,error:e}=await db.from("receipt_lines").insert(payload).select("*");if(e)setError(e.message);else{setLines(v=>[...v,...(data as Line[])].sort((a,b)=>a.line_number-b.line_number));setOcrRows([]);setOcrText("");setNotice((data?.length||0)+" baris hasil OCR dimasukkan sebagai draft. Cocokkan semua kolom sebelum pengajuan.");}setSaving(false);}
 async function createReceipt(e:React.FormEvent){
  e.preventDefault();if(!file||!docNo.trim()||!location||!facility||!userId)return;
  if(!["application/pdf","image/jpeg","image/png","image/webp"].includes(file.type)){setError("Gunakan PDF, JPG, PNG, atau WebP.");return;}
  if(file.size>15*1024*1024){setError("Ukuran dokumen maksimal 15 MB.");return;}
  setSaving(true);setError("");setNotice("");
  const ext=file.name.split(".").pop()?.toLowerCase()||"bin",storagePath=facility+"/"+crypto.randomUUID()+"."+ext;
  const up=await db.storage.from("sbbk-documents").upload(storagePath,file,{contentType:file.type,upsert:false});
  if(up.error){setError("Dokumen gagal diunggah: "+up.error.message);setSaving(false);return;}
  const ins=await db.from("receipt_documents").insert({facility_id:facility,location_id:location,document_number:docNo.trim(),document_date:docDate,source_name:source.trim()||null,source_document:"SBBK",storage_path:storagePath,original_filename:file.name,mime_type:file.type,ocr_status:ocrText?"needs_review":"pending",ocr_payload:ocrText?{text:ocrText,engine:"tesseract.js",review_required:true}:{},created_by:userId}).select("id").single();
  if(ins.error){await db.storage.from("sbbk-documents").remove([storagePath]);setError(ins.error.message);setSaving(false);return;}
  setNotice("SBBK berhasil diarsipkan. Hasil OCR tetap perlu diperiksa dan dicocokkan dengan dokumen asli.");setFile(null);setOcrText("");setDocNo("");await load();
  const fresh=await db.from("receipt_documents").select("id,document_number,document_date,source_name,status,created_at,receipt_lines(id)").eq("id",ins.data.id).single();
  if(fresh.data){setSelected(fresh.data as Receipt);await loadLines(ins.data.id);}
  setSaving(false);
 }
 async function loadLines(id:string){const {data,error:e}=await db.from("receipt_lines").select("*").eq("receipt_id",id).order("line_number");if(e)setError(e.message);else setLines((data||[]) as Line[]);}
 async function openReceipt(r:Receipt){setSelected(r);setError("");await loadLines(r.id);}
 async function addLine(e:React.FormEvent){
  e.preventDefault();if(!selected||!itemId||!itemName.trim()||!qty||!batch.trim()||!expiry)return;
  setSaving(true);setError("");
  const res=await db.from("receipt_lines").insert({facility_id:facility,receipt_id:selected.id,line_number:lines.length+1,item_id:itemId,document_item_name:itemName,document_batch_number:batch,document_expiry_date:expiry,document_quantity:Number(qty),physical_quantity:physicalQty===""?null:Number(physicalQty),unit,physical_batch_number:batch,physical_expiry_date:expiry,physical_item_confirmed:false,physical_quantity_confirmed:false,verification_note:note||null}).select("*").single();
  if(res.error)setError(res.error.message);else{setLines(v=>[...v,res.data as Line]);setItemId("");setItemName("");setBatch("");setExpiry("");setQty("");setPhysicalQty("");setNote("");setNotice("Barang ditambahkan ke draft penerimaan.");}
  setSaving(false);
 }
 async function updateLine(line:Line,patch:Partial<Line>){const {error:e}=await db.from("receipt_lines").update(patch).eq("id",line.id).eq("receipt_id",selected?.id);if(e)setError(e.message);else await loadLines(selected!.id);}
 async function submitReceipt(){if(!selected||lines.length===0)return;setSaving(true);const {error:e}=await db.from("receipt_documents").update({status:"submitted",submitted_at:new Date().toISOString()}).eq("id",selected.id).in("status",["draft","rejected"]);if(e)setError(e.message);else{setNotice("Penerimaan diajukan untuk verifikasi apoteker.");await load();const r=receipts.find(x=>x.id===selected.id);if(r)setSelected({...r,status:"submitted"});}setSaving(false);}
 async function approveReceipt(){if(!selected)return;setSaving(true);setError("");const {data,error:e}=await db.rpc("approve_and_post_receipt",{p_receipt_id:selected.id});if(e)setError(e.message);else{setNotice("Penerimaan disetujui dan "+(data?.posted_lines??lines.length)+" baris masuk ke kartu stok.");setSelected({...selected,status:"posted"});await load();}setSaving(false);}
 async function startScan(){
  setScanError("");setScanOpen(true);
  try{const Detector=(window as any).BarcodeDetector;if(!Detector)throw new Error("Browser ini belum mendukung pemindai barcode. Gunakan scanner USB atau masukkan kode secara manual.");const detector=new Detector({formats:["ean_13","ean_8","upc_a","upc_e","code_128","code_39","qr_code","data_matrix"]});const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});streamRef.current=stream;if(videoRef.current){videoRef.current.srcObject=stream;await videoRef.current.play();}
   const tick=async()=>{if(!videoRef.current||!streamRef.current)return;try{const codes=await detector.detect(videoRef.current);if(codes.length){const value=codes[0].rawValue;setItemName(value);const match=items.find(i=>i.item_barcodes?.some(b=>b.barcode_value===value));if(match){setItemId(match.id);setItemName(match.item_name);}stopScan();return;}}catch{}requestAnimationFrame(tick);};requestAnimationFrame(tick);
  }catch(e){setScanError(e instanceof Error?e.message:"Kamera tidak dapat diakses.");}
 }
 function stopScan(){streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;setScanOpen(false);}
 const statusLabel=(s:string)=>({draft:"Draft",submitted:"Menunggu verifikasi",approved:"Disetujui",rejected:"Perlu perbaikan",posted:"Sudah diposting"}[s]||s);
 if(loading)return <div className="receipt-loading"><LoaderCircle/> Menyiapkan penerimaan digital...</div>;
 return <main className="receipt-page">
  <header className="receipt-top"><button onClick={()=>router.push("/dashboard")}><ArrowLeft size={17}/> Dashboard</button><span><ShieldCheck size={16}/> SENAPHARM · UPTD Puskesmas Senayang</span></header>
  <section className="receipt-wrap">
   <div className="receipt-heading"><div><div className="receipt-kicker">MANAJEMEN PERSEDIAAN / INBOUND</div><h1>Penerimaan Barang</h1><p>Arsipkan SBBK, periksa barang fisik, dan catat penerimaan ke kartu stok digital.</p></div><div className="receipt-heading-icon"><Package/></div></div>
   {notice&&<div className="receipt-notice"><CheckCircle2/>{notice}<button onClick={()=>setNotice("")}><X/></button></div>}{error&&<div className="receipt-error">{error}</div>}
   <div className="receipt-layout">
    <section className="receipt-card">
     <div className="receipt-card-head"><div><span className="receipt-step">01 · DOKUMEN</span><h2>Upload SBBK</h2><p>Simpan dokumen sumber sebelum memasukkan rincian barang.</p></div><FileText/></div>
     <form onSubmit={createReceipt} className="receipt-form">
      <label>Nomor dokumen SBBK *<input required value={docNo} onChange={e=>setDocNo(e.target.value)} placeholder="968/SBBK-BPFAK/XI/2026"/></label>
      <div className="receipt-grid2"><label>Tanggal dokumen *<input type="date" required value={docDate} onChange={e=>setDocDate(e.target.value)}/></label><label>Lokasi tujuan *<select required value={location} onChange={e=>setLocation(e.target.value)}><option value="">Pilih lokasi</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label></div>
      <label>Sumber / instansi pengirim<input value={source} onChange={e=>setSource(e.target.value)}/></label>
      <label className="receipt-upload"><input type="file" accept=".pdf,image/png,image/jpeg,image/webp" onChange={e=>setFile(e.target.files?.[0]||null)}/><UploadCloud/><b>{file?file.name:"Pilih PDF atau foto SBBK"}</b><span>{file?(file.size/1024/1024).toFixed(2)+" MB · siap diarsipkan":"PDF, JPG, PNG, WebP · maksimal 15 MB"}</span></label>
      <div className="receipt-ocr-actions"><button type="button" className="receipt-secondary" disabled={!file||ocrBusy||!file.type.startsWith("image/")} onClick={()=>void runOcr()}>{ocrBusy?<LoaderCircle className="spin"/>:<Search/>} {ocrBusy?"Membaca dokumen...":"Baca teks foto (OCR)"}</button><span>{ocrText?"Teks OCR tersedia ? wajib ditinjau":"OCR tidak mengubah stok secara otomatis"}</span></div>{ocrText&&<label>Hasil OCR mentah ? periksa dengan dokumen asli<textarea className="receipt-ocr-text" value={ocrText} onChange={e=>setOcrText(e.target.value)} rows={7}/></label>}<div className="receipt-hint"><ShieldCheck/> File disimpan privat dan hanya dapat diakses pengguna aktif di fasilitas ini.</div>
      <button className="receipt-primary" disabled={saving||!file||!docNo.trim()||!location}>{saving?<LoaderCircle className="spin"/>:<UploadCloud/>} Simpan dokumen SBBK</button>
     </form>
    </section>
    <section className="receipt-card receipt-list-card">
     <div className="receipt-card-head"><div><span className="receipt-step">02 · DAFTAR</span><h2>Riwayat penerimaan</h2><p>Pilih dokumen untuk melanjutkan pemeriksaan.</p></div><button className="receipt-icon-btn" onClick={()=>void load()} title="Muat ulang"><RefreshCw/></button></div>
     <div className="receipt-search"><Search/><input placeholder="Cari nomor dokumen..." value={query} onChange={e=>setQuery(e.target.value)}/></div>
     <div className="receipt-list">{receipts.filter(r=>r.document_number.toLowerCase().includes(query.toLowerCase())).map(r=><button key={r.id} className={"receipt-row "+(selected?.id===r.id?"selected":"")} onClick={()=>void openReceipt(r)}><span className="receipt-file-icon"><FileText/></span><span className="receipt-row-main"><b>{r.document_number}</b><small>{r.document_date} · {r.source_name||"Sumber tidak diisi"}</small><small>{r.receipt_lines?.length||0} rincian barang</small></span><span className={"receipt-status "+r.status}>{statusLabel(r.status)}</span><Eye/></button>)}{receipts.length===0&&<div className="receipt-empty"><FileText/><b>Belum ada penerimaan</b><span>Upload SBBK pertama untuk memulai.</span></div>}</div>
    </section>
   </div>
   {selected&&<section className="receipt-card receipt-detail">
    <div className="receipt-card-head"><div><span className="receipt-step">03 · VERIFIKASI FISIK</span><h2>{selected.document_number}</h2><p>Masukkan rincian sesuai dokumen, lalu cocokkan dengan barang yang benar-benar diterima.</p></div><span className={"receipt-status "+selected.status}>{statusLabel(selected.status)}</span></div>
    {selected.status==="draft"||selected.status==="rejected"?<>
     <form className="receipt-line-form" onSubmit={addLine}>
      <div className="receipt-line-title"><b>Tambah rincian barang</b><button type="button" className="receipt-scan" onClick={()=>void startScan()}><ScanLine/> Scan barcode</button></div>
      <label>Master barang *<input required list="receipt-items" value={itemName} onChange={e=>{setItemName(e.target.value);const m=items.find(x=>x.item_name===e.target.value);if(m){setItemId(m.id);setUnit(m.base_unit);}}} placeholder="Cari nama obat / BMHP / barcode"/><datalist id="receipt-items">{items.map(i=><option key={i.id} value={i.item_name}>{i.item_code||""} {i.strength||""}</option>)}</datalist></label>
      <div className="receipt-grid3"><label>No. batch *<input required value={batch} onChange={e=>setBatch(e.target.value)} placeholder="KS25042"/></label><label>Kedaluwarsa *<input type="date" required value={expiry} onChange={e=>setExpiry(e.target.value)}/></label><label>Jumlah di SBBK *<input type="number" min="0.001" step="0.001" required value={qty} onChange={e=>setQty(e.target.value)} placeholder="6000"/></label></div>
      <div className="receipt-grid3"><label>Satuan *<input required value={unit} onChange={e=>setUnit(e.target.value)} placeholder="tablet"/></label><label>Jumlah fisik diterima<input type="number" min="0" step="0.001" value={physicalQty} onChange={e=>setPhysicalQty(e.target.value)} placeholder="Hitung fisik"/></label><label>Catatan selisih<input value={note} onChange={e=>setNote(e.target.value)} placeholder="Wajib jika jumlah berbeda"/></label></div>
      <button className="receipt-secondary" disabled={saving||!itemId}><Plus/> Tambahkan barang</button>
     </form>
    </>:null}
    <div className="receipt-lines">
     {ocrRows.length>0&&<section className="receipt-ocr-review"><div className="receipt-lines-head"><b>Pratinjau OCR ? {ocrRows.length} baris terdeteksi</b><span>Jumlah baris mengikuti isi dokumen, tidak dibatasi</span></div><div className="receipt-ocr-table-wrap"><table className="receipt-ocr-table"><thead><tr><th>#</th><th>Nama hasil baca</th><th>Batch</th><th>ED</th><th>Jumlah</th><th>Satuan</th><th>Cocokkan master</th></tr></thead><tbody>{ocrRows.map((r,i)=><tr key={i}><td>{r.line_number}</td><td><input value={r.name} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,name:e.target.value}:x))}/></td><td><input value={r.batch} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,batch:e.target.value}:x))}/></td><td><input type="date" value={r.expiry} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,expiry:e.target.value}:x))}/></td><td><input value={r.quantity} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,quantity:e.target.value}:x))}/></td><td><input value={r.unit} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,unit:e.target.value}:x))}/></td><td><select value={r.item_id||""} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,item_id:e.target.value||null}:x))}><option value="">Pilih master obat/BMHP</option>{items.map(it=><option key={it.id} value={it.id}>{it.item_name} {it.strength||""}</option>)}</select></td></tr>)}</tbody></table></div><div className="receipt-ocr-actions"><button type="button" className="receipt-primary" disabled={saving} onClick={()=>void importOcrRows()}><Plus/> Masukkan {ocrRows.length} baris ke draft</button><button type="button" className="receipt-secondary" onClick={()=>setOcrRows([])}>Kosongkan pratinjau</button></div></section>}
     <div className="receipt-lines-head"><b>Daftar barang ({lines.length})</b><span>Konfirmasi setiap baris setelah pemeriksaan fisik</span></div>
     {lines.map(line=><article className="receipt-line" key={line.id}><div className="receipt-line-info"><b>{line.line_number}. {line.document_item_name}</b><small>Batch: {line.document_batch_number||"—"} · ED: {line.document_expiry_date||"—"} · SBBK: {line.document_quantity} {line.unit}</small></div>
      {selected.status==="draft"||selected.status==="rejected"?<div className="receipt-checks"><label>Master barang<select value={line.item_id||""} onChange={e=>void updateLine(line,{item_id:e.target.value||null})}><option value="">Pilih master barang</option>{items.map(it=><option key={it.id} value={it.id}>{it.item_name} {it.strength||""}</option>)}</select></label><label>Jumlah fisik<input type="number" min="0" step="0.001" value={line.physical_quantity??""} onChange={e=>void updateLine(line,{physical_quantity:e.target.value===""?null:Number(e.target.value)})}/></label><label>Batch fisik<input value={line.physical_batch_number||""} onChange={e=>void updateLine(line,{physical_batch_number:e.target.value})}/></label><label>ED fisik<input type="date" value={line.physical_expiry_date||""} onChange={e=>void updateLine(line,{physical_expiry_date:e.target.value})}/></label><label className="receipt-check"><input type="checkbox" checked={line.physical_item_confirmed} onChange={e=>void updateLine(line,{physical_item_confirmed:e.target.checked})}/> Identitas barang sesuai</label><label className="receipt-check"><input type="checkbox" checked={line.physical_quantity_confirmed} onChange={e=>void updateLine(line,{physical_quantity_confirmed:e.target.checked})}/> Jumlah sudah dihitung</label></div>:<div className="receipt-verified">{line.physical_quantity??"Belum dihitung"} {line.unit} · {line.physical_item_confirmed&&line.physical_quantity_confirmed?"Pemeriksaan lengkap":"Menunggu pemeriksaan"}</div>}
     </article>)}
     {lines.length===0&&<div className="receipt-empty"><Package/><b>Belum ada rincian</b><span>Tambahkan barang dari dokumen SBBK.</span></div>}
    </div>
    <div className="receipt-footer-actions">
     {(selected.status==="draft"||selected.status==="rejected")&&canWork&&<button className="receipt-primary" disabled={saving||!lines.length} onClick={()=>void submitReceipt()}><Send/> Ajukan verifikasi apoteker</button>}
     {selected.status==="submitted"&&canApprove&&<button className="receipt-primary" disabled={saving||!lines.length} onClick={()=>void approveReceipt()}>{saving?<LoaderCircle className="spin"/>:<CheckCircle2/>} Setujui & posting ke kartu stok</button>}
     {selected.status==="submitted"&&!canApprove&&<div className="receipt-hint"><Clock3/> Menunggu pemeriksaan dan persetujuan apoteker.</div>}
     {selected.status==="posted"&&<div className="receipt-success"><CheckCircle2/> Penerimaan sudah diposting. Saldo kartu stok bertambah berdasarkan jumlah fisik yang disetujui.</div>}
    </div>
   </section>}
   <div className="receipt-bottom-note"><ShieldCheck/> OCR foto menghasilkan kandidat baris dinamis. Jumlah dan satuan wajib diisi atau diverifikasi manual; PDF masih diperiksa manual. OCR tidak membuat rincian stok otomatis. Stok hanya bertambah setelah persetujuan apoteker.</div>
  </section>
  {scanOpen&&<div className="receipt-modal"><section><header><b><Camera/> Pemindai barcode</b><button onClick={stopScan}><X/></button></header><video ref={videoRef} playsInline muted/><p>Arahkan kamera ke barcode kemasan. Pastikan pencahayaan cukup.</p>{scanError&&<div className="receipt-error">{scanError}</div>}<button className="receipt-primary" onClick={stopScan}>Tutup pemindai</button></section></div>}
 </main>;
}
