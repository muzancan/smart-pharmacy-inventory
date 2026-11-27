"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import {ArrowLeft,ClipboardCheck,RefreshCw,ShieldCheck,AlertTriangle,CheckCircle2,Plus,Printer,FileSpreadsheet,Warehouse,Search,LockKeyhole,ScanLine} from "lucide-react";
import {createClient} from "@/lib/supabase/client";
import ThemeToggle from "@/components/ThemeToggle";
import "./stock-opname.css";
type Location={id:string;name:string;location_type:string|null};
type Item={id:string;item_name:string;item_code:string|null;base_unit:string;is_active:boolean};
type Batch={id:string;item_id:string;batch_number:string;expiry_date:string|null};
type Session={id:string;opname_number:string;opname_date:string;opname_type:string;status:string;notes:string|null;created_at:string;posted_at:string|null;location_id:string};
type Line={id:string;session_id:string;item_id:string;batch_id:string;physical_quantity:number|string;system_quantity:number|string;unit:string;line_notes:string|null;counted_at:string|null;system_snapshot_at:string|null;inventory_items:Item|Item[]|null;inventory_batches:Batch|Batch[]|null};
type ScannerCamera={id:string;label:string};
type ScannerInstance={start:(cameraId:string,config:{fps:number;qrbox:{width:number;height:number}},onScan:(decoded:string)=>void,onError:()=>void)=>Promise<void>;stop:()=>Promise<void>;clear:()=>void};
type ScannerConstructor={new(elementId:string,config:{verbose:boolean}):ScannerInstance;getCameras:()=>Promise<ScannerCamera[]>};
type ScannerWindow=Window&{Html5Qrcode?:ScannerConstructor;__soBarcodeScanner?:ScannerInstance|null};
const db=createClient(),num=(v:number|string)=>Number(v||0),fmt=(v:number)=>v.toLocaleString("id-ID",{maximumFractionDigits:3}),today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const one=<T,>(v:T|T[]|null):T|null=>Array.isArray(v)?v[0]||null:v;
export default function StockOpnamePage(){
 const router=useRouter();const[facility,setFacility]=useState(""),[role,setRole]=useState(""),[uid,setUid]=useState("");
 const[locations,setLocations]=useState<Location[]>([]),[items,setItems]=useState<Item[]>([]),[batches,setBatches]=useState<Batch[]>([]);
 const[sessions,setSessions]=useState<Session[]>([]),[selected,setSelected]=useState<Session|null>(null),[lines,setLines]=useState<Line[]>([]);
 const[location,setLocation]=useState(""),[opnameDate,setOpnameDate]=useState(today),[opnameType,setOpnameType]=useState("berkala"),[notes,setNotes]=useState("");
 const[query,setQuery]=useState(""),[filter,setFilter]=useState("semua"),[barcodeInput,setBarcodeInput]=useState(""),[scanNotice,setScanNotice]=useState(""),[cameraOpen,setCameraOpen]=useState(false);
 const[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const canCount=["admin","apoteker","petugas_gudang"].includes(role),canPost=["admin","apoteker"].includes(role);
 const bootstrap=useCallback(async()=>{
  setLoading(true);setError("");const{data:{user}}=await db.auth.getUser();if(!user){router.replace("/");return;}setUid(user.id);
  const{data:p,error:pe}=await db.from("profiles").select("facility_id,role,active").eq("id",user.id).single();
  if(pe||!p?.active||!["admin","apoteker","petugas_gudang","viewer"].includes(p.role)){setError("Akun tidak memiliki akses stock opname.");setLoading(false);return;}
  setFacility(p.facility_id);setRole(p.role);
  const[l,i,b,s]=await Promise.all([
   db.from("stock_locations").select("id,name,location_type").eq("facility_id",p.facility_id).eq("is_active",true).order("name"),
   db.from("inventory_items").select("id,item_name,item_code,base_unit,is_active").eq("facility_id",p.facility_id).eq("is_active",true).order("item_name"),
   db.from("inventory_batches").select("id,item_id,batch_number,expiry_date").eq("facility_id",p.facility_id).order("batch_number"),
   db.from("stock_opname_sessions").select("id,opname_number,opname_date,opname_type,status,notes,created_at,posted_at,location_id").eq("facility_id",p.facility_id).order("created_at",{ascending:false}).limit(50)
  ]);
  const fail=[l,i,b,s].find(x=>x.error);if(fail?.error)setError(fail.error.message);
  const ls=(l.data||[]) as Location[];setLocations(ls);setItems((i.data||[]) as Item[]);setBatches((b.data||[]) as Batch[]);setSessions((s.data||[]) as Session[]);
  if(ls.length)setLocation(v=>v||ls[0].id);setLoading(false);
 },[router]);
 useEffect(()=>{const t=window.setTimeout(()=>void bootstrap(),0);return()=>window.clearTimeout(t)},[bootstrap]);
 const loadLines=useCallback(async(sessionId:string)=>{
  const{data,error:e}=await db.from("stock_opname_lines").select("id,session_id,item_id,batch_id,physical_quantity,system_quantity,unit,line_notes,counted_at,system_snapshot_at,inventory_items(id,item_name,item_code,base_unit,is_active),inventory_batches(id,item_id,batch_number,expiry_date)").eq("session_id",sessionId).order("created_at");
  if(e)setError(e.message);else setLines((data||[]) as unknown as Line[]);
 },[]);
 async function openSession(s:Session){setSelected(s);setError("");await loadLines(s.id);}
 async function resolveBarcode(value:string){
  const code=value.trim();if(!code)return;setError("");setScanNotice("");
  const{data:found,error:e}=await db.from("item_barcodes").select("item_id").eq("facility_id",facility).eq("barcode_value",code).limit(1).maybeSingle();
  if(e){setError("Pencarian barcode gagal: "+e.message);return;}
  if(!found){setError("Barcode "+code+" belum terdaftar pada master. Periksa atau daftarkan barcode terlebih dahulu.");return;}
  const item=items.find(x=>x.id===found.item_id);
  if(!item){setError("Produk ditemukan pada master barcode, tetapi tidak ada pada daftar item aktif.");return;}
  setQuery(item.item_code||item.item_name);setFilter("semua");setScanNotice("Produk ditemukan: "+item.item_name+". Pilih batch yang sesuai, lalu masukkan jumlah fisik.");setBarcodeInput("");
 }
 async function openCameraScanner(){
  setError("");setScanNotice("");
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){setError("Kamera memerlukan HTTPS dan izin kamera browser.");return;}
  setCameraOpen(true);
  try{
   await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
   const w=window as ScannerWindow;
   if(!w.Html5Qrcode)await new Promise<void>((resolve,reject)=>{const s=document.createElement("script");s.src="https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js";s.onload=()=>resolve();s.onerror=()=>reject(new Error("Pustaka pemindai gagal dimuat."));document.head.appendChild(s);});
   const Scanner=w.Html5Qrcode;if(!Scanner)throw new Error("Pustaka pemindai belum siap.");
   const cameras=await Scanner.getCameras();if(!cameras.length)throw new Error("Kamera tidak ditemukan.");
   const camera=cameras.find(x=>/back|rear|environment|belakang/i.test(x.label))||cameras[0];
   const scanner=new Scanner("so-barcode-reader",{verbose:false});
   w.__soBarcodeScanner=scanner;
   await scanner.start(camera.id,{fps:15,qrbox:{width:260,height:100}},async(decoded:string)=>{
    await resolveBarcode(decoded);try{await scanner.stop();scanner.clear();}catch{}w.__soBarcodeScanner=null;setCameraOpen(false);
   },()=>{});
  }catch(e){setCameraOpen(false);setError(e instanceof Error?e.message:"Kamera tidak dapat digunakan.");}
 }
 async function closeCameraScanner(){const w=window as ScannerWindow,scanner=w.__soBarcodeScanner;if(scanner){try{await scanner.stop();}catch{}try{scanner.clear();}catch{}w.__soBarcodeScanner=null;}setCameraOpen(false);}
 async function createSession(e:React.FormEvent){
  e.preventDefault();if(!facility||!location||!canCount)return;setSaving(true);setError("");setNotice("");
  const{data:current,error:balanceError}=await db.from("v_stock_balances").select("item_id,batch_id,location_id,current_quantity,unit").eq("facility_id",facility).eq("location_id",location);
  if(balanceError){setError("Gagal mengambil snapshot saldo: "+balanceError.message);setSaving(false);return;}
  const stamp=new Date().toISOString().replace(/[-:TZ.]/g,"").slice(8,14)+Math.random().toString(36).slice(2,5).toUpperCase(),number="SO-"+opnameDate.replaceAll("-","")+"-"+stamp;
  const{data:s,error:e1}=await db.from("stock_opname_sessions").insert({facility_id:facility,location_id:location,opname_number:number,opname_date:opnameDate,opname_type:opnameType,status:"draft",notes:notes.trim()||null,created_by:uid}).select("id,opname_number,opname_date,opname_type,status,notes,created_at,posted_at,location_id").single();
  if(e1||!s){setError(e1?.message||"Gagal membuat sesi.");setSaving(false);return;}
  const candidates=batches.filter(b=>items.some(i=>i.id===b.item_id));
  if(candidates.length){
   const now=new Date().toISOString(),rows=candidates.map(b=>{const bal=(current||[]).filter(x=>x.item_id===b.item_id&&x.batch_id===b.id).reduce((a,x)=>a+num(x.current_quantity),0);const it=items.find(x=>x.id===b.item_id)!;return{facility_id:facility,session_id:s.id,item_id:b.item_id,batch_id:b.id,physical_quantity:0,system_quantity:bal,system_snapshot_at:now,unit:it.base_unit};});
   const{error:e2}=await db.from("stock_opname_lines").insert(rows);if(e2){setError("Sesi dibuat, tetapi rincian batch gagal dibuat: "+e2.message);setSaving(false);await bootstrap();return;}
  }
  setSelected(s as Session);await loadLines(s.id);setNotice("Sesi opname dibuat. Saldo sistem tersimpan sebagai snapshot; masukkan hasil hitung fisik untuk setiap batch.");setNotes("");await bootstrap();setSelected(s as Session);await loadLines(s.id);setSaving(false);
 }
 async function updateLine(line:Line,patch:Partial<Line>){
  if(!canCount||selected?.status!=="draft")return;
  const counted=Object.prototype.hasOwnProperty.call(patch,"physical_quantity");
  const next={...patch,...(counted?{counted_at:new Date().toISOString(),counted_by:uid}:{})};
  setLines(v=>v.map(x=>x.id===line.id?{...x,...next}:x));
  const{error:e}=await db.from("stock_opname_lines").update(next).eq("id",line.id).eq("session_id",selected.id);
  if(e){setError("Gagal menyimpan data: "+e.message);await loadLines(selected.id);}
 }
 async function refreshSnapshot(){
  if(!selected||selected.status!=="draft")return;setSaving(true);setError("");
  const fresh=await db.from("v_stock_balances").select("item_id,batch_id,location_id,current_quantity").eq("facility_id",facility).eq("location_id",selected.location_id);
  if(fresh.error){setError(fresh.error.message);setSaving(false);return;}
  const now=new Date().toISOString(),results=await Promise.all(lines.map(line=>{const q=(fresh.data||[]).filter(x=>x.item_id===line.item_id&&x.batch_id===line.batch_id).reduce((a,x)=>a+num(x.current_quantity),0);return db.from("stock_opname_lines").update({system_quantity:q,system_snapshot_at:now}).eq("id",line.id);}));
  const bad=results.find(x=>x.error);if(bad?.error)setError(bad.error.message);else{setNotice("Snapshot saldo sistem diperbarui. Hasil hitung fisik tetap dipertahankan.");await loadLines(selected.id);}
  setSaving(false);
 }
 async function postSession(){
  if(!selected||!canPost)return;const uncounted=lines.filter(x=>!x.counted_at);if(uncounted.length){setError("Masih ada "+uncounted.length+" batch yang belum dihitung. Isi jumlah fisik, termasuk 0 jika kosong.");return;}
  if(!window.confirm("Posting stock opname ini? Penyesuaian akan masuk permanen ke kartu stok dan sesi tidak dapat diedit."))return;
  setSaving(true);setError("");const{data,error:e}=await db.rpc("post_stock_opname",{p_session_id:selected.id});
  if(e)setError(e.message);else{setNotice("Stock opname diposting. "+(data?.adjustment_transactions??0)+" transaksi penyesuaian masuk ke ledger.");setSelected({...selected,status:"posted",posted_at:new Date().toISOString()});await bootstrap();await loadLines(selected.id);}
  setSaving(false);
 }
 async function cancelSession(){
  if(!selected||!canPost||selected.status!=="draft")return;if(!window.confirm("Batalkan sesi draft ini? Sesi akan dikunci dan tidak mengubah saldo stok."))return;
  const{error:e}=await db.from("stock_opname_sessions").update({status:"cancelled"}).eq("id",selected.id).eq("status","draft");
  if(e)setError(e.message);else{setNotice("Sesi dibatalkan tanpa mengubah stok.");setSelected({...selected,status:"cancelled"});await bootstrap();}
 }
 const activeLocation=selected?locations.find(x=>x.id===selected.location_id):locations.find(x=>x.id===location);
 const totals=useMemo(()=>({counted:lines.filter(x=>!!x.counted_at).length,shortages:lines.filter(x=>!!x.counted_at&&num(x.physical_quantity)<num(x.system_quantity)).length,surpluses:lines.filter(x=>!!x.counted_at&&num(x.physical_quantity)>num(x.system_quantity)).length}),[lines]);
 const visible=lines.filter(x=>{const it=one(x.inventory_items),b=one(x.inventory_batches),q=query.toLowerCase(),match=!q||[it?.item_name||"",it?.item_code||"",b?.batch_number||""].some(v=>v.toLowerCase().includes(q)),d=x.counted_at?num(x.physical_quantity)-num(x.system_quantity):0;return match&&(filter==="semua"||(filter==="selisih"&&!!x.counted_at&&d!==0)||(filter==="belum"&&!x.counted_at)||(filter==="sudah"&&!!x.counted_at));});
 const statusLabel=(s:string)=>({draft:"Draft / penghitungan",posted:"Sudah diposting",cancelled:"Dibatalkan"}[s]||s);
 function exportCsv(){if(!selected)return;const data=[["UPTD PUSKESMAS SENAYANG","BERITA ACARA STOCK OPNAME"],["Nomor",selected.opname_number,"Tanggal",selected.opname_date],["Lokasi",activeLocation?.name||"—","Status",statusLabel(selected.status)],[],["No","Nama barang","Batch","ED","Saldo sistem","Fisik","Selisih","Satuan","Catatan"],...lines.map((x,i)=>{const it=one(x.inventory_items),b=one(x.inventory_batches),d=num(x.physical_quantity)-num(x.system_quantity);return[i+1,it?.item_name||"—",b?.batch_number||"—",b?.expiry_date||"—",num(x.system_quantity),x.counted_at?num(x.physical_quantity):"",x.counted_at?d:"",x.unit,x.line_notes||""];})];const csv="\uFEFF"+data.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(";")).join("\r\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})),a=document.createElement("a");a.href=url;a.download="stock-opname-"+selected.opname_number+".csv";a.click();URL.revokeObjectURL(url);}
 if(loading)return <div className="so-loading"><span/> Menyiapkan modul stock opname...</div>;
 return <main className="so-page">
  <header className="so-header"><div className="so-brandline"><span><ClipboardCheck size={17}/></span><b>SENAPHARM</b><i/> INVENTORY CONTROL</div><div className="so-header-row"><div><small>REKONSILIASI PERSEDIAAN / AUDIT</small><h1>Stock Opname</h1><p>Hitung fisik per batch, cocokkan saldo sistem, dan dokumentasikan selisih.</p></div><div className="so-actions"><span className="so-secure"><ShieldCheck size={15}/> LEDGER TERLINDUNGI</span><ThemeToggle/><button className="so-btn" onClick={()=>router.push("/dashboard")}><ArrowLeft size={15}/> Dashboard</button></div></div></header>
  {error&&<div className="so-alert error"><AlertTriangle size={16}/>{error}</div>}{notice&&<div className="so-alert success"><CheckCircle2 size={16}/>{notice}</div>}
  <section className="so-layout">
   <section className="so-panel so-create"><div className="so-panel-head"><div><small>01 / MULAI SESI</small><h2>Buat stock opname baru</h2></div><Warehouse/></div>
    <form onSubmit={createSession}><label>Lokasi penyimpanan<select value={location} onChange={e=>setLocation(e.target.value)} required><option value="">Pilih lokasi</option>{locations.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><div className="so-form-row"><label>Tanggal opname<input type="date" value={opnameDate} max={today} onChange={e=>setOpnameDate(e.target.value)} required/></label><label>Jenis opname<select value={opnameType} onChange={e=>setOpnameType(e.target.value)}><option value="awal">Saldo awal</option><option value="berkala">Berkala</option><option value="insidental">Insidental</option></select></label></div><label>Catatan / dasar pelaksanaan<textarea rows={2} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Contoh: Stock opname akhir bulan..."/></label><button className="so-btn primary" disabled={!canCount||saving||!location||!batches.length}><Plus size={15}/> Buat sesi & ambil snapshot</button>{!canCount&&<small className="so-muted">Akun viewer hanya dapat melihat riwayat.</small>}{canCount&&!batches.length&&<small className="so-muted">Belum ada batch. Catat penerimaan barang terlebih dahulu agar batch dapat dihitung.</small>}</form>
   </section>
   <section className="so-panel so-history"><div className="so-panel-head"><div><small>02 / RIWAYAT SESI</small><h2>Daftar stock opname</h2></div><button className="so-icon-btn" onClick={()=>void bootstrap()} title="Segarkan"><RefreshCw size={15}/></button></div><div className="so-session-list">{sessions.map(s=><button key={s.id} className={"so-session "+(selected?.id===s.id?"active":"")} onClick={()=>void openSession(s)}><span className="so-session-icon"><ClipboardCheck/></span><span><b>{s.opname_number}</b><small>{s.opname_date} · {s.opname_type}</small></span><em className={s.status}>{statusLabel(s.status)}</em></button>)}{!sessions.length&&<div className="so-empty"><ClipboardCheck/>Belum ada sesi opname.</div>}</div></section>
  </section>
  {selected&&<section className="so-panel so-detail">
   <div className="so-print-heading"><div className="so-print-brand">SENAPHARM · UPTD PUSKESMAS SENAYANG</div><h2>BERITA ACARA STOCK OPNAME</h2><p>Rekonsiliasi persediaan obat dan bahan medis habis pakai</p></div>
   <div className="so-detail-head"><div><small>03 / REKONSILIASI & HASIL HITUNG</small><h2>{selected.opname_number}</h2><p>{activeLocation?.name||"Lokasi"} · {selected.opname_date} · {selected.opname_type}</p></div><div className="so-actions"><span className={"so-status "+selected.status}>{statusLabel(selected.status)}</span><button className="so-btn" onClick={exportCsv}><FileSpreadsheet size={14}/> Ekspor CSV</button><button className="so-btn" onClick={()=>window.print()}><Printer size={14}/> Cetak / PDF</button></div></div>
   <div className="so-stats"><article><span>Total batch opname</span><b>{lines.length}</b></article><article><span>Batch dihitung</span><b>{totals.counted}/{lines.length}</b></article><article><span>Batch stok kurang</span><b className="negative">{totals.shortages}</b></article><article><span>Batch stok lebih</span><b className="positive">{totals.surpluses}</b></article></div>
   <div className="so-toolbar"><label><ScanLine size={14}/><input value={barcodeInput} onChange={e=>setBarcodeInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void resolveBarcode(barcodeInput);}}} placeholder="Scan barcode USB lalu Enter"/></label><button className="so-btn" onClick={()=>void openCameraScanner()}><ScanLine size={14}/> Kamera HP</button><label><Search size={14}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cari nama obat, kode, batch..."/></label><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="semua">Semua batch</option><option value="selisih">Ada selisih</option><option value="belum">Belum dihitung</option><option value="sudah">Sudah dihitung</option></select><button className="so-btn" onClick={()=>void refreshSnapshot()} disabled={saving||selected.status!=="draft"}><RefreshCw size={14}/> Perbarui snapshot</button></div>
   {scanNotice&&<div className="so-posted"><CheckCircle2/> {scanNotice}</div>}
   <div className="so-table-wrap"><table><thead><tr><th>No.</th><th>Obat / BMHP & batch</th><th>ED</th><th>Saldo sistem</th><th>Fisik hasil hitung</th><th>Selisih</th><th>Catatan</th><th>Status</th></tr></thead><tbody>{visible.map((x,i)=>{const it=one(x.inventory_items),b=one(x.inventory_batches),d=x.counted_at?num(x.physical_quantity)-num(x.system_quantity):null;return <tr key={x.id}><td>{i+1}</td><td><b>{it?.item_name||"Item tidak ditemukan"}</b><small>{it?.item_code||"Tanpa kode"} · Batch {b?.batch_number||"—"}</small></td><td>{b?.expiry_date||"—"}</td><td className="numeric">{fmt(num(x.system_quantity))} {x.unit}</td><td>{selected.status==="draft"&&canCount?<input className="so-qty" type="number" min="0" step="0.001" value={x.counted_at?String(x.physical_quantity):""} placeholder="Masukkan fisik" onChange={e=>{const v=e.target.value;if(v==="")return;const n=Number(v);if(Number.isFinite(n)&&n>=0)void updateLine(x,{physical_quantity:n});}}/>:<b>{x.counted_at?fmt(num(x.physical_quantity)):"Belum dihitung"}</b>}</td><td className={"numeric "+(d===null?"":d<0?"negative":d>0?"positive":"")}>{d===null?"—":(d>0?"+":"")+fmt(d)}</td><td>{selected.status==="draft"&&canCount?<input className="so-note" defaultValue={x.line_notes||""} placeholder="Alasan selisih..." onBlur={e=>{if(e.target.value!==(x.line_notes||""))void updateLine(x,{line_notes:e.target.value});}}/>:x.line_notes||"—"}</td><td><span className={x.counted_at?"so-counted":"so-uncounted"}>{x.counted_at?"Dihitung":"Belum"}</span></td></tr>})}{!visible.length&&<tr><td colSpan={8} className="so-empty">Tidak ada batch pada filter ini.</td></tr>}</tbody></table></div>
   <div className="so-bottom"><span><ShieldCheck size={14}/> Snapshot saldo dibandingkan ulang saat posting. Jika ada transaksi baru setelah snapshot, posting ditolak agar selisih tidak salah.</span><div>{selected.status==="draft"&&canPost&&<><button className="so-btn danger" onClick={()=>void cancelSession()} disabled={saving}>Batalkan sesi</button><button className="so-btn primary" onClick={()=>void postSession()} disabled={saving||!lines.length||totals.counted!==lines.length}>{saving?"Memproses...":<><LockKeyhole size={14}/> Sahkan & posting</>}</button></>}</div></div>
   {selected.status==="posted"&&<div className="so-posted"><CheckCircle2/> Sudah diposting ke kartu stok pada {selected.posted_at?new Date(selected.posted_at).toLocaleString("id-ID"):"—"}. Sesi terkunci dan tidak dapat diedit.</div>}
   <div className="so-signatures"><div>Petugas Penghitung<br/><br/><br/>(....................................)</div><div>Mengetahui / Mengesahkan<br/><br/><br/>(....................................)</div></div>
  </section>}
  {cameraOpen&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"><div className="w-full max-w-lg rounded-2xl bg-white p-4 text-slate-900"><div className="mb-3 flex items-center justify-between"><b>Scan barcode produk</b><button className="so-btn" onClick={()=>void closeCameraScanner()}>Tutup</button></div><div id="so-barcode-reader" className="min-h-64 overflow-hidden rounded-xl bg-slate-100"/></div></div>}
  <section className="so-audit-note"><b>Kontrol integritas:</b> hasil hitung disimpan terpisah dari ledger. Posting hanya dapat dilakukan administrator/apoteker, membuat transaksi penyesuaian untuk selisih nonnol, dan mengunci sesi. Transaksi lama tidak dihapus. Penyesuaian tetap mengikuti SOP Puskesmas dan ketentuan daerah.</section>
  <footer className="so-footer">SENAPHARM · UPTD PUSKESMAS SENAYANG <span>Stock Reconciliation · Immutable ledger posting</span></footer>
 </main>;
}
