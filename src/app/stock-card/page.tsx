"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import {ArrowLeft,FileSpreadsheet,Printer,RefreshCw,Search,ShieldCheck,Package,AlertTriangle,CheckCircle2,Warehouse} from "lucide-react";
import {createClient} from "@/lib/supabase/client";
import ThemeToggle from "@/components/ThemeToggle";
import "./stock-card.css";
type Location={id:string;name:string;location_type:string|null};
type Item={id:string;item_name:string;item_code:string|null;item_type:string|null;dosage_form:string|null;strength:string|null;base_unit:string};
type Batch={id:string;item_id:string;batch_number:string;expiry_date:string|null};
type Tx={id:string;transaction_date:string;transaction_type:string;quantity_delta:number|string;unit:string;source_type:string|null;source_id:string|null;notes:string|null;created_by:string|null;created_at:string;batch_id:string|null};
type Row=Tx&{running:number;batch:string;expiry:string;document:string;officer:string};
const db=createClient(),num=(x:number|string)=>Number(x||0);
const day=(x:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(x));
const today=day(new Date().toISOString()),monthStart=today.slice(0,8)+"01";
const fmt=(x:number)=>x.toLocaleString("id-ID",{maximumFractionDigits:3});
const dateFmt=(x:string)=>new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",day:"2-digit",month:"short",year:"numeric"}).format(new Date(x));
export default function StockCardPage(){
 const router=useRouter();
 const[facility,setFacility]=useState(""),[locations,setLocations]=useState<Location[]>([]),[items,setItems]=useState<Item[]>([]),[batches,setBatches]=useState<Batch[]>([]);
 const[location,setLocation]=useState(""),[item,setItem]=useState(""),[batch,setBatch]=useState(""),[from,setFrom]=useState(monthStart),[to,setTo]=useState(today),[search,setSearch]=useState(""),[movement,setMovement]=useState("all");
 const[transactions,setTransactions]=useState<Tx[]>([]),[docs,setDocs]=useState<Record<string,string>>({}),[people,setPeople]=useState<Record<string,string>>({});
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const bootstrap=useCallback(async()=>{
  setLoading(true);const{data:{user}}=await db.auth.getUser();if(!user){router.replace("/");return;}
  const{data:p,error:e}=await db.from("profiles").select("facility_id,role,active").eq("id",user.id).single();
  if(e||!p?.active||!["admin","apoteker","petugas_gudang","viewer"].includes(p.role)){setError("Akun tidak memiliki akses kartu stok.");setLoading(false);return;}
  setFacility(p.facility_id);
  const[l,i,b]=await Promise.all([
   db.from("stock_locations").select("id,name,location_type").eq("facility_id",p.facility_id).eq("is_active",true).order("name"),
   db.from("inventory_items").select("id,item_name,item_code,item_type,dosage_form,strength,base_unit").eq("facility_id",p.facility_id).eq("is_active",true).order("item_name"),
   db.from("inventory_batches").select("id,item_id,batch_number,expiry_date").eq("facility_id",p.facility_id).order("expiry_date")
  ]);
  if(l.error||i.error||b.error)setError(l.error?.message||i.error?.message||b.error?.message||"Gagal memuat data.");
  const ls=(l.data||[]) as Location[];setLocations(ls);setItems((i.data||[]) as Item[]);setBatches((b.data||[]) as Batch[]);if(ls.length)setLocation(v=>v||ls[0].id);setLoading(false);
 },[router]);
 useEffect(()=>{const timer=window.setTimeout(()=>{void bootstrap()},0);return()=>window.clearTimeout(timer)},[bootstrap]);
 const selected=items.find(x=>x.id===item),selectedLocation=locations.find(x=>x.id===location),batchOptions=batches.filter(x=>x.item_id===item);
 const load=useCallback(async()=>{
  if(!facility||!location||!item||!from||!to||from>to){setTransactions([]);return;}
  setBusy(true);setError("");setNotice("");
  const all:Tx[]=[];let offset=0;
  while(true){
   let q=db.from("inventory_transactions").select("id,transaction_date,transaction_type,quantity_delta,unit,source_type,source_id,notes,created_by,created_at,batch_id")
    .eq("facility_id",facility).eq("location_id",location).eq("item_id",item)
    .lt("transaction_date",new Date(new Date(to+"T00:00:00+07:00").getTime()+86400000).toISOString())
    .order("transaction_date",{ascending:true}).order("created_at",{ascending:true}).range(offset,offset+999);
   if(batch)q=q.eq("batch_id",batch);
   const{data,error:e}=await q;if(e){setError("Gagal memuat ledger: "+e.message);setBusy(false);return;}
   const part=(data||[]) as Tx[];all.push(...part);if(part.length<1000)break;offset+=1000;
  }
  setTransactions(all);
  const ids=[...new Set(all.flatMap(x=>x.source_id?[x.source_id]:[]))],uids=[...new Set(all.flatMap(x=>x.created_by?[x.created_by]:[]))];
  const[dr,pr]=await Promise.all([
   ids.length?db.from("receipt_documents").select("id,document_number,source_name").eq("facility_id",facility).in("id",ids):Promise.resolve({data:[],error:null}),
   uids.length?db.from("profiles").select("id,full_name").eq("facility_id",facility).in("id",uids):Promise.resolve({data:[],error:null})
  ]);
  const dm:Record<string,string>={},pm:Record<string,string>={};
  (dr.data||[]).forEach((x:{id:string;document_number:string;source_name:string|null})=>dm[x.id]=[x.document_number,x.source_name].filter(Boolean).join(" · "));
  (pr.data||[]).forEach((x:{id:string;full_name:string|null})=>pm[x.id]=x.full_name||"Petugas");
  setDocs(dm);setPeople(pm);setBusy(false);
 },[facility,location,item,batch,from,to]);
 useEffect(()=>{const timer=window.setTimeout(()=>{void load()},0);return()=>window.clearTimeout(timer)},[load]);
 const ledger=useMemo(()=>{
  let bal=0,ins=0,outs=0;const out:Row[]=[];
  for(const t of transactions){const d=day(t.transaction_date),delta=num(t.quantity_delta);if(d<from){bal+=delta;continue;}if(d>to)continue;bal+=delta;if(delta>0)ins+=delta;if(delta<0)outs+=Math.abs(delta);
   const b=batches.find(x=>x.id===t.batch_id);
   out.push({...t,running:bal,batch:b?.batch_number||"—",expiry:b?.expiry_date||"—",document:(t.source_id&&docs[t.source_id])||t.notes||t.source_type?.replaceAll("_"," ")||"—",officer:(t.created_by&&people[t.created_by])||(t.created_by?"ID "+t.created_by.slice(0,8):"—")});
  }
  const opening=bal-out.reduce((s,r)=>s+num(r.quantity_delta),0);
  return{rows:out,opening,ins,outs,ending:bal};
 },[transactions,batches,docs,people,from,to]);
 const rows=useMemo(()=>{const s=search.trim().toLowerCase();return ledger.rows.filter(r=>(movement==="all"||(movement==="in"&&num(r.quantity_delta)>0)||(movement==="out"&&num(r.quantity_delta)<0))&&(!s||[r.document,r.batch,r.officer,r.transaction_type,r.notes||""].some(x=>x.toLowerCase().includes(s))))},[ledger.rows,search,movement]);
 const batchHealth=useMemo(()=>batchOptions.filter(b=>!batch||b.id===batch).map(b=>{const balance=transactions.filter(t=>t.batch_id===b.id).reduce((n,t)=>n+num(t.quantity_delta),0);const expiry=b.expiry_date;const days=expiry?Math.ceil((new Date(expiry+"T00:00:00+07:00").getTime()-new Date(today+"T00:00:00+07:00").getTime())/86400000):null;const state=balance<0?"negative":balance===0?"empty":days===null?"no-expiry":days<0?"expired":days<=30?"critical":days<=90?"warning":"safe";return{...b,balance,days,state}}).filter(b=>b.balance!==0||b.state==="expired"||b.state==="critical"||b.state==="warning"),[batchOptions,transactions]);
 const anomalies=useMemo(()=>ledger.rows.filter(r=>r.running<0||num(r.quantity_delta)<0&&r.running<0),[ledger.rows]);
 const lastTransaction=ledger.rows.length?ledger.rows[ledger.rows.length-1]:null;
 function setPeriod(preset:string){const end=new Date(today+"T00:00:00+07:00");let start=new Date(end);if(preset==="7d")start.setDate(start.getDate()-6);else if(preset==="30d")start.setDate(start.getDate()-29);else if(preset==="90d")start.setDate(start.getDate()-89);else start=new Date(end.getFullYear(),end.getMonth(),1);setFrom(day(start.toISOString()));setTo(today);}
 function exportCsv(){
  if(!selected||!selectedLocation)return;
  const data=[["UPTD PUSKESMAS SENAYANG","KARTU STOK OBAT / BMHP"],["Lokasi",selectedLocation.name,"Barang",selected.item_name],["Kode",selected.item_code||"—","Satuan",selected.base_unit],["Periode",from+" s.d. "+to],[],["Tanggal","No. Bukti/Keterangan","ID Transaksi","Batch","ED","Masuk","Keluar","Saldo","Petugas"],["","SALDO AWAL PERIODE","","","","","",ledger.opening,""],...ledger.rows.map(r=>[day(r.transaction_date),r.document,r.id,r.batch,r.expiry,num(r.quantity_delta)>0?num(r.quantity_delta):"",num(r.quantity_delta)<0?Math.abs(num(r.quantity_delta)):"",r.running,r.officer])];
  const csv="\uFEFF"+data.map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(";")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})),a=document.createElement("a");a.href=url;a.download="kartu-stok-"+selected.item_name.toLowerCase().replace(/[^a-z0-9]+/g,"-")+"-"+from+"-"+to+".csv";a.click();URL.revokeObjectURL(url);setNotice("Ekspor CSV kompatibel Excel berhasil disiapkan.");
 }
 if(loading)return <div className="sc-loading"><span/> Menyiapkan kartu stok digital...</div>;
 return <main className="sc-page">
  <header className="sc-header"><div className="sc-brandline"><span className="sc-brandmark"><Package size={17}/></span><b>SENAPHARM</b><i/> INVENTORY CONTROL</div><div className="sc-header-row"><div><span className="sc-kicker">ADMINISTRASI PERSEDIAAN / LEDGER</span><h1>Kartu Stok Digital</h1><p>Riwayat mutasi dan saldo berjalan dari transaksi persediaan yang tercatat.</p></div><div className="sc-actions"><span className="sc-secure"><ShieldCheck size={15}/> DATA TERLACAK</span><ThemeToggle/><button className="sc-btn sc-quiet" onClick={()=>router.push("/dashboard")}><ArrowLeft size={15}/> Dashboard</button></div></div></header>
  {error&&<div className="sc-alert sc-error"><AlertTriangle size={16}/>{error}</div>}{notice&&<div className="sc-alert sc-success"><CheckCircle2 size={16}/>{notice}</div>}
  <section className="sc-panel"><div className="sc-panel-head"><div><span className="sc-kicker">PENELUSURAN</span><h2>Filter kartu stok</h2></div><button className="sc-link" onClick={()=>{setBatch("");setSearch("");setMovement("all");setFrom(monthStart);setTo(today)}}><RefreshCw size={13}/> Reset filter</button></div>
   <div className="sc-period-presets"><span>Periode cepat</span><button type="button" onClick={()=>setPeriod("7d")}>7 hari</button><button type="button" onClick={()=>setPeriod("30d")}>30 hari</button><button type="button" onClick={()=>setPeriod("90d")}>90 hari</button><button type="button" onClick={()=>setPeriod("month")}>Bulan ini</button></div>
   <div className="sc-filters">
    <label className="wide">Lokasi penyimpanan<select value={location} onChange={e=>setLocation(e.target.value)}><option value="">Pilih lokasi</option>{locations.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    <label className="wide">Obat / BMHP<select value={item} onChange={e=>{setItem(e.target.value);setBatch("")}}><option value="">Pilih barang</option>{items.map(x=><option key={x.id} value={x.id}>{x.item_name}{x.strength?" · "+x.strength:""}{x.dosage_form?" · "+x.dosage_form:""}</option>)}</select></label>
    <label>Batch / nomor lot<select value={batch} onChange={e=>setBatch(e.target.value)} disabled={!item}><option value="">Semua batch</option>{batchOptions.map(x=><option key={x.id} value={x.id}>{x.batch_number} · ED {x.expiry_date||"—"}</option>)}</select></label>
    <label>Dari tanggal<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label>
    <label>Sampai tanggal<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></label>
   </div><div className="sc-filter-foot"><span>Saldo awal dihitung dari seluruh transaksi sebelum periode.</span><button className="sc-btn sc-primary" onClick={()=>void load()} disabled={!item||!location||busy}>{busy?<RefreshCw className="sc-spin" size={14}/>:<Search size={14}/>} Tampilkan kartu stok</button></div>
  </section>
  {selected&&selectedLocation?<><section className="sc-summary">
   <article><span>Saldo awal periode</span><b>{fmt(ledger.opening)} <small>{selected.base_unit}</small></b></article><article><span>Total masuk</span><b className="positive">{fmt(ledger.ins)} <small>{selected.base_unit}</small></b></article><article><span>Total keluar</span><b className="negative">{fmt(ledger.outs)} <small>{selected.base_unit}</small></b></article><article><span>Saldo akhir periode</span><b>{fmt(ledger.ending)} <small>{selected.base_unit}</small></b></article>
  </section><section className="sc-panel sc-ledger">
   <div className="sc-ledger-head"><div><span className="sc-kicker">BUKU MUTASI PERSEDIAAN</span><h2>{selected.item_name}</h2><p>{[selected.item_code,selected.strength,selected.dosage_form,selectedLocation.name].filter(Boolean).join(" · ")}</p></div><div className="sc-actions"><button className="sc-btn sc-quiet" onClick={exportCsv}><FileSpreadsheet size={14}/> Ekspor Excel</button><button className="sc-btn sc-primary" onClick={()=>window.print()}><Printer size={14}/> Cetak / PDF</button></div></div>
   <div className="sc-print-meta"><b>UPTD PUSKESMAS SENAYANG · KABUPATEN LINGGA</b><h2>KARTU STOK OBAT / BMHP</h2><div>Barang: {selected.item_name} · Kode: {selected.item_code||"—"} · Satuan: {selected.base_unit}</div><div>Lokasi: {selectedLocation.name} · Periode: {from} s.d. {to} · Batch: {batch?batchOptions.find(x=>x.id===batch)?.batch_number:"Semua batch"}</div></div>
   <div className="sc-table-toolbar"><label><Search size={14}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari dokumen, batch, petugas..."/>{search&&<button type="button" className="sc-clear-search" onClick={()=>setSearch("")} aria-label="Hapus pencarian">×</button>}</label><select aria-label="Filter jenis mutasi" value={movement} onChange={e=>setMovement(e.target.value)}><option value="all">Semua mutasi</option><option value="in">Stok masuk</option><option value="out">Stok keluar</option></select><span>{rows.length} dari {ledger.rows.length} transaksi</span></div>
   <div className="sc-table-wrap"><table><thead><tr><th rowSpan={2}>Tanggal</th><th rowSpan={2}>No. Bukti / Keterangan</th><th rowSpan={2}>ID Transaksi</th><th rowSpan={2}>Batch / ED</th><th colSpan={2}>Mutasi</th><th rowSpan={2}>Saldo</th><th rowSpan={2}>Petugas</th></tr><tr><th>Masuk</th><th>Keluar</th></tr></thead><tbody>
    <tr className="opening"><td>{from}</td><td colSpan={5}>SALDO AWAL PERIODE</td><td>{fmt(ledger.opening)}</td><td>—</td></tr>
    {busy?<tr><td colSpan={8} className="empty">Memuat transaksi...</td></tr>:rows.length?rows.map(r=><tr key={r.id}><td>{dateFmt(r.transaction_date)}<small>Dicatat {new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit"}).format(new Date(r.created_at))} WIB</small></td><td><b>{r.document}</b><small>{r.transaction_type.replaceAll("_"," ")} · {r.source_type||"transaksi"}</small></td><td className="sc-id-cell"><code title={r.id}>{r.id}</code></td><td><b>{r.batch}</b><small>ED: {r.expiry}</small></td><td className="positive">{num(r.quantity_delta)>0?fmt(num(r.quantity_delta)):"—"}</td><td className="negative">{num(r.quantity_delta)<0?fmt(Math.abs(num(r.quantity_delta))):"—"}</td><td className="balance">{fmt(r.running)}</td><td>{r.officer}</td></tr>):<tr><td colSpan={8} className="empty">Belum ada transaksi pada periode ini.</td></tr>}
   </tbody><tfoot><tr><td colSpan={4}>TOTAL MUTASI PERIODE</td><td>{fmt(ledger.ins)}</td><td>{fmt(ledger.outs)}</td><td>{fmt(ledger.ending)}</td><td>Saldo akhir</td></tr></tfoot></table></div>
   <div className="sc-ledger-foot"><span><ShieldCheck size={13}/> Saldo dihitung dari ledger transaksi database. ID petugas tersedia untuk penelusuran.</span><span>Dicetak: {new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Jakarta"}).format(new Date())} WIB</span></div>
   <div className="sc-regulatory"><b>Dasar administrasi:</b> Permenkes Nomor 74 Tahun 2016 tentang Standar Pelayanan Kefarmasian di Puskesmas sebagaimana diubah dengan Permenkes Nomor 26 Tahun 2020. Pencatatan, pelaporan, pengarsipan, pengendalian, dan evaluasi tetap dilaksanakan sesuai SOP serta kebijakan pemerintah daerah yang berlaku.</div><div className="sc-signatures"><div>Petugas Farmasi<br/><br/><br/>(....................................)</div><div>Mengetahui,<br/>Penanggung Jawab Farmasi<br/><br/>(....................................)</div></div>
  <section className="sc-panel sc-batch-monitor"><div className="sc-panel-head"><div><span className="sc-kicker">PENGAWASAN PERSEDIAAN</span><h2>Monitoring batch & kedaluwarsa</h2><p>Saldo batch dihitung dari ledger lokasi terpilih hingga tanggal akhir periode; status ED mengikuti tanggal hari ini.</p></div><span className="sc-monitor-count">{batchHealth.length} batch</span></div><div className="sc-batch-grid">{batchHealth.length?batchHealth.map(b=><article key={b.id} className={'sc-batch-card state-'+b.state}><div><b>{b.batch_number}</b><span className="sc-batch-state">{b.state==="negative"?"Saldo negatif":b.state==="expired"?"Kedaluwarsa":b.state==="critical"?"ED ≤ 30 hari":b.state==="warning"?"ED ≤ 90 hari":b.state==="no-expiry"?"ED belum dicatat":b.state==="empty"?"Saldo nol":"Aman"}</span></div><strong>{fmt(b.balance)} <small>{selected.base_unit}</small></strong><footer>ED: {b.expiry_date?dateFmt(b.expiry_date):"Belum tersedia"}{b.days!==null&&b.days>=0?<span>{b.days} hari lagi</span>:b.days!==null?<span>Lewat {Math.abs(b.days)} hari</span>:null}</footer></article>):<div className="sc-monitor-empty">Belum ada batch dengan saldo atau status ED yang perlu ditampilkan.</div>}</div></section>
  <section className="sc-panel sc-anomaly-panel"><div className="sc-panel-head"><div><span className="sc-kicker">KONTROL INTEGRITAS LEDGER</span><h2>Deteksi saldo tidak wajar</h2><p>Pemeriksaan berbasis saldo berjalan; bukan koreksi transaksi otomatis.</p></div><span className={'sc-monitor-count '+(anomalies.length?'has-alert':'')}>{anomalies.length} temuan</span></div>{anomalies.length?<div className="sc-anomaly-list">{anomalies.map(r=><article key={r.id}><AlertTriangle size={16}/><div><b>Saldo berjalan negatif setelah transaksi</b><span>{dateFmt(r.transaction_date)} · Batch {r.batch} · {r.document}</span></div><strong>{fmt(r.running)} {selected.base_unit}</strong></article>)}</div>:<div className="sc-all-clear"><CheckCircle2 size={17}/> Tidak ditemukan saldo berjalan negatif pada periode yang ditampilkan.</div>}</section>
  </section></>:<section className="sc-empty-state"><Warehouse size={26}/><h2>Pilih barang untuk melihat kartu stok</h2><p>Tentukan lokasi penyimpanan dan obat/BMHP untuk menampilkan saldo awal, mutasi, batch, ED, dan saldo berjalan.</p></section>}
  <section className="sc-regulations"><div><span className="sc-kicker">REFERENSI REGULASI</span><h2>Landasan pengelolaan persediaan farmasi</h2><p>Modul ini mendukung pencatatan dan penelusuran persediaan. Penerapan operasional tetap mengikuti SOP Puskesmas, arahan Dinas Kesehatan, serta ketentuan yang berlaku.</p></div><ul><li><b>Permenkes 74 Tahun 2016 jo. Permenkes 26 Tahun 2020</b><span>Standar Pelayanan Kefarmasian di Puskesmas — pengelolaan, pencatatan, pelaporan, pengarsipan, pengendalian, pemantauan dan evaluasi.</span><a href="https://jdih.kemkes.go.id/documents/peraturan-menteri-kesehatan-nomor-74-tahun-2016" target="_blank" rel="noreferrer">Buka JDIH Kemenkes ↗</a></li><li><b>Permenkes 19 Tahun 2024</b><span>Penyelenggaraan Pusat Kesehatan Masyarakat.</span><a href="https://jdih.kemkes.go.id/documents/peraturan-menteri-kesehatan-nomor-19-tahun-2024" target="_blank" rel="noreferrer">Buka JDIH Kemenkes ↗</a></li></ul><small>Catatan: tampilan digital ini bukan pernyataan bahwa format elektronik otomatis menggantikan seluruh formulir, tanda tangan, arsip, atau dokumen yang diwajibkan SOP/ketentuan daerah.</small></section><footer className="sc-footer">SENAPHARM · UPTD PUSKESMAS SENAYANG <span>Digital Stock Ledger · Audit trail enabled</span></footer>
 </main>;
}
