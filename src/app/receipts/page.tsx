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
type OcrRow={line_number:number;raw:string;name:string;batch:string;expiry:string;quantity:string;unit:string;item_id:string|null;form:string;unit_price:string;total_price:string;funding:string;verified:boolean;editing?:boolean};
type Line={id:string;line_number:number;document_item_name:string;document_batch_number:string|null;document_expiry_date:string|null;document_quantity:number;physical_quantity:number|null;unit:string;item_id:string|null;physical_batch_number:string|null;physical_expiry_date:string|null;physical_item_confirmed:boolean;physical_quantity_confirmed:boolean;verification_note:string|null};
const db=createClient();

const today=new Date().toISOString().slice(0,10);
// Kontrak kolom SBBK resmi: No | No. Batch | Nama Obat/Barang | Sediaan | Expired | Jumlah Distribusi | Harga Satuan (Rp) | Jumlah (Rp) | Sumber Dana.
function normalizeMedicineName(value:string){return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/\b(tab|tablet|kap|kapsul|inj|injeksi|mg|ml)\b/g," ").replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");}
function matchMasterItem(value:string,items:Item[]){const q=normalizeMedicineName(value);if(!q)return null;let best:Item|null=null,bestScore=0;for(const item of items){const n=normalizeMedicineName(item.item_name+" "+(item.strength||""));const a=new Set(q.split(" ")),b=new Set(n.split(" "));const overlap=[...a].filter(x=>b.has(x)).length;const score=overlap/Math.max(a.size,b.size,1);if(n===q)return {item,score:1};if((n.includes(q)||q.includes(n))&&Math.min(n.length,q.length)>=5&&score>bestScore){best=item;bestScore=Math.max(score,.82);}else if(score>bestScore){best=item;bestScore=score;}}return best&&bestScore>=.55?{item:best,score:bestScore}:null;}
function validateOcrRow(row:OcrRow,items:Item[],rows:OcrRow[],index:number){
 const errors:string[]=[],warnings:string[]=[];
 if(!row.name.trim())errors.push("Nama obat/barang belum terbaca");
 const selectedItem=row.item_id?items.find(x=>x.id===row.item_id):undefined;const match=selectedItem?{item:selectedItem,score:1}:matchMasterItem(row.name,items);
 if(!row.item_id)errors.push(match?"Pilih master yang disarankan":"Belum cocok dengan master obat/BMHP");
 if(!row.batch.trim())errors.push("Nomor batch kosong");
 else if(!/^[A-Z0-9][A-Z0-9./-]{2,24}$/i.test(row.batch.trim()))errors.push("Format nomor batch mencurigakan; cocokkan dengan dokumen");
 if(!row.form.trim())errors.push("Sediaan kosong");
 if(!row.expiry)errors.push("Tanggal ED belum terbaca sebagai tanggal lengkap; periksa dokumen asli");
 else if(row.expiry<today)errors.push("Tanggal kedaluwarsa sudah lewat");
 if(!row.quantity.trim()||!Number.isFinite(Number(row.quantity))||Number(row.quantity)<=0)errors.push("Jumlah distribusi harus lebih dari 0");
 else if(!Number.isInteger(Number(row.quantity)))errors.push("Jumlah distribusi harus bilangan utuh; periksa kemungkinan pemisah ribuan terbaca sebagai desimal");
 if(!row.unit_price.trim()||!Number.isFinite(Number(row.unit_price))||Number(row.unit_price)<=0)errors.push("Harga satuan belum valid");
 if(!row.total_price.trim()||!Number.isFinite(Number(row.total_price))||Number(row.total_price)<=0)errors.push("Jumlah rupiah belum valid");
 if(row.quantity&&row.unit_price&&row.total_price){const expected=Number(row.quantity)*Number(row.unit_price),actual=Number(row.total_price);if(Number.isFinite(expected)&&Math.abs(expected-actual)>Math.max(2,expected*.005))errors.push("Jumlah (Rp) tidak sesuai hasil Jumlah Distribusi × Harga Satuan; periksa digit dan pemisah angka");}
 if(!row.funding.trim())errors.push("Sumber dana kosong");
 const duplicate=rows.some((other,i)=>i!==index&&other.batch.trim().toLowerCase()===row.batch.trim().toLowerCase()&&normalizeMedicineName(other.name)===normalizeMedicineName(row.name)&&row.batch.trim()!=="");
 if(duplicate)errors.push("Duplikasi nama obat dan nomor batch");
 if(match&&match.score<.8)warnings.push("Kecocokan master perlu dipastikan ("+Math.round(match.score*100)+"%)");
 const total=9,passed=Math.max(0,total-errors.length),score=Math.max(0,Math.round((passed/total)*100)-(warnings.length*5));
 return {errors,warnings,score,match:match?.item||null,matchScore:match?.score||0};
}

function extractSbbkMetadata(text:string){
 const clean=text.replace(/\r/g,"");
 const pick=(patterns:RegExp[])=>{for(const re of patterns){const m=clean.match(re);if(m?.[1])return m[1].replace(/\s+/g," ").trim();}return "";};
 const documentNumber=pick([/(?:No\.?\s*(?:Dokumen|SBBK|Surat)|Nomor\s*(?:Dokumen|SBBK|Surat))\s*[:.]?\s*([A-Z0-9][A-Z0-9./_-]{4,})/i,/(\d{2,}\/SBBK[-/][A-Z0-9./_-]+)/i]);
 const dateRaw=pick([/(?:Tanggal\s*(?:Dokumen|SBBK|Surat)?|Tgl\.?\s*(?:Dokumen|SBBK)?)\s*[:.]?\s*(\d{1,2}[\s/-]+[A-Za-z]+[\s/-]+\d{4}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{4}[-/]\d{1,2}[-/]\d{1,2})/i]);
 let documentDate="";if(dateRaw){const months:Record<string,string>={januari:"01",februari:"02",maret:"03",april:"04",mei:"05",juni:"06",juli:"07",agustus:"08",september:"09",oktober:"10",november:"11",desember:"12"};const d=dateRaw.toLowerCase().match(/^(\d{1,2})[\s/-]+([a-z]+)[\s/-]+(\d{4})$/);if(d&&months[d[2]])documentDate=d[3]+"-"+months[d[2]]+"-"+d[1].padStart(2,"0");else{const n=dateRaw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);const iso=dateRaw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);if(n)documentDate=n[3]+"-"+n[2].padStart(2,"0")+"-"+n[1].padStart(2,"0");else if(iso)documentDate=iso[1]+"-"+iso[2].padStart(2,"0")+"-"+iso[3].padStart(2,"0");}}
 const sourceName=pick([/(?:Sumber|Instansi|Dari|Pengirim)\s*[:.]\s*([^\n]{5,100})/i,/(UPTD\s+Balai\s+Pengelola\s+Farmasi[^\n]{0,90})/i,/(Dinas\s+Kesehatan[^\n]{0,90})/i]);
 return {documentNumber,documentDate,sourceName};
}
export default function ReceiptsPage(){
 const router=useRouter(),videoRef=useRef<HTMLVideoElement>(null),streamRef=useRef<MediaStream|null>(null);
 const [userId,setUserId]=useState(""),[facility,setFacility]=useState(""),[role,setRole]=useState(""),[locations,setLocations]=useState<Location[]>([]),[items,setItems]=useState<Item[]>([]),[receipts,setReceipts]=useState<Receipt[]>([]),[selected,setSelected]=useState<Receipt|null>(null),[lines,setLines]=useState<Line[]>([]);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[query,setQuery]=useState(""),[showHistory,setShowHistory]=useState(false);
 const [file,setFile]=useState<File|null>(null),[ocrText,setOcrText]=useState(""),[ocrBusy,setOcrBusy]=useState(false),[ocrProgress,setOcrProgress]=useState(0),[ocrProgressTotal,setOcrProgressTotal]=useState(0),[ocrRows,setOcrRows]=useState<OcrRow[]>([]),[docNo,setDocNo]=useState(""),[docDate,setDocDate]=useState(today),[source,setSource]=useState(""),[location,setLocation]=useState("");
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
 useEffect(()=>()=>{streamRef.current?.getTracks().forEach(t=>t.stop())},[]);
 type OcrWord={text:string;confidence?:number;bbox:{x0:number;y0:number;x1:number;y1:number}};
 function cleanOcrCell(words:OcrWord[]){return words.sort((a,b)=>((a.bbox.y0+a.bbox.y1)-(b.bbox.y0+b.bbox.y1))||a.bbox.x0-b.bbox.x0).map(w=>w.text.trim().replace(/^[|?:;]+|[|?:;]+$/g,"")).filter(Boolean).join(" ").replace(/\s+/g," ").trim();}
 function parseExpiryCell(value:string){
  const v=value.trim().replace(/[|]/g,"").replace(/\s+/g,"");
  const serial=Number(v);if(/^\d{5}$/.test(v)&&serial>=30000&&serial<=60000){const d=new Date(Date.UTC(1899,11,30)+serial*86400000);return d.toISOString().slice(0,10);}
  const t=v.replaceAll("/","-").replaceAll(".","-");const p=t.split("-").filter(Boolean);
  if(p.length===3&&p[0].length===4){const y=Number(p[0]),mo=Number(p[1]),day=Number(p[2]);const d=new Date(Date.UTC(y,mo-1,day));return y>2000&&d.getUTCFullYear()===y&&d.getUTCMonth()===mo-1&&d.getUTCDate()===day?y+"-"+String(mo).padStart(2,"0")+"-"+String(day).padStart(2,"0"):"";}
  // Bulan/tahun saja (mis. 2027-11 atau 05/2027) tidak boleh diubah menjadi tanggal buatan.
  // Wajib ditinjau manusia sebelum disimpan ke kolom DATE.
  return "";
 }
 function numericCell(value:string){const t=value.replace(/[^0-9,.-]/g,"");if(t.includes(",")&&t.includes("."))return t.replaceAll(".","").replace(",",".");if(t.includes(","))return t.replace(",",".");if(t.includes(".")&&t.split(".").slice(1).every(x=>x.length===3))return t.replaceAll(".","");return t;}
 function wordsFromOcr(data:unknown){const d=data as {words?:OcrWord[];blocks?:Array<{paragraphs?:Array<{lines?:Array<{words?:OcrWord[]}>}>}>};return d.words||d.blocks?.flatMap(b=>b.paragraphs?.flatMap(p=>p.lines?.flatMap(l=>l.words||[])||[])||[])||[];}
 async function getOpenCv(){
  const win=window as Window & {cv?:unknown};// eslint-disable-next-line @typescript-eslint/no-explicit-any
  let cv:any=win.cv;
  if(!cv){let script=document.querySelector<HTMLScriptElement>('script[data-senapharm-opencv]');if(!script){script=document.createElement("script");script.src="/opencv.js";script.async=true;script.dataset.senapharmOpencv="true";document.head.appendChild(script);}await new Promise<void>((resolve,reject)=>{if(script!.dataset.loaded==="true"){resolve();return;}script!.addEventListener("load",()=>{script!.dataset.loaded="true";resolve();},{once:true});script!.addEventListener("error",()=>reject(new Error("OpenCV gagal dimuat.")),{once:true});});cv=win.cv;}
  if(cv instanceof Promise)cv=await cv;else if(!cv?.Mat)cv=await new Promise(resolve=>{cv.onRuntimeInitialized=()=>resolve(cv);});return cv;
 }
 async function rectifyPhotoCanvas(input:HTMLCanvasElement){
  try{const cv=await getOpenCv();const src=cv.imread(input),gray=new cv.Mat(),blur=new cv.Mat(),mask=new cv.Mat(),contours=new cv.MatVector(),hierarchy=new cv.Mat();cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);cv.GaussianBlur(gray,blur,new cv.Size(5,5),0);cv.threshold(blur,mask,125,255,cv.THRESH_BINARY);cv.findContours(mask,contours,hierarchy,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE);let best:number[][]|null=null,bestArea=0;
   for(let i=0;i<contours.size();i++){const contour=contours.get(i),area=cv.contourArea(contour);if(area<input.width*input.height*.28||area<bestArea){contour.delete();continue;}const approx=new cv.Mat();cv.approxPolyDP(contour,approx,.025*cv.arcLength(contour,true),true);if(approx.rows===4&&cv.isContourConvex(approx)){const pts:number[][]=[];for(let j=0;j<4;j++)pts.push([approx.data32S[j*2],approx.data32S[j*2+1]]);best=pts;bestArea=area;}approx.delete();contour.delete();}
   let output=input;if(best){const byY=[...best].sort((a,b)=>a[1]-b[1]);const top=byY.slice(0,2).sort((a,b)=>a[0]-b[0]),bottom=byY.slice(2).sort((a,b)=>a[0]-b[0]);const tl=top[0],tr=top[1],bl=bottom[0],br=bottom[1],ow=1600,oh=2260;const srcPts=cv.matFromArray(4,1,cv.CV_32FC2,[tl[0],tl[1],tr[0],tr[1],br[0],br[1],bl[0],bl[1]]),dstPts=cv.matFromArray(4,1,cv.CV_32FC2,[0,0,ow-1,0,ow-1,oh-1,0,oh-1]),matrix=cv.getPerspectiveTransform(srcPts,dstPts),warped=new cv.Mat();cv.warpPerspective(src,warped,matrix,new cv.Size(ow,oh),cv.INTER_CUBIC,cv.BORDER_CONSTANT,new cv.Scalar(255,255,255,255));output=document.createElement("canvas");output.width=ow;output.height=oh;cv.imshow(output,warped);srcPts.delete();dstPts.delete();matrix.delete();warped.delete();}
   src.delete();gray.delete();blur.delete();mask.delete();contours.delete();hierarchy.delete();return output;
  }catch{return input;}
 }
 async function detectSbbkRowBoundaries(page:HTMLCanvasElement){
  try{const cv=await getOpenCv(),src=cv.imread(page),gray=new cv.Mat(),binary=new cv.Mat(),horizontal=new cv.Mat();cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);cv.adaptiveThreshold(gray,binary,255,cv.ADAPTIVE_THRESH_MEAN_C,cv.THRESH_BINARY_INV,31,9);const kernel=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(Math.max(35,Math.round(page.width*.05)),1));cv.morphologyEx(binary,horizontal,cv.MORPH_OPEN,kernel);const pixels=horizontal.data as Uint8Array,fromX=Math.round(page.width*.02),toX=Math.round(page.width*.98),minCount=Math.round(page.width*.145),candidates:number[]=[];
   for(let y=Math.round(page.height*.2);y<Math.round(page.height*.98);y++){let count=0;const base=y*page.width;for(let x=fromX;x<toX;x++)if(pixels[base+x]>0)count++;if(count>=minCount)candidates.push(y);}
   const clusters:number[][]=[];for(const y of candidates){const last=clusters[clusters.length-1];if(last&&y-last[last.length-1]<=2)last.push(y);else clusters.push([y]);}const lines=clusters.map(c=>Math.round(c.reduce((n,v)=>n+v,0)/c.length));src.delete();gray.delete();binary.delete();horizontal.delete();kernel.delete();const dataLines=lines.slice(2);return dataLines.length>=4&&dataLines.length<=101?dataLines:[];
  }catch{return [];}
 }

 async function detectSbbkColumnBoundaries(page:HTMLCanvasElement){
  try{
   const cv=await getOpenCv(),src=cv.imread(page),gray=new cv.Mat(),binary=new cv.Mat(),vertical=new cv.Mat();
   cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);
   cv.adaptiveThreshold(gray,binary,255,cv.ADAPTIVE_THRESH_MEAN_C,cv.THRESH_BINARY_INV,31,9);
   const kernel=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(1,Math.max(40,Math.round(page.height*.075))));
   cv.morphologyEx(binary,vertical,cv.MORPH_OPEN,kernel);
   const pixels=vertical.data as Uint8Array,fromY=Math.round(page.height*.24),toY=Math.round(page.height*.98),minCount=Math.round((toY-fromY)*.42),candidates:number[]=[];
   for(let x=Math.round(page.width*.02);x<Math.round(page.width*.99);x++){let count=0;for(let y=fromY;y<toY;y++)if(pixels[y*page.width+x]>0)count++;if(count>=minCount)candidates.push(x);}
   const clusters:number[][]=[];for(const x of candidates){const last=clusters[clusters.length-1];if(last&&x-last[last.length-1]<=3)last.push(x);else clusters.push([x]);}
   const lines=clusters.map(c=>Math.round(c.reduce((a,v)=>a+v,0)/c.length));
   src.delete();gray.delete();binary.delete();vertical.delete();kernel.delete();
   return lines.length===10?lines.map(x=>x/page.width):[];
  }catch{return [];}
 }

 async function recognize(source:CanvasImageSource,width:number,height:number,pageNo:number,photo:boolean,worker:Awaited<ReturnType<typeof import("tesseract.js").createWorker>>,structured:OcrRow[],pages:string[]){
  const original=document.createElement("canvas");original.width=width;original.height=height;const originalCtx=original.getContext("2d");if(!originalCtx)throw new Error("Canvas tidak tersedia.");originalCtx.fillStyle="#fff";originalCtx.fillRect(0,0,width,height);originalCtx.drawImage(source,0,0,width,height);
  const page=photo?await rectifyPhotoCanvas(original):original;const pageWidth=page.width,pageHeight=page.height;await worker.setParameters({tessedit_pageseg_mode:3 as unknown as import("tesseract.js").PSM,preserve_interword_spaces:"1",user_defined_dpi:"300"});const fullPageRead=await worker.recognize(page);const fullPageText=fullPageRead.data.text||"";
  const detectedLines=await detectSbbkRowBoundaries(page);let rowBoundaries=detectedLines;
  if(rowBoundaries.length<4){const numberCanvas=document.createElement("canvas");numberCanvas.width=Math.max(1,Math.round(pageWidth*.065*3));numberCanvas.height=Math.round(pageHeight*.67*3);const numberCtx=numberCanvas.getContext("2d");if(!numberCtx)throw new Error("Area nomor tabel tidak tersedia.");numberCtx.drawImage(page,Math.round(pageWidth*.015),Math.round(pageHeight*.28),Math.round(pageWidth*.065),Math.round(pageHeight*.67),0,0,numberCanvas.width,numberCanvas.height);await worker.setParameters({tessedit_pageseg_mode:6 as unknown as import("tesseract.js").PSM,preserve_interword_spaces:"1",user_defined_dpi:"300"});const numberRead=await worker.recognize(numberCanvas);const tokens=(numberRead.data.text||"").match(/\b\d{1,3}\b/g)||[];const count=Math.max(0,...tokens.map(Number).filter(n=>n>=1&&n<=100));if(count>=3){const top=Math.round(pageHeight*.292),bottom=Math.round(pageHeight*.95),step=(bottom-top)/count;rowBoundaries=Array.from({length:count+1},(_,i)=>Math.round(top+i*step));}else{pages.push("HALAMAN "+pageNo+"\nBatas baris tabel tidak dapat dikenali.");return;}}
  const rowCount=rowBoundaries.length-1;setOcrProgress(0);setOcrProgressTotal(rowCount);
  // Golden SBBK layout (after perspective correction): No | Batch | Nama | Sediaan | ED | Jumlah | Harga | Total | Sumber Dana.
  // Keep the narrow No. column separate so its digits never leak into Batch or Nama.
  const detectedColumns=await detectSbbkColumnBoundaries(page);
  // Gunakan garis vertikal dari dokumen asli; fallback hanya bila grid tidak terdeteksi utuh.
  const cellEdges=detectedColumns.length===10?detectedColumns:[.045,.105,.22,.43,.49,.56,.64,.77,.88,.985];
  const rows:OcrRow[]=[];
  await worker!.setParameters({tessedit_pageseg_mode:11 as unknown as import("tesseract.js").PSM,preserve_interword_spaces:"1",user_defined_dpi:"300"});
  for(let i=0;i<rowCount;i++){
   setOcrProgress(i+1);const y0=Math.max(0,rowBoundaries[i]+2),y1=Math.min(pageHeight,rowBoundaries[i+1]-2);const rowCanvas=document.createElement("canvas");rowCanvas.width=pageWidth;rowCanvas.height=Math.max(1,y1-y0);const rowCtx=rowCanvas.getContext("2d");if(!rowCtx)continue;rowCtx.fillStyle="#fff";rowCtx.fillRect(0,0,rowCanvas.width,rowCanvas.height);rowCtx.drawImage(page,0,y0,pageWidth,rowCanvas.height,0,0,pageWidth,rowCanvas.height);
   const read=await worker!.recognize(rowCanvas);const words=wordsFromOcr(read.data).filter(w=>w.text?.trim()&&(w.confidence??0)>=8);const cells=Array.from({length:9},()=>[] as OcrWord[]);
   for(const word of words){const x=((word.bbox.x0+word.bbox.x1)/2)/pageWidth;const col=cellEdges.findIndex((edge,j)=>j<9&&x>=edge&&x<cellEdges[j+1]);if(col>=0)cells[col].push(word);}
   const c=cells.map(cleanOcrCell);
   // Baca ulang sel per kolom sesuai garis tabel yang terdeteksi dari dokumen ini.
   for(let col=0;col<9;col++){
    const confidence=cells[col].length?cells[col].reduce((sum,w)=>sum+(w.confidence??0),0)/cells[col].length:0;
    if(c[col]&&confidence>=48)continue;
    const left=Math.max(0,Math.floor(pageWidth*cellEdges[col])+3),right=Math.min(pageWidth,Math.ceil(pageWidth*cellEdges[col+1])-3);
    if(right-left<8)continue;
    const crop=document.createElement("canvas");crop.width=(right-left)*3;crop.height=Math.max(1,rowCanvas.height*3);
    const cropCtx=crop.getContext("2d");if(!cropCtx)continue;cropCtx.imageSmoothingEnabled=false;cropCtx.fillStyle="#fff";cropCtx.fillRect(0,0,crop.width,crop.height);cropCtx.drawImage(rowCanvas,left,0,right-left,rowCanvas.height,0,0,crop.width,crop.height);
    // Batch numbers may contain letters (e.g. KS25042, HTSVNE53636, TSC05555). Never apply a numeric whitelist to this column.
    const numeric=col===0||col===4||col===5||col===6||col===7;
    await worker!.setParameters({tessedit_pageseg_mode:7 as unknown as import("tesseract.js").PSM,preserve_interword_spaces:"1",user_defined_dpi:"300",...(numeric?{tessedit_char_whitelist:"0123456789.,/-"}:{})});
    const retry=await worker!.recognize(crop);const retryText=(retry.data.text||"").replace(/[\r\n]+/g," ").replace(/\s+/g," ").trim();
    if(retryText&&(!c[col]||(retry.data.confidence??0)>confidence+8))c[col]=retryText;
   }
   await worker!.setParameters({tessedit_pageseg_mode:11 as unknown as import("tesseract.js").PSM,preserve_interword_spaces:"1",user_defined_dpi:"300"});
   const form=c[3].toUpperCase().replace(/[^A-Z]/g,"");const row:OcrRow={line_number:i+1,raw:c.join(" | "),batch:c[1],name:c[2],form:c[3],expiry:parseExpiryCell(c[4]),quantity:numericCell(c[5]),unit:form.toLowerCase(),item_id:null,unit_price:numericCell(c[6]),total_price:numericCell(c[7]),funding:c[8],verified:false};
   rows.push(row);
  }
  structured.push(...rows);pages.push("HALAMAN "+pageNo+"\n"+fullPageText+"\nBaris hasil OCR: "+rows.filter(r=>r.name||r.batch).length+" dari "+rowCount);
 }

 async function runOcr(inputFile:File|null=file){
  const activeFile=inputFile;if(!activeFile)return;setOcrBusy(true);setOcrProgress(0);setOcrProgressTotal(0);setError("");setOcrRows([]);setOcrText("");let worker:Awaited<ReturnType<typeof import("tesseract.js").createWorker>>|null=null;const structured:OcrRow[]=[];const pages:string[]=[];
  try{
   const {createWorker}=await import("tesseract.js");worker=await createWorker("eng");
   if(activeFile.type==="application/pdf"){const pdfjs=await import("pdfjs-dist");pdfjs.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/build/pdf.worker.min.mjs",import.meta.url).toString();const pdf=await pdfjs.getDocument({data:await activeFile.arrayBuffer(),useWorkerFetch:false}).promise;for(let pageNo=1;pageNo<=pdf.numPages;pageNo++){const pdfPage=await pdf.getPage(pageNo);const viewport=pdfPage.getViewport({scale:2.5});const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Canvas tidak tersedia untuk PDF.");await pdfPage.render({canvasContext:ctx,canvas,viewport}).promise;await recognize(canvas,canvas.width,canvas.height,pageNo,false,worker,structured,pages);}}
   else if(activeFile.type.startsWith("image/")){const bitmap=await createImageBitmap(activeFile);await recognize(bitmap,bitmap.width,bitmap.height,1,true,worker,structured,pages);bitmap.close();}
   else throw new Error("Format file belum didukung OCR.");
   const all=pages.join("\n\n");setOcrText(all);setOcrRows(structured);const meta=extractSbbkMetadata(all);if(meta.documentNumber)setDocNo(meta.documentNumber);if(meta.documentDate)setDocDate(meta.documentDate);if(meta.sourceName)setSource(meta.sourceName);
   const complete=structured.filter(r=>r.name.trim()&&r.batch.trim()&&r.form.trim()&&r.expiry&&r.quantity.trim()).length;if(structured.length)setNotice("OCR menyusun "+structured.length+" baris berdasarkan nomor pada tabel. "+complete+" baris memiliki nama, batch, sediaan, ED, dan jumlah yang terbaca; periksa seluruh 9 kolom sebelum verifikasi.");else setNotice("OCR belum dapat mengenali nomor baris tabel. Tidak ada data yang disimpan; gunakan PDF hasil pindai atau foto tegak dan jelas.");
  }catch(e){setError("OCR gagal: "+(e instanceof Error?e.message:"Kesalahan pemrosesan"));}finally{if(worker)await worker.terminate();setOcrBusy(false);}
 }

 function addOcrRow(){setOcrRows(v=>[...v,{line_number:v.length+1,raw:"Baris ditambahkan manual",name:"",batch:"",expiry:"",quantity:"",unit:"",item_id:null,form:"",unit_price:"",total_price:"",funding:"",verified:false,editing:true}]);}
 function removeOcrRow(index:number){setOcrRows(v=>v.filter((_,i)=>i!==index).map((r,i)=>({...r,line_number:i+1})));}
 async function createReceipt(e:React.FormEvent){
  e.preventDefault();if(!file||!docNo.trim()||!location||!facility||!userId)return;if(!ocrRows.length||ocrRows.some(r=>!r.verified)){setError("Semua baris SBBK harus diverifikasi sebelum disimpan.");return;}
  if(!["application/pdf","image/jpeg","image/png"].includes(file.type)){setError("Gunakan PDF, JPG, atau PNG.");return;}
  if(file.size>15*1024*1024){setError("Ukuran dokumen maksimal 15 MB.");return;}
  setSaving(true);setError("");setNotice("");
  const ext=file.name.split(".").pop()?.toLowerCase()||"bin",storagePath=facility+"/"+crypto.randomUUID()+"."+ext;
  const up=await db.storage.from("sbbk-documents").upload(storagePath,file,{contentType:file.type,upsert:false});
  if(up.error){setError("Dokumen gagal diunggah: "+up.error.message);setSaving(false);return;}
  const ins=await db.from("receipt_documents").insert({facility_id:facility,location_id:location,document_number:docNo.trim(),document_date:docDate,source_name:source.trim()||null,source_document:"SBBK",storage_path:storagePath,original_filename:file.name,mime_type:file.type,ocr_status:ocrText?"needs_review":"pending",ocr_payload:ocrText?{text:ocrText,engine:"tesseract.js+opencv-multipass",review_required:true,page_count:(ocrText.match(/HALAMAN \d+/g)||[]).length,extraction_mode:"browser_pdf_or_image",rows:ocrRows.map(r=>({line_number:r.line_number,name:r.name,batch:r.batch,form:r.form,expiry:r.expiry,quantity:r.quantity,unit:r.unit,unit_price:r.unit_price,total_price:r.total_price,funding:r.funding,raw:r.raw}))}:{},created_by:userId}).select("id").single();
  if(ins.error){await db.storage.from("sbbk-documents").remove([storagePath]);setError(ins.error.code==="23505"?"Nomor SBBK ini sudah pernah diarsipkan. Periksa riwayat penerimaan agar tidak terjadi dokumen ganda.":ins.error.message);setSaving(false);return;}
  if(ocrRows.length){const rows=ocrRows.map(r=>({facility_id:facility,receipt_id:ins.data.id,line_number:r.line_number,item_id:r.item_id,document_item_name:r.name.trim(),document_batch_number:r.batch.trim()||null,document_expiry_date:r.expiry||null,document_quantity:Number(r.quantity),unit:r.unit.trim(),physical_quantity:null,physical_batch_number:r.batch.trim()||null,physical_expiry_date:r.expiry||null,physical_item_confirmed:false,physical_quantity_confirmed:false,verification_note:"Baris SBBK telah ditinjau pada preview; pemeriksaan fisik tetap wajib"}));const savedLines=await db.from("receipt_lines").insert(rows);if(savedLines.error){await db.from("receipt_documents").delete().eq("id",ins.data.id);await db.storage.from("sbbk-documents").remove([storagePath]);setError("Dokumen belum disimpan karena rincian gagal dibuat: "+savedLines.error.message);setSaving(false);return;}}
  setNotice("SBBK dan "+ocrRows.length+" baris terverifikasi berhasil disimpan sebagai draft penerimaan.");setFile(null);setOcrText("");setOcrRows([]);setDocNo("");await load();
  const fresh=await db.from("receipt_documents").select("id,document_number,document_date,source_name,status,created_at,ocr_payload,receipt_lines(id)").eq("id",ins.data.id).single();
  if(fresh.data){setSelected(fresh.data as Receipt);await loadLines(ins.data.id);}
  setSaving(false);
 }
 async function loadLines(id:string){const {data,error:e}=await db.from("receipt_lines").select("*").eq("receipt_id",id).order("line_number");if(e)setError(e.message);else setLines((data||[]) as Line[]);}
 async function openReceipt(r:Receipt){setSelected(r);setError("");await loadLines(r.id);const {data}=await db.from("receipt_documents").select("ocr_payload").eq("id",r.id).single();const text=data?.ocr_payload?.text||"";if(text){setOcrText(text);setOcrRows([]);}}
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
  <header className="receipt-top"><button onClick={()=>router.push("/dashboard")}><ArrowLeft size={17}/> Dashboard</button><div className="receipt-top-actions"><ThemeToggle/><span><ShieldCheck size={16}/> SENAPHARM Ã‚Â· UPTD Puskesmas Senayang</span></div></header>
  <section className="receipt-wrap">
   <div className="receipt-heading"><div><h1>Penerimaan</h1>{file&&<p>{docNo||"Nomor SBBK belum diisi"}{docDate?" · "+docDate:""}</p>}</div><div className="receipt-heading-actions"><button type="button" className="receipt-history-toggle" onClick={()=>setShowHistory(v=>!v)}><Clock3 size={16}/>{showHistory?"Tutup riwayat":"Riwayat"} <span>{receipts.length}</span></button>{file&&<button type="button" className="receipt-change-file" onClick={()=>{setFile(null);setOcrRows([]);setOcrText("");}}>Ganti file</button>}</div></div>
   {notice&&<div className="receipt-notice"><CheckCircle2/>{notice}<button onClick={()=>setNotice("")}><X/></button></div>}{error&&<div className="receipt-error">{error}</div>}
   <div className="receipt-layout">
    <section className="receipt-card receipt-upload-card">
     <div className="receipt-card-head"><div><span className="receipt-step">01 Ã‚Â· DOKUMEN</span><h2>Upload SBBK</h2><p>Simpan dokumen sumber sebelum memasukkan rincian barang.</p></div><FileText/></div>
     <form id="receipt-create-form" onSubmit={createReceipt} className="receipt-form">
      <label>Nomor dokumen SBBK *<input required value={docNo} onChange={e=>setDocNo(e.target.value)} placeholder="968/SBBK-BPFAK/XI/2026"/></label>
      <div className="receipt-grid2"><label>Tanggal dokumen *<input type="date" required value={docDate} onChange={e=>setDocDate(e.target.value)}/></label><label>Lokasi tujuan *<select required value={location} onChange={e=>setLocation(e.target.value)}><option value="">Pilih lokasi</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label></div>
      <label>Sumber / instansi pengirim<input value={source} onChange={e=>setSource(e.target.value)}/></label>
      <label className="receipt-upload"><input type="file" accept=".pdf,image/png,image/jpeg" onChange={e=>{const picked=e.target.files?.[0]||null;setFile(picked);setOcrRows([]);setOcrText("");if(picked)void runOcr(picked);}}/><UploadCloud/><b>{file?file.name:"Pilih PDF atau foto SBBK"}</b><span>{file?(file.size/1024/1024).toFixed(2)+" MB Ã‚Â· siap diarsipkan":"PDF, JPG, PNG Ã‚Â· maksimal 15 MB"}</span></label>
      <div className="receipt-ocr-actions"><button type="button" className="receipt-secondary" disabled={!file||ocrBusy} onClick={()=>void runOcr()}>{ocrBusy?<LoaderCircle className="spin"/>:<Search/>} {ocrBusy?(ocrProgressTotal?"Membaca baris "+ocrProgress+"/"+ocrProgressTotal+"...":"Menganalisis struktur tabel..."):"Baca SBBK dengan OCR tabel"}</button><span>{ocrText?"Teks OCR tersedia Ã‚Â· wajib ditinjau":"OCR tidak mengubah stok secara otomatis"}</span></div><div className="receipt-hint"><ShieldCheck/> File disimpan privat dan hanya dapat diakses pengguna aktif di fasilitas ini.</div>
      <button className="receipt-primary" disabled={saving||!file||!docNo.trim()||!location||!ocrRows.length||ocrRows.some(r=>!r.verified)}>{saving?<LoaderCircle className="spin"/>:<UploadCloud/>} Simpan SBBK & buat draft penerimaan</button>
     </form>
      {file&&<section className="receipt-ocr-review"><div className="receipt-lines-head"><b>Preview hasil OCR SBBK Ã‚Â· {ocrRows.length} baris</b><span>{ocrRows.filter(r=>validateOcrRow(r,items,ocrRows,ocrRows.indexOf(r)).errors.length===0).length} siap diverifikasi ? {ocrRows.filter(r=>r.verified).length} sudah diverifikasi</span></div>{ocrRows.length===0?<div className="receipt-empty"><FileText/><b>Belum ada baris terbaca</b><span>Jalankan OCR kembali atau tambahkan baris secara manual.</span><button type="button" className="receipt-secondary" onClick={addOcrRow}><Plus/> Tambah baris manual</button></div>:<div className="receipt-ocr-table-wrap"><table className="receipt-ocr-table"><thead><tr><th>No</th><th>No. Batch</th><th>Nama Obat/Barang</th><th>Sediaan</th><th>Expired</th><th>Jumlah Distribusi</th><th>Harga Satuan (Rp)</th><th>Jumlah (Rp)</th><th>Sumber Dana</th><th>Validasi</th><th>Aksi</th></tr></thead><tbody>{ocrRows.map((r,i)=><tr key={i} className={r.editing?"is-editing":""}><td>{r.line_number}</td><td><input aria-label="Nomor batch" disabled={!r.editing} value={r.batch} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,batch:e.target.value,verified:false}:x))}/></td><td><input aria-label="Nama obat atau barang Ã¢â‚¬â€ cari dan pilih master" list="receipt-ocr-master-items" placeholder="Ketik / pilih nama obat..." disabled={!r.editing} value={r.name} onChange={e=>{const value=e.target.value;const match=matchMasterItem(value,items);setOcrRows(v=>v.map((x,j)=>j===i?{...x,name:value,item_id:match?.score===1?match.item.id:null,verified:false}:x));}}/><datalist id="receipt-ocr-master-items">{items.map(it=><option key={it.id} value={(it.item_name+" "+(it.strength||"")).trim()}/>)}</datalist></td><td><input aria-label="Sediaan" disabled={!r.editing} value={r.form||r.unit} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,form:e.target.value,verified:false}:x))}/></td><td><input aria-label="Tanggal kedaluwarsa" type="date" disabled={!r.editing} value={r.expiry} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,expiry:e.target.value,verified:false}:x))}/></td><td><input aria-label="Jumlah distribusi" inputMode="decimal" disabled={!r.editing} value={r.quantity} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,quantity:e.target.value,verified:false}:x))}/></td><td><input aria-label="Harga satuan" disabled={!r.editing} value={r.unit_price} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,unit_price:e.target.value,verified:false}:x))}/></td><td><input aria-label="Jumlah rupiah" disabled={!r.editing} value={r.total_price} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,total_price:e.target.value,verified:false}:x))}/></td><td><input aria-label="Sumber dana" disabled={!r.editing} value={r.funding} onChange={e=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,funding:e.target.value,verified:false}:x))}/></td><td className="receipt-validation-cell">{(()=>{const v=validateOcrRow(r,items,ocrRows,i);return <div className="receipt-validation"><b className={v.errors.length?"is-invalid":v.warnings.length?"is-warning":"is-valid"}>{v.score}/100 | {v.errors.length?"Perlu perbaikan":v.warnings.length?"Perlu ditinjau":"Lengkap"}</b>{v.match&&<small>Master: {v.match.item_name} ({Math.round(v.matchScore*100)}%)</small>}{v.errors.slice(0,3).map((m,k)=><small className="validation-error" key={k}>{m}</small>)}{v.warnings.slice(0,2).map((m,k)=><small className="validation-warning" key={k}>{m}</small>)}</div>;})()}</td><td className="receipt-row-actions"><div className="receipt-action-group"><button type="button" className={r.verified?"receipt-action-verified":"receipt-action-verify"} disabled={r.verified||validateOcrRow(r,items,ocrRows,i).errors.length>0} onClick={()=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,verified:true,editing:false}:x))}><ShieldCheck/> <span>{r.verified?"Terverifikasi":"Verifikasi"}</span></button><button type="button" className="receipt-action-edit" onClick={()=>setOcrRows(v=>v.map((x,j)=>j===i?{...x,editing:!x.editing,verified:false}:x))}><Pencil/> <span>{r.editing?"Selesai edit":"Edit"}</span></button><button type="button" className="receipt-action-delete" title="Hapus baris" onClick={()=>removeOcrRow(i)}><Trash2/> <span>Hapus</span></button></div></td></tr>)}</tbody></table></div>}<div className="receipt-validation-legend"><span><i className="valid-dot"/> Lengkap</span><span><i className="warning-dot"/> Perlu ditinjau</span><span><i className="invalid-dot"/> Perlu perbaikan</span><small>Skor adalah indikator kelengkapan data, bukan jaminan kebenaran OCR. Cocokkan dengan dokumen asli dan barang fisik.</small></div><div className="receipt-ocr-actions"><button type="button" className="receipt-secondary" onClick={addOcrRow}><Plus/> Tambah baris</button><span>Centang verifikasi hanya setelah data cocok dengan dokumen asli dan barang fisik.</span></div></section>}
     

    </section>
   </div>
   {file&&ocrRows.length>0&&<section className="receipt-summary-grid"><article><small>Baris terbaca</small><b>{ocrRows.length}</b></article><article><small>Total nilai</small><b>Rp {ocrRows.reduce((sum,row)=>sum+(Number(row.total_price)||0),0).toLocaleString("id-ID")}</b></article><article className={ocrRows.some((row,i)=>{const v=validateOcrRow(row,items,ocrRows,i);return v.errors.length||v.warnings.length;})?"needs-review":""}><small>Perlu ditinjau</small><b>{ocrRows.filter((row,i)=>{const v=validateOcrRow(row,items,ocrRows,i);return v.errors.length||v.warnings.length;}).length}</b></article></section>}
   {file&&ocrRows.length>0&&<div className="receipt-sticky-actions"><span>{ocrRows.filter((row,i)=>validateOcrRow(row,items,ocrRows,i).errors.length===0).length} dari {ocrRows.length} baris siap diverifikasi</span><button type="button" onClick={()=>setOcrRows(rows=>rows.map((row,i)=>validateOcrRow(row,items,rows,i).errors.length===0?{...row,verified:true,editing:false}:row))}>Verifikasi yang lengkap</button><button type="submit" form="receipt-create-form" disabled={saving||!docNo.trim()||!location||ocrRows.some(row=>!row.verified)}>Simpan draft</button></div>}
   {showHistory&&<section className="receipt-card receipt-history-panel">
    <div className="receipt-card-head"><div><span className="receipt-step">ARSIP DOKUMEN</span><h2>Riwayat penerimaan</h2><p>Pilih dokumen untuk melanjutkan pemeriksaan.</p></div><button className="receipt-icon-btn" onClick={()=>void load()} title="Muat ulang"><RefreshCw/></button></div>
    <div className="receipt-search"><Search/><input placeholder="Cari nomor dokumen..." value={query} onChange={e=>setQuery(e.target.value)}/></div>
    <div className="receipt-list">{receipts.filter(r=>r.document_number.toLowerCase().includes(query.toLowerCase())).map(r=><button key={r.id} className={"receipt-row "+(selected?.id===r.id?"selected":"")} onClick={()=>void openReceipt(r)}><span className="receipt-file-icon"><FileText/></span><span className="receipt-row-main"><b>{r.document_number}</b><small>{r.document_date} Ã‚Â· {r.source_name||"Sumber tidak diisi"}</small><small>{r.receipt_lines?.length||0} rincian barang</small></span><span className={"receipt-status "+r.status}>{statusLabel(r.status)}</span><Eye/></button>)}{receipts.length===0&&<div className="receipt-empty"><FileText/><b>Belum ada penerimaan</b><span>Upload SBBK pertama untuk memulai.</span></div>}</div>
   </section>}
   {selected&&<section className="receipt-card receipt-detail">
    <div className="receipt-card-head"><div><span className="receipt-step">03 Ã‚Â· VERIFIKASI FISIK</span><h2>{selected.document_number}</h2><p>Masukkan rincian sesuai dokumen, lalu cocokkan dengan barang yang benar-benar diterima.</p></div><span className={"receipt-status "+selected.status}>{statusLabel(selected.status)}</span></div>
    {selected.status==="draft"||selected.status==="rejected"?<>
     <form className="receipt-line-form" onSubmit={addLine}>
      <div className="receipt-line-title"><b>Tambah rincian barang</b><button type="button" className="receipt-scan" onClick={()=>void startScan()}><ScanLine/> Scan barcode</button></div>
      <label>Master barang *<input required list="receipt-items" value={itemName} onChange={e=>{const value=e.target.value;setItemName(value);const m=items.find(x=>x.item_name.toLowerCase()===value.toLowerCase()||x.item_barcodes?.some(b=>b.barcode_value===value));if(m){setItemId(m.id);setItemName(m.item_name);setUnit(m.base_unit);}else setItemId("");}} placeholder="Cari nama obat / BMHP / barcode"/><datalist id="receipt-items">{items.map(i=><option key={i.id} value={i.item_name}>{i.item_code||""} {i.strength||""}</option>)}</datalist></label>{scannedBarcode&&<div className="receipt-barcode-link"><label>Barcode belum terdaftar Ã¢â‚¬â€ pilih master barang<select value={itemId} onChange={e=>{setItemId(e.target.value);const it=items.find(x=>x.id===e.target.value);if(it){setItemName(it.item_name);setUnit(it.base_unit);}}}><option value="">Pilih master obat/BMHP</option>{items.map(it=><option key={it.id} value={it.id}>{it.item_name} {it.strength||""}</option>)}</select></label><button type="button" className="receipt-secondary" disabled={!itemId} onClick={()=>void registerScannedBarcode()}>Daftarkan barcode</button></div>}
      <div className="receipt-grid3"><label>No. batch *<input required value={batch} onChange={e=>setBatch(e.target.value)} placeholder="KS25042"/></label><label>Kedaluwarsa *<input type="date" required value={expiry} onChange={e=>setExpiry(e.target.value)}/></label><label>Jumlah di SBBK *<input type="number" min="0.001" step="0.001" required value={qty} onChange={e=>setQty(e.target.value)} placeholder="6000"/></label></div>
      <div className="receipt-grid3"><label>Satuan *<input required value={unit} onChange={e=>setUnit(e.target.value)} placeholder="tablet"/></label><label>Jumlah fisik diterima<input type="number" min="0" step="0.001" value={physicalQty} onChange={e=>setPhysicalQty(e.target.value)} placeholder="Hitung fisik"/></label><label>Catatan selisih<input value={note} onChange={e=>setNote(e.target.value)} placeholder="Wajib jika jumlah berbeda"/></label></div>
      <button className="receipt-secondary" disabled={saving||!itemId}><Plus/> Tambahkan barang</button>
     </form>
    </>:null}
    <div className="receipt-lines">
     <div className="receipt-lines-head"><b>Daftar barang ({lines.length})</b><span>Konfirmasi setiap baris setelah pemeriksaan fisik</span></div>
     {lines.map(line=><article className="receipt-line" key={line.id}><div className="receipt-line-info"><b>{line.line_number}. {line.document_item_name}</b><small>Batch: {line.document_batch_number||"Ã¢â‚¬â€"} Ã‚Â· ED: {line.document_expiry_date||"Ã¢â‚¬â€"} Ã‚Â· SBBK: {line.document_quantity} {line.unit}</small></div>
      {selected.status==="draft"||selected.status==="rejected"?<div className="receipt-checks"><label>Master barang<select value={line.item_id||""} onChange={e=>void updateLine(line,{item_id:e.target.value||null})}><option value="">Pilih master barang</option>{items.map(it=><option key={it.id} value={it.id}>{it.item_name} {it.strength||""}</option>)}</select></label><label>Jumlah fisik<input type="number" min="0" step="0.001" value={line.physical_quantity ?? ""} onChange={e=>void updateLine(line,{physical_quantity:e.target.value===""?null:Number(e.target.value)})}/></label><label>Batch fisik<input value={line.physical_batch_number||""} onChange={e=>void updateLine(line,{physical_batch_number:e.target.value})}/></label><label>ED fisik<input type="date" value={line.physical_expiry_date||""} onChange={e=>void updateLine(line,{physical_expiry_date:e.target.value})}/></label><label className="receipt-check"><input type="checkbox" checked={line.physical_item_confirmed} onChange={e=>void updateLine(line,{physical_item_confirmed:e.target.checked})}/> Identitas barang sesuai</label><label className="receipt-check"><input type="checkbox" checked={line.physical_quantity_confirmed} onChange={e=>void updateLine(line,{physical_quantity_confirmed:e.target.checked})}/> Jumlah sudah dihitung</label><label>Catatan / alasan selisih<input defaultValue={line.verification_note||""} onBlur={e=>{if(e.target.value!==(line.verification_note||""))void updateLine(line,{verification_note:e.target.value});}} placeholder="Wajib jika jumlah berbeda"/></label></div>:<div className="receipt-verified">{line.physical_quantity ?? "Belum dihitung"} {line.unit} Ã‚Â· {line.physical_item_confirmed&&line.physical_quantity_confirmed?"Pemeriksaan lengkap":"Menunggu pemeriksaan"}</div>}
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
   <div className="receipt-bottom-note"><ShieldCheck/> OCR membaca seluruh halaman dan melakukan lintasan kedua khusus area tabel. Hasil tabel tetap harus diperiksa manual. OCR tidak membuat rincian stok otomatis. Stok hanya bertambah setelah persetujuan apoteker.</div>
  </section>
  {scanOpen&&<div className="receipt-modal"><section><header><b><Camera/> Pemindai barcode</b><button onClick={stopScan}><X/></button></header><video ref={videoRef} playsInline muted/><p>Arahkan kamera ke barcode kemasan. Pastikan pencahayaan cukup.</p>{scanError&&<div className="receipt-error">{scanError}</div>}<button className="receipt-primary" onClick={stopScan}>Tutup pemindai</button></section></div>}
 </main>;
}

