"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Activity, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Bell, ChevronDown, Command, FileText, Home, LogOut, Menu, Package, Search, Settings, ShieldCheck, TrendingUp, Warehouse, X, ClipboardCheck, UserRound } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";

type Props = { email: string; active: string; onNavigate: (label: string) => void; onLogout: () => void };
const groups = [
 { label: "Ruang kerja", items: [{label:"Dashboard",href:"/dashboard",icon:Home},{label:"Data Obat & BMHP",href:"/inventory",icon:Package},{label:"Stok Opname",href:"/stock-opname",icon:ClipboardCheck}] },
 { label: "Transaksi", items: [{label:"Penerimaan",href:"/receipts",icon:ArrowDownToLine},{label:"Pengeluaran",href:"/issues",icon:ArrowUpFromLine},{label:"Mutasi Stok",href:"/dashboard",icon:ArrowLeftRight}] },
 { label: "Analitik", items: [{label:"Kartu Stok",href:"/stock-card",icon:FileText},{label:"Laporan",href:"/dashboard",icon:TrendingUp},{label:"Lokasi Penyimpanan",href:"/dashboard",icon:Warehouse}] },
 { label: "Administrasi", items: [{label:"Pengguna & Akses",href:"/dashboard",icon:ShieldCheck},{label:"Pengaturan",href:"/dashboard",icon:Settings}] }
];
export default function GlobalTopNav({email,active,onNavigate,onLogout}:Props){
 const router=useRouter(), pathname=usePathname();
 const [open,setOpen]=useState<string|null>(null),[mobile,setMobile]=useState(false),[searchOpen,setSearchOpen]=useState(false),[query,setQuery]=useState(""),[profileOpen,setProfileOpen]=useState(false),[noticeOpen,setNoticeOpen]=useState(false);
 const allItems=useMemo(()=>groups.flatMap(g=>g.items),[]);
 const filtered=allItems.filter(x=>x.label.toLowerCase().includes(query.toLowerCase()));
 useEffect(()=>{const handler=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();setSearchOpen(v=>!v)}if(e.key==="Escape"){setSearchOpen(false);setOpen(null);setProfileOpen(false);setNoticeOpen(false);setMobile(false)}};window.addEventListener("keydown",handler);return()=>window.removeEventListener("keydown",handler)},[]);
 const go=(label:string,href:string)=>{setOpen(null);setMobile(false);onNavigate(label);if(href!==pathname&&href!=="/dashboard")router.push(href);else if(href==="/dashboard"&&pathname!=="/dashboard")router.push(href)};
 return <>
 <header className="sen-nav-wrap">
  <div className="sen-nav">
   <button className="sen-brand" onClick={()=>go("Dashboard","/dashboard")} aria-label="SENAPHARM Dashboard"><span className="sen-brand-mark"><Package size={19}/></span><span><b>SENAPHARM</b><small>PHARMACY INTELLIGENCE</small></span></button>
   <nav className="sen-nav-links" aria-label="Navigasi utama">
    {groups.map(group=><div className="sen-nav-group" key={group.label}>
     <button className={group.items.some(i=>i.label===active)?"sen-nav-trigger is-active": "sen-nav-trigger"} onClick={()=>setOpen(open===group.label?null:group.label)} aria-expanded={open===group.label}>{group.label}<ChevronDown size={14}/></button>
     <AnimatePresence>{open===group.label&&<motion.div className="sen-nav-menu" initial={{opacity:0,y:8,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:6,scale:.98}} transition={{duration:.16}}>{group.items.map(item=>{const Icon=item.icon;return <button key={item.label} className={active===item.label?"sen-nav-menu-item selected": "sen-nav-menu-item"} onClick={()=>go(item.label,item.href)}><span><Icon size={17}/></span><b>{item.label}</b><small>›</small></button>})}</motion.div>}</AnimatePresence>
    </div>)}
   </nav>
   <div className="sen-nav-actions">
    <button className="sen-search-trigger" onClick={()=>setSearchOpen(true)}><Search size={16}/><span>Cari menu...</span><kbd>⌘ K</kbd></button>
    <ThemeToggle/>
    <div className="sen-nav-pop-wrap"><button className={noticeOpen?"sen-icon-btn active":"sen-icon-btn"} onClick={()=>{setNoticeOpen(v=>!v);setProfileOpen(false)}} aria-label="Notifikasi"><Bell size={18}/></button>
     <AnimatePresence>{noticeOpen&&<motion.div className="sen-popover sen-notice" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:8}}><b>Pusat notifikasi</b><p><Activity size={16}/> Notifikasi operasional akan muncul di sini ketika tersedia.</p><small>Tidak ada notifikasi baru.</small></motion.div>}</AnimatePresence>
    </div>
    <div className="sen-nav-pop-wrap"><button className="sen-profile-trigger" onClick={()=>{setProfileOpen(v=>!v);setNoticeOpen(false)}}><span className="sen-avatar">{(email.split("@")[0]||"S").slice(0,2).toUpperCase()}</span><span className="sen-profile-copy"><b>{email.split("@")[0]||"Pengguna"}</b><small>Ruang kerja</small></span><ChevronDown size={14}/></button>
     <AnimatePresence>{profileOpen&&<motion.div className="sen-popover sen-profile-menu" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:8}}><div className="sen-profile-email">{email}</div><button onClick={onLogout}><LogOut size={16}/> Keluar dari akun</button></motion.div>}</AnimatePresence>
    </div>
    <button className="sen-mobile-toggle" onClick={()=>setMobile(v=>!v)} aria-label="Buka navigasi">{mobile?<X/>:<Menu/>}</button>
   </div>
  </div>
  <div className="sen-nav-subline"><span><i/> SISTEM OPERASIONAL</span><b>UPTD PUSKESMAS SENAYANG</b><span className="sen-current-page">{active}</span></div>
  <AnimatePresence>{mobile&&<motion.div className="sen-mobile-panel" initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}}>{groups.map(g=><section key={g.label}><small>{g.label}</small>{g.items.map(i=><button key={i.label} onClick={()=>go(i.label,i.href)}>{i.label}<span>↗</span></button>)}</section>)}</motion.div>}</AnimatePresence>
 </header>
 <AnimatePresence>{searchOpen&&<motion.div className="sen-command-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={e=>{if(e.target===e.currentTarget)setSearchOpen(false)}}><motion.div className="sen-command" initial={{opacity:0,y:18,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:12,scale:.98}}><div className="sen-command-input"><Search/><input autoFocus placeholder="Cari halaman atau modul..." value={query} onChange={e=>setQuery(e.target.value)}/><kbd>ESC</kbd></div><small className="sen-command-label">NAVIGASI CEPAT</small>{filtered.map(item=><button key={item.label} onClick={()=>{go(item.label,item.href);setSearchOpen(false);setQuery("")}}><item.icon size={17}/>{item.label}<span>↵</span></button>)}{!filtered.length&&<p className="sen-command-empty">Tidak ada menu yang cocok.</p>}</motion.div></motion.div>}</AnimatePresence>
 </>;
}
