"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, UploadCloud, FileText, Plus, Search, ScanLine, CheckCircle2, Clock3, ShieldCheck, Package, X, LoaderCircle, Pencil, Trash2, Send, Eye, Camera, RefreshCw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import "./receipts.css";
import ThemeToggle from "@/components/ThemeToggle";

type Location={id:string;name:string};
type Item={id:string;item_name:string;item_code:string|null;dosage_form:string|null;strength:string|null;base_unit:string;item_barcodes?:{barcode_value:string}[]};
type Receipt={id:string;document_number:string;document_date:string;source_name:string|null;status:string;created_at:string;ocr_payload?:{text?:string;page_count?:number;rows?:Array<{line_number:number;name:string;batch:string;form:string;expiry:string;quantity:string;unit:string;unit_price:string;total_price:string;funding:string;raw:string}>};receipt_lines?:{id:string}[]};
type VisionRow={line_number:number;raw:string;name:string;batch:string;expiry:string;quantity:string;unit:string;item_id:string|null;form:string;unit_price:string;total_price:string;funding:string;verified:boolean;editing?:boolean;review_flags?:string[]};
type Line={id:string;line_number:number;document_item_name:string;document_batch_number:string|null;document_expiry_date:string|null;document_quantity:number;physical_quantity:number|null;unit:string;item_id:string|null;physical_batch_number:string|null;physical_expiry_date:string|null;physical_item_confirmed:boolean;physical_quantity_confirmed:boolean;verification_note:string|null};
const db=createClient();

const localToday=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;};
const today=localToday();
function isValidCalendarDate(value:string){const m=value.match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return false;const y=Number(m[1]),month=Number(m[2]),day=Number(m[3]);const d=new Date(Date.UTC(y,month-1,day));return d.getUTCFullYear()===y&&d.getUTCMonth()===month-1&&d.getUTCDate()===day;}
// Kontrak kolom SBBK resmi: No | No. Batch | Nama Obat/Barang | Sediaan | Expired | Jumlah Distribusi | Harga Satuan (Rp) | Jumlah (Rp) | Sumber Dana.
function normalizeMedicineName(value:string){return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/\b(tab|tablet|kap|kapsul|inj|injeksi|mg|ml)\b/g," ").replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");}
function matchMasterItem(value:string,items:Item[]){const q=normalizeMedicineName(value);if(!q)return null;let best:Item|null=null,bestScore=0;for(const item of items){const n=normalizeMedicineName(item.item_name+" "+(item.strength||""));const a=new Set(q.split(" ")),b=new Set(n.split(" "));const overlap=[...a].filter(x=>b.has(x)).length;const score=overlap/Math.max(a.size,b.size,1);if(n===q)return {item,score:1};if((n.includes(q)||q.includes(n))&&Math.min(n.length,q.length)>=5&&score>bestScore){best=item;bestScore=Math.max(score,.82);}else if(score>bestScore){best=item;bestScore=score;}}return best&&bestScore>=.55?{item:best,score:bestScore}:null;}
function validateVisionRow(row:VisionRow,items:Item[],rows:VisionRow[],index:number){
 const errors:string[]=[],warnings:string[]=[];
 const checks:{label:string;weight:number;passed:boolean;message:string}[]=[];
 const add=(label:string,weight:number,passed:boolean,message:string)=>{checks.push({label,weight,passed,message});if(!passed)errors.push(message);};
 if(row.review_flags?.length)warnings.push(...row.review_flags);
 add("Nama obat/barang",15,!!row.name.trim(),"Nama obat/barang belum terbaca");
 const selectedItem=row.item_id?items.find(x=>x.id===row.item_id):undefined;
 const match=selectedItem?{item:selectedItem,score:1}:matchMasterItem(row.name,items);
 // Master linkage is an operational mapping step, not evidence that OCR misread the SBBK.
 if(!row.item_id)warnings.push(match?"Master disarankan tersedia; konfirmasi/tautkan master barang.":"Belum ditautkan ke master obat/BMHP; ini tidak mengurangi skor pembacaan dokumen.");
 if(match&&match.score<.8)warnings.push("Kecocokan master perlu dipastikan ("+Math.round(match.score*100)+"%).");
 add("Nomor batch",10,!!row.batch.trim()&&/^[A-Z0-9][A-Z0-9./-]{2,24}$/i.test(row.batch.trim()),"Nomor batch kosong atau formatnya mencurigakan; cocokkan dengan dokumen");
 add("Sediaan",10,!!row.form.trim(),"Sediaan kosong");
 const validExpiry=isValidCalendarDate(row.expiry)&&row.expiry>=today;
 add("Tanggal ED",15,validExpiry,!row.expiry||!/^\d{4}-\d{2}-\d{2}$/.test(row.expiry)?"Tanggal ED belum valid; periksa dokumen asli":row.expiry<today?"Tanggal kedaluwarsa sudah lewat":"Tanggal ED tidak valid; periksa dokumen asli");
 const quantity=Number(row.quantity);
 add("Jumlah distribusi",10,!!row.quantity.trim()&&Number.isFinite(quantity)&&quantity>0&&Number.isInteger(quantity),"Jumlah distribusi harus bilangan bulat lebih dari 0");
 const unitPrice=Number(row.unit_price),totalPrice=Number(row.total_price);
 add("Harga satuan",10,!!row.unit_price.trim()&&Number.isFinite(unitPrice)&&unitPrice>0,"Harga satuan belum valid");
 add("Jumlah rupiah",10,!!row.total_price.trim()&&Number.isFinite(totalPrice)&&totalPrice>0,"Jumlah rupiah belum valid");
 const arithmeticValid=Number.isFinite(quantity)&&Number.isFinite(unitPrice)&&Number.isFinite(totalPrice)&&quantity>0&&unitPrice>0&&totalPrice>0&&Math.abs(quantity*unitPrice-totalPrice)<=Math.max(2,quantity*unitPrice*.005);
 add("Kesesuaian perhitungan",10,arithmeticValid,"Jumlah (Rp) tidak sesuai Jumlah Distribusi × Harga Satuan; periksa digit dan pemisah angka");
 add("Sumber dana",5,!!row.funding.trim(),"Sumber dana kosong");
 const duplicate=rows.some((other,i)=>i!==index&&other.batch.trim().toLowerCase()===row.batch.trim().toLowerCase()&&normalizeMedicineName(other.name)===normalizeMedicineName(row.name)&&row.batch.trim()!=="");
 add("Keunikan baris",5,!duplicate,"Duplikasi nama obat dan nomor batch");
 const baseScore=checks.reduce((sum,check)=>sum+(check.passed?check.weight:0),0);
 // Cross-pass disagreements are uncertainty signals: cap their deduction so one field does not overwhelm the document checks.
 const reviewPenalty=Math.min(10,(row.review_flags?.length||0)*2);
 const score=Math.max(0,baseScore-reviewPenalty);
 return {errors,warnings,score,match:match?.item||null,matchScore:match?.score||0,checks,baseScore,reviewPenalty};
}

export default function ReceiptsPage(){
 const router=useRouter(),videoRef=useRef<HTMLVideoElement>(null),streamRef=useRef<MediaStream|null>(null);
 const [userId,setUserId]=useState(""),[facility,setFacility]=useState(""),[role,setRole]=useState(""),[locations,setLocations]=useState<Location[]>([]),[items,setItems]=useState<Item[]>([]),[receipts,setReceipts]=useState<Receipt[]>([]),[selected,setSelected]=useState<Receipt|null>(null),[lines,setLines]=useState<Line[]>([]);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[query,setQuery]=useState(""),[showHistory,setShowHistory]=useState(false);
 const [file,setFile]=useState<File|null>(null),[visionSummary,setVisionSummary]=useState(""),[visionBusy,setVisionBusy]=useState(false),[visionStatus,setVisionStatus]=useState(""),[visionRows,setVisionRows]=useState<VisionRow[]>([]),[visionPageCount,setVisionPageCount]=useState(0),[docNo,setDocNo]=useState(""),[docDate,setDocDate]=useState(today),[source,setSource]=useState(""),[location,setLocation]=useState("");
 const [itemId,setItemId]=useState(""),[itemName,setItemName]=useState(""),[batch,setBatch]=useState(""),[expiry,setExpiry]=useState(""),[qty,setQty]=useState(""),[unit,setUnit]=useState("tablet"),[physicalQty,setPhysicalQty]=useState(""),[note,setNote]=useState("");
 const [scanOpen,setScanOpen]=useState(false),[scanError,setScanError]=useState(""),[scannedBarcode,setScannedBarcode]=useState("");
 const canWork=["admin","apoteker","petugas_gudang"].includes(role),canApprove=["admin","apoteker"].includes(role);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const {data:{user}}=await db.auth.getUser();if(!user){router.replace("/");return;}setUserId(user.id);
  const {data:p,error:pe}=await db.from("profiles").select("facility_id,role,active").eq("id",user.id).single();
  if(pe||!p?.active){setError("Profil aktif tidak ditemukan. Hubungi administrator.");setLoading(false);return;}
  setFacility(p.facility_id);setRole(p.role);
  const [lr,ir,rr]=await Promise.all([
   db.from("stock_locations").select("id,name").eq("facility_id",p.facility_id).eq("is_active",true).order("name"),
   db.from("inventory_items").select("id,item_name,item_code,dosage_form,strength,base_unit,item_barcodes(barcode_value)").eq("facility_id",p.facility_id).eq("is_active",true).order("item_name"),
   db.from("receipt_documents").select("id,document_number,document_date,source_name,status,created_at,ocr_payload,receipt_lines(id)").eq("facility_id",p.facility_id).order("created_at",{ascending:false})
  ]);
  if(lr.error||ir.error||rr.error)setError(lr.error?.message||ir.error?.message||rr.error?.message||"Gagal memuat data.");
  setLocations(lr.data||[]);setItems((ir.data||[]) as Item[]);setReceipts((rr.data||[]) as Receipt[]);
  if(lr.data?.length&&!location)setLocation(lr.data[0].id);
  setLoading(false);
 },[router,location]);
 // eslint-disable-next-line react-hooks/set-state-in-effect
 useEffect(()=>{void load()},[load]);
 useEffect(()=>()=>{streamRef.current?.getTracks().forEach(t=>t.stop())},[]); function numericCell(value:string){const t=value.replace(/[^0-9,.-]/g,"");if(t.includes(",")&&t.includes("."))return t.replaceAll(".","").replace(",",".");if(t.includes(","))return t.replace(",",".");if(t.includes(".")&&t.split(".").slice(1).every(x=>x.length===3))return t.replaceAll(".","");return t;}
 function normalizeExpiryCell(value:string){const t=value.trim();if(!t)return "";const valid=(y:number,m:number,d:number)=>{const date=new Date(Date.UTC(y,m-1,d));return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d?date.toISOString().slice(0,10):"";};let m=t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);if(m)return valid(Number(m[1]),Number(m[2]),Number(m[3]));m=t.match(/^(\d{4})-(\d{1,2})$/);if(m){const y=Number(m[1]),mo=Number(m[2]);return valid(y,mo,new Date(Date.UTC(y,mo,0)).getUTCDate());}m=t.match(/^(\d{1,2})[\/.-](\d{4})$/);if(m){const mo=Number(m[1]),y=Number(m[2]);return valid(y,mo,new Date(Date.UTC(y,mo,0)).getUTCDate());}m=t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);if(m)return valid(Number(m[3]),Number(m[2]),Number(m[1]));if(/^\d{5}$/.test(t)){const serial=Number(t);if(serial>=40000&&serial<=60000){const d=new Date(Date.UTC(1899,11,30)+serial*86400000);return d.toISOString().slice(0,10);}}return "";}
 async function runVision(inputFile:File|null=file){
  const activeFile=inputFile;if(!activeFile)return;
  setVisionBusy(true);setVisionStatus("Mengirim dokumen ke Gemini Vision...");setError("");
  try{
   const form=new FormData();form.append("file",activeFile);
   const response=await fetch("/api/receipts/vision",{method:"POST",body:form});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||"AI Vision gagal membaca dokumen.");
   const rows:VisionRow[]=(result.rows||[]).map((r:{line_number?:number;name?:string;batch?:string;form?:string;expiry?:string;quantity?:string;unit?:string;unit_price?:string;total_price?:string;funding?:string;raw?:string;review_flags?:string[]},i:number)=>({
    line_number:Number(r.line_number)||i+1,raw:r.raw||"",name:r.name||"",batch:r.batch||"",expiry:normalizeExpiryCell(r.expiry||""),review_flags:Array.isArray(r.review_flags)?r.review_flags:[],
    quantity:numericCell(r.quantity||""),unit:r.unit||((r.form||"").toLowerCase()),item_id:(()=>{const match=matchMasterItem(r.name||"",items);return match?.score===1?match.item.id:null;})(),
    form:r.form||"",unit_price:numericCell(r.unit_price||""),total_price:numericCell(r.total_price||""),
    funding:r.funding||"",verified:false
   }));
   setVisionRows(rows);setVisionPageCount(Number(result.pageCount)||1);setVisionStatus(rows.length?"Analisis selesai: "+rows.length+" baris ditemukan."+(result.model?" ("+result.model+")":"")+(result.verification?.status==="verified"?" — verifikasi silang sepakat":result.verification?.status==="discrepancies"?" — "+result.verification.flaggedRows+" baris berbeda pada verifikasi silang":" — verifikasi silang tidak tersedia"):"Analisis selesai, tetapi Gemini tidak menemukan baris barang.");
   const summary=[result.documentText||"", "AI Vision — "+(result.pageCount||1)+" halaman — "+rows.length+" baris"].filter(Boolean).join("\n");
   setVisionSummary(summary);
   if(result.documentNumber)setDocNo(result.documentNumber);
   if(result.documentDate)setDocDate(result.documentDate);
   if(result.sourceName)setSource(result.sourceName);
   setNotice(rows.length
    ?"AI Vision berhasil menganalisis "+(result.pageCount||1)+" halaman dan menyusun "+rows.length+" baris SBBK. Periksa setiap kolom terhadap dokumen asli sebelum verifikasi."
    :"AI Vision belum menemukan rincian barang. Pastikan dokumen SBBK jelas dan tabel terlihat utuh.");
  }catch(e){const message="AI Vision gagal: "+(e instanceof Error?e.message:"Kesalahan pemrosesan");setVisionStatus(message+" Dokumen tetap tersimpan di formulir; preview sebelumnya tidak dihapus. Tekan Analisis SBBK untuk mencoba lagi.");setError(message);}
  finally{setVisionBusy(false);}
 }

 function addVisionRow(){setVisionRows(v=>[...v,{line_number:v.length+1,raw:"Baris ditambahkan manual",name:"",batch:"",expiry:"",quantity:"",unit:"",item_id:null,form:"",unit_price:"",total_price:"",funding:"",verified:false,editing:true}]);}
 function removeVisionRow(index:number){setVisionRows(v=>v.filter((_,i)=>i!==index).map((r,i)=>({...r,line_number:i+1})));}
 async function createReceipt(e:React.FormEvent){
  e.preventDefault();if(!file||!docNo.trim()||!location||!facility||!userId)return;if(!visionRows.length||visionRows.some(r=>!r.verified)){setError("Semua baris SBBK harus diverifikasi sebelum disimpan.");return;}
  if(!["application/pdf","image/jpeg","image/png"].includes(file.type)){setError("Gunakan PDF, JPG, atau PNG.");return;}
  if(file.size>15*1024*1024){setError("Ukuran dokumen maksimal 15 MB.");return;}
  setSaving(true);setError("");setNotice("");
  const ext=file.name.split(".").pop()?.toLowerCase()||"bin",storagePath=facility+"/"+crypto.randomUUID()+"."+ext;
  const up=await db.storage.from("sbbk-documents").upload(storagePath,file,{contentType:file.type,upsert:false});
  if(up.error){setError("Dokumen gagal diunggah: "+up.error.message);setSaving(false);return;}
  const ins=await db.from("receipt_documents").insert({facility_id:facility,location_id:location,document_number:docNo.trim(),document_date:docDate,source_name:source.trim()||null,source_document:"SBBK",storage_path:storagePath,original_filename:file.name,mime_type:file.type,ocr_status:visionSummary?"needs_review":"pending",ocr_payload:visionSummary?{text:visionSummary,engine:"gemini-vision",review_required:true,page_count:(visionSummary.match(/HALAMAN \d+/g)||[]).length,extraction_mode:"server_ai_vision_pdf_or_image",rows:visionRows.map(r=>({line_number:r.line_number,name:r.name,batch:r.batch,form:r.form,expiry:r.expiry,quantity:r.quantity,unit:r.unit,unit_price:r.unit_price,total_price:r.total_price,funding:r.funding,raw:r.raw,review_flags:r.review_flags||[]}))}:{},created_by:userId}).select("id").single();
  if(ins.error){await db.storage.from("sbbk-documents").remove([storagePath]);setError(ins.error.code==="23505"?"Nomor SBBK ini sudah pernah diarsipkan. Periksa riwayat penerimaan agar tidak terjadi dokumen ganda.":ins.error.message);setSaving(false);return;}
  if(visionRows.length){const rows=visionRows.map(r=>({facility_id:facility,receipt_id:ins.data.id,line_number:r.line_number,item_id:r.item_id,document_item_name:r.name.trim(),document_batch_number:r.batch.trim()||null,document_expiry_date:r.expiry||null,document_quantity:Number(r.quantity),unit:r.unit.trim(),physical_quantity:null,physical_batch_number:r.batch.trim()||null,physical_expiry_date:r.expiry||null,physical_item_confirmed:false,physical_quantity_confirmed:false,verification_note:"Baris SBBK telah ditinjau pada preview; pemeriksaan fisik tetap wajib"}));const savedLines=await db.from("receipt_lines").insert(rows);if(savedLines.error){await db.from("receipt_documents").delete().eq("id",ins.data.id);await db.storage.from("sbbk-documents").remove([storagePath]);setError("Dokumen belum disimpan karena rincian gagal dibuat: "+savedLines.error.message);setSaving(false);return;}}
  setNotice("SBBK dan "+visionRows.length+" baris terverifikasi berhasil disimpan sebagai draft penerimaan.");setFile(null);setVisionSummary("");setVisionRows([]);setDocNo("");await load();
  const fresh=await db.from("receipt_documents").select("id,document_number,document_date,source_name,status,created_at,ocr_payload,receipt_lines(id)").eq("id",ins.data.id).single();
  if(fresh.data){setSelected(fresh.data as Receipt);await loadLines(ins.data.id);}
  setSaving(false);
 }
 async function loadLines(id:string){const {data,error:e}=await db.from("receipt_lines").select("*").eq("receipt_id",id).order("line_number");if(e)setError(e.message);else setLines((data||[]) as Line[]);}
 async function openReceipt(r:Receipt){setSelected(r);setError("");await loadLines(r.id);const {data}=await db.from("receipt_documents").select("ocr_payload").eq("id",r.id).single();const text=data?.ocr_payload?.text||"";if(text){setVisionSummary(text);setVisionRows([]);}}
 async function addLine(e:React.FormEvent){
  e.preventDefault();if(!selected||!itemId||!itemName.trim()||!qty||!batch.trim()||!expiry)return;
  setSaving(true);setError("");
  const res=await db.from("receipt_lines").insert({facility_id:facility,receipt_id:selected.id,line_number:lines.length+1,item_id:itemId,document_item_name:itemName,document_batch_number:batch,document_expiry_date:expiry,document_quantity:Number(qty),physical_quantity:physicalQty===""?null:Number(physicalQty),unit,physical_batch_number:batch,physical_expiry_date:expiry,physical_item_confirmed:false,physical_quantity_confirmed:false,verification_note:note||null}).select("*").single();
  if(res.error)setError(res.error.message);else{setLines(v=>[...v,res.data as Line]);setItemId("");setItemName("");setBatch("");setExpiry("");setQty("");setPhysicalQty("");setNote("");setNotice("Barang ditambahkan ke draft penerimaan.");}
  setSaving(false);
 }
 async function updateLine(line:Line,patch:Partial<Line>){const {error:e}=await db.from("receipt_lines").update(patch).eq("id",line.id).eq("receipt_id",selected?.id);if(e)setError(e.message);else await loadLines(selected!.id);}
 async function submitReceipt(){if(!selected||lines.length===0)return;const incomplete=lines.findIndex(l=>!l.item_id||!l.physical_quantity||l.physical_quantity<=0||!l.physical_batch_number?.trim()||!l.physical_expiry_date||!l.physical_item_confirmed||!l.physical_quantity_confirmed||(l.physical_quantity!==l.document_quantity&&!l.verification_note?.trim()));if(incomplete>=0){setError("Baris "+lines[incomplete].line_number+" belum memenuhi pemeriksaan. Lengkapi master barang, jumlah fisik, batch, ED, konfirmasi identitas dan jumlah; catat alasan jika ada selisih.");return;}setSaving(true);const {error:e}=await db.from("receipt_documents").update({status:"submitted",submitted_at:new Date().toISOString()}).eq("id",selected.id).in("status",["draft","rejected"]);if(e)setError(e.message);else{setNotice("Penerimaan diajukan untuk verifikasi apoteker.");await load();const r=receipts.find(x=>x.id===selected.id);if(r)setSelected({...r,status:"submitted"});}setSaving(false);}
 async function approveReceipt(){if(!selected)return;setSaving(true);setError("");const {data,error:e}=await db.rpc("approve_and_post_receipt",{p_receipt_id:selected.id});if(e)setError(e.message);else{setNotice("Penerimaan disetujui dan "+(data?.posted_lines ?? lines.length)+" baris masuk ke kartu stok.");setSelected({...selected,status:"posted"});await load();}setSaving(false);}
 async function registerScannedBarcode(){if(!scannedBarcode||!itemId)return;const code=scannedBarcode.trim();const type=/^\d{13}$/.test(code)?"ean13":/^\d{8}$/.test(code)?"upc":"other";const {error:e}=await db.from("item_barcodes").insert({facility_id:facility,item_id:itemId,barcode_value:code,barcode_type:type,is_primary:false});if(e){setError(e.code==="23505"?"Barcode sudah terdaftar pada master barang lain.":e.message);return;}setNotice("Barcode berhasil ditautkan ke master barang. Tetap periksa batch, ED, dan jumlah fisik.");setScannedBarcode("");setScanError("");await load();}
 async function startScan(){
  setScanError("");setScanOpen(true);
  try{const Detector=(window as Window & {BarcodeDetector?:new(options?:{formats:string[]})=>{detect(source:HTMLVideoElement):Promise<{rawValue:string}[]>}}).BarcodeDetector;if(!Detector)throw new Error("Browser ini belum mendukung pemindai barcode. Gunakan scanner USB atau masukkan kode secara manual.");const detector=new Detector({formats:["ean_13","ean_8","upc_a","upc_e","code_128","code_39","qr_code","data_matrix"]});const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});streamRef.current=stream;if(videoRef.current){videoRef.current.srcObject=stream;await videoRef.current.play();}
   const tick=async()=>{if(!videoRef.current||!streamRef.current)return;try{const codes=await detector.detect(videoRef.current);if(codes.length){const value=codes[0].rawValue;const match=items.find(i=>i.item_barcodes?.some(b=>b.barcode_value===value));if(match){setItemId(match.id);setItemName(match.item_name);setUnit(match.base_unit);setNotice("Barcode cocok dengan master "+match.item_name+". Tetap periksa batch, ED, dan jumlah fisik.");}else{setItemId("");setItemName(value);setScannedBarcode(value);setScanError("Barcode belum terdaftar. Pilih master barang untuk mendaftarkannya.");}stopScan();return;}}catch{}requestAnimationFrame(tick);};requestAnimationFrame(tick);
  }catch(e){setScanError(e instanceof Error?e.message:"Kamera tidak dapat diakses.");}
 }
 function stopScan(){streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;setScanOpen(false);}
 const statusLabel=(s:string)=>({draft:"Draft",submitted:"Menunggu verifikasi",approved:"Disetujui",rejected:"Perlu perbaikan",posted:"Sudah diposting"}[s]||s);
 if(loading)return <div className="receipt-loading"><LoaderCircle/> Menyiapkan penerimaan digital...</div>;
 return <main className="receipt-page">
  <header className="receipt-top"><button onClick={()=>router.push("/dashboard")}><ArrowLeft size={17}/> Dashboard</button><div className="receipt-top-actions"><ThemeToggle/><span><ShieldCheck size={16}/> SENAPHARM  -  UPTD Puskesmas Senayang</span></div></header>
  <section className="receipt-wrap">
   <div className="receipt-heading"><div><h1>Penerimaan</h1>{file&&<p>{docNo||"Nomor SBBK belum diisi"}{docDate?" · "+docDate:""}</p>}</div><div className="receipt-heading-actions"><button type="button" className="receipt-history-toggle" onClick={()=>setShowHistory(v=>!v)}><Clock3 size={16}/>{showHistory?"Tutup riwayat":"Riwayat"} <span>{receipts.length}</span></button>{file&&<button type="button" className="receipt-change-file" onClick={()=>{setFile(null);setVisionRows([]);setVisionSummary("");}}>Ganti file</button>}</div></div>
   {notice&&<div className="receipt-notice"><CheckCircle2/>{notice}<button onClick={()=>setNotice("")}><X/></button></div>}{error&&<div className="receipt-error">{error}</div>}
   <div className="receipt-layout">
    <section className="receipt-card receipt-upload-card">
     <div className="receipt-card-head"><div><span className="receipt-step">01  -  DOKUMEN</span><h2>Upload SBBK</h2><p>Simpan dokumen sumber sebelum memasukkan rincian barang.</p></div><FileText/></div>
     <form id="receipt-create-form" onSubmit={createReceipt} className="receipt-form">
      <label>Nomor dokumen SBBK *<input required value={docNo} onChange={e=>setDocNo(e.target.value)} placeholder="968/SBBK-BPFAK/XI/2026"/></label>
      <div className="receipt-grid2"><label>Tanggal dokumen *<input type="date" required value={docDate} onChange={e=>setDocDate(e.target.value)}/></label><label>Lokasi tujuan *<select required value={location} onChange={e=>setLocation(e.target.value)}><option value="">Pilih lokasi</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label></div>
      <label>Sumber / instansi pengirim<input value={source} onChange={e=>setSource(e.target.value)}/></label>
      <label className="receipt-upload"><input type="file" accept=".pdf,image/png,image/jpeg" onChange={e=>{const picked=e.target.files?.[0]||null;setFile(picked);setVisionRows([]);setVisionSummary("");if(picked)void runVision(picked);}}/><UploadCloud/><b>{file?file.name:"Pilih PDF atau foto SBBK"}</b><span>{file?(file.size/1024/1024).toFixed(2)+" MB  -  siap diarsipkan":"PDF, JPG, PNG  -  maksimal 15 MB"}</span></label>
      <div className="receipt-ocr-actions"><button type="button" className="receipt-secondary" disabled={!file||visionBusy} onClick={()=>void runVision()}>{visionBusy?<LoaderCircle className="spin"/>:<Search/>} {visionBusy?"AI Vision sedang menganalisis dokumen...":"Analisis SBBK dengan AI Vision"}</button><span>{visionSummary?"Hasil AI Vision tersedia - wajib ditinjau":"AI hanya menyiapkan preview; stok tidak berubah otomatis"}</span></div>{visionStatus&&<div className={visionBusy?"receipt-hint":visionStatus.startsWith("AI Vision gagal")?"receipt-error":"receipt-notice"} role="status" aria-live="polite">{visionStatus}</div>}<div className="receipt-hint"><ShieldCheck/> File disimpan privat dan hanya dapat diakses pengguna aktif di fasilitas ini.</div>
      <button className="receipt-primary" disabled={saving||!file||!docNo.trim()||!location||!visionRows.length||visionRows.some(r=>!r.verified)}>{saving?<LoaderCircle className="spin"/>:<UploadCloud/>} Simpan SBBK & buat draft penerimaan</button>
     </form>
      {file&&<section className="receipt-ocr-review"><div className="receipt-lines-head"><b>Preview hasil AI Vision SBBK  -  {visionRows.length} baris</b><span>{visionRows.filter(r=>validateVisionRow(r,items,visionRows,visionRows.indexOf(r)).errors.length===0).length} siap diverifikasi ? {visionRows.filter(r=>r.verified).length} sudah diverifikasi</span></div>{visionRows.length===0?<div className="receipt-empty"><FileText/><b>Belum ada baris teridentifikasi</b><span>Jalankan analisis AI Vision kembali atau tambahkan baris secara manual.</span><button type="button" className="receipt-secondary" onClick={addVisionRow}><Plus/> Tambah baris manual</button></div>:<div className="receipt-ocr-table-wrap"><table className="receipt-ocr-table"><thead><tr><th>No</th><th>No. Batch</th><th>Nama Obat/Barang</th><th>Sediaan</th><th>Expired</th><th>Jumlah Distribusi</th><th>Harga Satuan (Rp)</th><th>Jumlah (Rp)</th><th>Sumber Dana</th><th>Validasi</th><th>Aksi</th></tr></thead><tbody>{visionRows.map((r,i)=><tr key={i} className={r.editing?"is-editing":""}><td>{r.line_number}</td><td><input aria-label="Nomor batch" disabled={!r.editing} value={r.batch} onChange={e=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,batch:e.target.value,verified:false}:x))}/></td><td><input aria-label="Nama obat atau barang pada dokumen" placeholder="Nama sesuai SBBK" disabled={!r.editing} value={r.name} onChange={e=>{const value=e.target.value;const match=matchMasterItem(value,items);setVisionRows(v=>v.map((x,j)=>j===i?{...x,name:value,item_id:match?.score===1?match.item.id:null,verified:false}:x));}}/><select aria-label="Tautkan ke master obat atau BMHP" className="receipt-master-link-select" disabled={!r.editing||items.length===0} value={r.item_id||""} onChange={e=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,item_id:e.target.value||null,verified:false}:x))}><option value="">Belum ditautkan — pilih master</option>{items.map(it=><option key={it.id} value={it.id}>{it.item_name}{it.strength?" · "+it.strength:""}{it.item_code?" · "+it.item_code:""}</option>)}</select></td><td><input aria-label="Sediaan" disabled={!r.editing} value={r.form||r.unit} onChange={e=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,form:e.target.value,verified:false}:x))}/></td><td><input aria-label="Tanggal kedaluwarsa" type="date" disabled={!r.editing} value={r.expiry} onChange={e=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,expiry:e.target.value,verified:false}:x))}/></td><td><input aria-label="Jumlah distribusi" inputMode="decimal" disabled={!r.editing} value={r.quantity} onChange={e=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,quantity:e.target.value,verified:false}:x))}/></td><td><input aria-label="Harga satuan" disabled={!r.editing} value={r.unit_price} onChange={e=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,unit_price:e.target.value,verified:false}:x))}/></td><td><input aria-label="Jumlah rupiah" disabled={!r.editing} value={r.total_price} onChange={e=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,total_price:e.target.value,verified:false}:x))}/></td><td><input aria-label="Sumber dana" disabled={!r.editing} value={r.funding} onChange={e=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,funding:e.target.value,verified:false}:x))}/></td><td className="receipt-validation-cell">{(()=>{const v=validateVisionRow(r,items,visionRows,i);return <div className="receipt-validation"><b className={v.errors.length?"is-invalid":v.warnings.length?"is-warning":"is-valid"}>{v.score}/100 | {v.errors.length?"Perlu perbaikan":v.warnings.length?"Perlu ditinjau":"Lengkap"}</b>{v.match&&<small>{r.item_id?"Tertaut ke master: "+(items.find(it=>it.id===r.item_id)?.item_name||"Item terpilih"):v.match?"Saran master: "+v.match.item_name+" ("+Math.round(v.matchScore*100)+"%)":"Belum ada kandidat master yang cocok"}</small>}<small>Skor dokumen: {v.baseScore}/100{v.reviewPenalty>0?" · penalti verifikasi silang -"+v.reviewPenalty:""} · penautan master dinilai terpisah</small>{v.errors.slice(0,3).map((m,k)=><small className="validation-error" key={k}>{m}</small>)}{v.warnings.slice(0,4).map((m,k)=><small className="validation-warning" key={k}>{m}</small>)}</div>;})()}</td><td className="receipt-row-actions"><div className="receipt-action-group"><button type="button" className={r.verified?"receipt-action-verified":"receipt-action-verify"} disabled={r.verified||validateVisionRow(r,items,visionRows,i).errors.length>0} onClick={()=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,verified:true,editing:false}:x))}><ShieldCheck/> <span>{r.verified?"Terverifikasi":"Verifikasi"}</span></button><button type="button" className="receipt-action-edit" onClick={()=>setVisionRows(v=>v.map((x,j)=>j===i?{...x,editing:!x.editing,verified:false}:x))}><Pencil/> <span>{r.editing?"Selesai edit":"Edit"}</span></button><button type="button" className="receipt-action-delete" title="Hapus baris" onClick={()=>removeVisionRow(i)}><Trash2/> <span>Hapus</span></button></div></td></tr>)}</tbody></table></div>}<div className="receipt-validation-legend"><span><i className="valid-dot"/> Lengkap</span><span><i className="warning-dot"/> Perlu ditinjau</span><span><i className="invalid-dot"/> Perlu perbaikan</span><small>Skor dokumen berbobot: identitas 15, batch 10, sediaan 10, ED 15, jumlah 10, harga satuan 10, jumlah rupiah 10, aritmetika 10, sumber dana 5, keunikan baris 5. Penautan master tidak mengurangi skor. Perbedaan pembacaan silang mengurangi maksimal 10 poin. Skor bukan jaminan akurasi AI.</small></div><div className="receipt-ocr-actions"><button type="button" className="receipt-secondary" onClick={addVisionRow}><Plus/> Tambah baris</button><span>Centang verifikasi hanya setelah data cocok dengan dokumen asli dan barang fisik.</span></div></section>}
     

    </section>
   </div>
   {file&&visionRows.length>0&&<section className="receipt-summary-grid"><article><small>Baris terbaca</small><b>{visionRows.length}</b></article><article><small>Total nilai</small><b>Rp {visionRows.reduce((sum,row)=>sum+(Number(row.total_price)||0),0).toLocaleString("id-ID")}</b></article><article className={visionRows.some((row,i)=>{const v=validateVisionRow(row,items,visionRows,i);return v.errors.length||v.warnings.length;})?"needs-review":""}><small>Perlu ditinjau</small><b>{visionRows.filter((row,i)=>{const v=validateVisionRow(row,items,visionRows,i);return v.errors.length||v.warnings.length;}).length}</b></article></section>}
   {file&&visionRows.length>0&&<div className="receipt-sticky-actions"><span>{visionRows.filter((row,i)=>validateVisionRow(row,items,visionRows,i).errors.length===0).length} dari {visionRows.length} baris siap diverifikasi</span><button type="button" onClick={()=>setVisionRows(rows=>rows.map((row,i)=>validateVisionRow(row,items,rows,i).errors.length===0?{...row,verified:true,editing:false}:row))}>Verifikasi yang lengkap</button><button type="submit" form="receipt-create-form" disabled={saving||!docNo.trim()||!location||visionRows.some(row=>!row.verified)}>Simpan draft</button></div>}
   {showHistory&&<section className="receipt-card receipt-history-panel">
    <div className="receipt-card-head"><div><span className="receipt-step">ARSIP DOKUMEN</span><h2>Riwayat penerimaan</h2><p>Pilih dokumen untuk melanjutkan pemeriksaan.</p></div><button className="receipt-icon-btn" onClick={()=>void load()} title="Muat ulang"><RefreshCw/></button></div>
    <div className="receipt-search"><Search/><input placeholder="Cari nomor dokumen..." value={query} onChange={e=>setQuery(e.target.value)}/></div>
    <div className="receipt-list">{receipts.filter(r=>r.document_number.toLowerCase().includes(query.toLowerCase())).map(r=><button key={r.id} className={"receipt-row "+(selected?.id===r.id?"selected":"")} onClick={()=>void openReceipt(r)}><span className="receipt-file-icon"><FileText/></span><span className="receipt-row-main"><b>{r.document_number}</b><small>{r.document_date}  -  {r.source_name||"Sumber tidak diisi"}</small><small>{r.receipt_lines?.length||0} rincian barang</small></span><span className={"receipt-status "+r.status}>{statusLabel(r.status)}</span><Eye/></button>)}{receipts.length===0&&<div className="receipt-empty"><FileText/><b>Belum ada penerimaan</b><span>Upload SBBK pertama untuk memulai.</span></div>}</div>
   </section>}
   {selected&&<section className="receipt-card receipt-detail">
    <div className="receipt-card-head"><div><span className="receipt-step">03  -  VERIFIKASI FISIK</span><h2>{selected.document_number}</h2><p>Masukkan rincian sesuai dokumen, lalu cocokkan dengan barang yang benar-benar diterima.</p></div><span className={"receipt-status "+selected.status}>{statusLabel(selected.status)}</span></div>
    {selected.status==="draft"||selected.status==="rejected"?<>
     <form className="receipt-line-form" onSubmit={addLine}>
      <div className="receipt-line-title"><b>Tambah rincian barang</b><button type="button" className="receipt-scan" onClick={()=>void startScan()}><ScanLine/> Scan barcode</button></div>
      <label>Master barang *<input required list="receipt-items" value={itemName} onChange={e=>{const value=e.target.value;setItemName(value);const m=items.find(x=>x.item_name.toLowerCase()===value.toLowerCase()||x.item_barcodes?.some(b=>b.barcode_value===value));if(m){setItemId(m.id);setItemName(m.item_name);setUnit(m.base_unit);}else setItemId("");}} placeholder="Cari nama obat / BMHP / barcode"/><datalist id="receipt-items">{items.map(i=><option key={i.id} value={i.item_name}>{i.item_code||""} {i.strength||""}</option>)}</datalist></label>{scannedBarcode&&<div className="receipt-barcode-link"><label>Barcode belum terdaftar — pilih master barang<select value={itemId} onChange={e=>{setItemId(e.target.value);const it=items.find(x=>x.id===e.target.value);if(it){setItemName(it.item_name);setUnit(it.base_unit);}}}><option value="">Pilih master obat/BMHP</option>{items.map(it=><option key={it.id} value={it.id}>{it.item_name} {it.strength||""}</option>)}</select></label><button type="button" className="receipt-secondary" disabled={!itemId} onClick={()=>void registerScannedBarcode()}>Daftarkan barcode</button></div>}
      <div className="receipt-grid3"><label>No. batch *<input required value={batch} onChange={e=>setBatch(e.target.value)} placeholder="KS25042"/></label><label>Kedaluwarsa *<input type="date" required value={expiry} onChange={e=>setExpiry(e.target.value)}/></label><label>Jumlah di SBBK *<input type="number" min="0.001" step="0.001" required value={qty} onChange={e=>setQty(e.target.value)} placeholder="6000"/></label></div>
      <div className="receipt-grid3"><label>Satuan *<input required value={unit} onChange={e=>setUnit(e.target.value)} placeholder="tablet"/></label><label>Jumlah fisik diterima<input type="number" min="0" step="0.001" value={physicalQty} onChange={e=>setPhysicalQty(e.target.value)} placeholder="Hitung fisik"/></label><label>Catatan selisih<input value={note} onChange={e=>setNote(e.target.value)} placeholder="Wajib jika jumlah berbeda"/></label></div>
      <button className="receipt-secondary" disabled={saving||!itemId}><Plus/> Tambahkan barang</button>
     </form>
    </>:null}
    <div className="receipt-lines">
     <div className="receipt-lines-head"><b>Daftar barang ({lines.length})</b><span>Konfirmasi setiap baris setelah pemeriksaan fisik</span></div>
     {lines.map(line=><article className="receipt-line" key={line.id}><div className="receipt-line-info"><b>{line.line_number}. {line.document_item_name}</b><small>Batch: {line.document_batch_number||"—"}  -  ED: {line.document_expiry_date||"—"}  -  SBBK: {line.document_quantity} {line.unit}</small></div>
      {selected.status==="draft"||selected.status==="rejected"?<div className="receipt-checks"><label>Master barang<select value={line.item_id||""} onChange={e=>void updateLine(line,{item_id:e.target.value||null})}><option value="">Pilih master barang</option>{items.map(it=><option key={it.id} value={it.id}>{it.item_name} {it.strength||""}</option>)}</select></label><label>Jumlah fisik<input type="number" min="0" step="0.001" value={line.physical_quantity ?? ""} onChange={e=>void updateLine(line,{physical_quantity:e.target.value===""?null:Number(e.target.value)})}/></label><label>Batch fisik<input value={line.physical_batch_number||""} onChange={e=>void updateLine(line,{physical_batch_number:e.target.value})}/></label><label>ED fisik<input type="date" value={line.physical_expiry_date||""} onChange={e=>void updateLine(line,{physical_expiry_date:e.target.value})}/></label><label className="receipt-check"><input type="checkbox" checked={line.physical_item_confirmed} onChange={e=>void updateLine(line,{physical_item_confirmed:e.target.checked})}/> Identitas barang sesuai</label><label className="receipt-check"><input type="checkbox" checked={line.physical_quantity_confirmed} onChange={e=>void updateLine(line,{physical_quantity_confirmed:e.target.checked})}/> Jumlah sudah dihitung</label><label>Catatan / alasan selisih<input defaultValue={line.verification_note||""} onBlur={e=>{if(e.target.value!==(line.verification_note||""))void updateLine(line,{verification_note:e.target.value});}} placeholder="Wajib jika jumlah berbeda"/></label></div>:<div className="receipt-verified">{line.physical_quantity ?? "Belum dihitung"} {line.unit}  -  {line.physical_item_confirmed&&line.physical_quantity_confirmed?"Pemeriksaan lengkap":"Menunggu pemeriksaan"}</div>}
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
   <div className="receipt-bottom-note"><ShieldCheck/> AI Vision menganalisis halaman dan tabel SBBK. Hasil tetap harus diperiksa manual; AI tidak membuat perubahan stok otomatis. Stok hanya bertambah setelah persetujuan apoteker.</div>
  </section>
  {scanOpen&&<div className="receipt-modal"><section><header><b><Camera/> Pemindai barcode</b><button onClick={stopScan}><X/></button></header><video ref={videoRef} playsInline muted/><p>Arahkan kamera ke barcode kemasan. Pastikan pencahayaan cukup.</p>{scanError&&<div className="receipt-error">{scanError}</div>}<button className="receipt-primary" onClick={stopScan}>Tutup pemindai</button></section></div>}
 </main>;
}

