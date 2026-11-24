"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine,
  Bell, Boxes, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck,
  FileText, Home, LogOut, Menu, Package, PackagePlus, Settings, ShieldCheck,
  SlidersHorizontal, TrendingUp, Warehouse, Users, X, LockKeyhole,
  Construction, Search
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import UsersAccessPanel from "./UsersAccessPanel";
import WordReveal from "@/components/WordReveal";

const groups = [
  { title: "MENU UTAMA", items: [["Dashboard", Home], ["Data Obat & BMHP", Package], ["Stok Opname", ClipboardCheck], ["Penerimaan", ArrowDownToLine], ["Pengeluaran", ArrowUpFromLine]] },
  { title: "MANAJEMEN", items: [["Kartu Stok", FileText], ["Mutasi Stok", ArrowLeftRight], ["Lokasi Penyimpanan", Warehouse], ["Laporan", TrendingUp]] },
  { title: "PENGATURAN", items: [["Pengguna & Akses", ShieldCheck], ["Pengaturan", Settings]] }
] as const;

const moduleInfo: Record<string, { description: string; purpose: string; icon: any; steps: string[] }> = {
  "Stok Opname": { description: "Pencatatan hasil penghitungan fisik persediaan dan penetapan saldo awal.", purpose: "Gunakan modul ini untuk mencocokkan stok fisik dengan catatan sistem. Pastikan lokasi, item, batch, jumlah, dan tanggal kedaluwarsa diperiksa sebelum posting.", icon: ClipboardCheck, steps: ["Pilih lokasi penyimpanan", "Mulai sesi stock opname", "Masukkan jumlah fisik per item dan batch", "Tinjau selisih lalu selesaikan sesi"] },
  "Penerimaan": { description: "Pencatatan obat dan BMHP yang masuk ke lokasi penyimpanan.", purpose: "Setiap penerimaan perlu memiliki referensi dokumen, pemasok/sumber, tanggal, item, batch, jumlah, dan tanggal kedaluwarsa.", icon: ArrowDownToLine, steps: ["Pilih lokasi tujuan", "Masukkan dokumen penerimaan", "Tambahkan item dan detail batch", "Periksa lalu posting penerimaan"] },
  "Pengeluaran": { description: "Pencatatan barang keluar dari persediaan dengan jejak transaksi.", purpose: "Pengeluaran harus mengurangi batch yang tepat dan mengikuti prinsip FEFO jika sesuai.", icon: ArrowUpFromLine, steps: ["Pilih lokasi asal", "Tentukan tujuan atau penerima", "Pilih item dan batch yang dikeluarkan", "Tinjau lalu posting pengeluaran"] },
  "Kartu Stok": { description: "Riwayat saldo masuk, keluar, dan saldo berjalan untuk setiap item.", purpose: "Kartu stok menjadi jejak pergerakan persediaan. Gunakan filter item, lokasi, batch, dan rentang tanggal untuk penelusuran.", icon: FileText, steps: ["Pilih item persediaan", "Tentukan lokasi dan periode", "Tinjau transaksi masuk dan keluar", "Cocokkan saldo berjalan"] },
  "Mutasi Stok": { description: "Pemindahan persediaan antar lokasi penyimpanan.", purpose: "Mutasi mencatat lokasi asal dan tujuan agar perpindahan stok tetap terlacak dan tidak dihitung sebagai penerimaan atau pengeluaran eksternal.", icon: ArrowLeftRight, steps: ["Pilih lokasi asal dan tujuan", "Pilih item dan batch", "Masukkan jumlah yang dipindahkan", "Konfirmasi mutasi"] },
  "Lokasi Penyimpanan": { description: "Pengelolaan gudang, apotek, dan lokasi penyimpanan persediaan.", purpose: "Pastikan lokasi penyimpanan mencerminkan tata kelola fisik Puskesmas sebelum membuat transaksi.", icon: Warehouse, steps: ["Tinjau daftar lokasi", "Periksa nama dan kode lokasi", "Pastikan status lokasi aktif", "Gunakan lokasi yang benar saat transaksi"] },
  "Laporan": { description: "Ringkasan persediaan dan laporan pergerakan stok.", purpose: "Laporan harus bersumber dari transaksi yang sudah tercatat. Jangan gunakan angka ringkasan sebagai pengganti verifikasi kartu stok.", icon: TrendingUp, steps: ["Pilih jenis laporan", "Tentukan lokasi dan periode", "Tinjau hasil dan anomali", "Ekspor setelah data diverifikasi"] },
  "Pengguna & Akses": { description: "Pengelolaan akun, peran, dan hak akses pengguna aplikasi.", purpose: "Pastikan setiap akun terhubung dengan profil fasilitas dan role yang sesuai. Berikan akses minimum sesuai tugas petugas.", icon: Users, steps: ["Periksa akun yang terdaftar", "Verifikasi fasilitas pengguna", "Tetapkan role sesuai tugas", "Nonaktifkan akses yang tidak lagi diperlukan"] },
  "Pengaturan": { description: "Konfigurasi dasar aplikasi dan preferensi ruang kerja.", purpose: "Perubahan konfigurasi sebaiknya dilakukan administrator dan dicatat agar mudah ditelusuri.", icon: Settings, steps: ["Periksa identitas fasilitas", "Tinjau preferensi aplikasi", "Verifikasi pengaturan keamanan", "Simpan perubahan setelah diperiksa"] }
};

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [active, setActive] = useState("Dashboard");
  const [mobile, setMobile] = useState(false);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    createClient().auth.getUser().then(({ data, error }) => {
      if (error || !data.user) { router.replace("/"); return; }
      setUser(data.user);
      setBusy(false);
    });
  }, [router]);

  async function logout() {
    await createClient().auth.signOut();
    router.replace("/");
    router.refresh();
  }

  function navigate(label: string) {
    if (label === "Data Obat & BMHP") { router.push("/inventory"); return; }
    setActive(label);
    setMobile(false);
  }

  if (busy) return <div className="loading-screen"><div className="loader" />Menyiapkan ruang kerja...</div>;

  const cards = [
    { label: "Total Item Terdaftar", icon: Package, color: "mint" },
    { label: "Total Stok Tersedia", icon: Boxes, color: "blue" },
    { label: "Mendekati Kedaluwarsa", icon: AlertTriangle, color: "amber" },
    { label: "Transaksi Bulan Ini", icon: Activity, color: "violet" }
  ];

  const info = moduleInfo[active];
  const ModuleIcon = info?.icon;

  return (
    <div className="app-shell">
      <aside className={mobile ? "sidebar mobile-open" : "sidebar"}>
        <div className="sidebar-brand">
          <div className="brand-mark"><Package /></div>
          <div><b>SMART PHARMACY</b><small>INVENTORY SYSTEM</small></div>
          <button className="close-menu" onClick={() => setMobile(false)} aria-label="Tutup menu"><X /></button>
        </div>
        <div className="facility-switch"><div className="facility-icon">PS</div><div><b>UPTD Puskesmas</b><small>Senayang Â· Lingga</small></div><ChevronDown /></div>
        <nav>
          {groups.map(group => <div className="nav-group" key={group.title}>
            <div className="nav-caption">{group.title}</div>
            {group.items.map(([label, Icon]: any) => <button key={label} onClick={() => navigate(label)} className={active === label ? "nav-item active" : "nav-item"}>
              <Icon /><span>{label}</span>{label === "Stok Opname" && <small className="nav-new">PENTING</small>}
            </button>)}
          </div>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><ShieldCheck /><b>Butuh bantuan?</b><p>Hubungi administrator sistem untuk bantuan akses.</p><button onClick={() => navigate("Pengaturan")}>Pusat Bantuan <ChevronRight /></button></div>
          <div className="profile-row"><div className="avatar">AD</div><div className="profile-info"><b>{user?.email?.split("@")[0] || "Administrator"}</b><small>Administrator</small></div><button onClick={logout} title="Keluar"><LogOut /></button></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="menu-toggle" onClick={() => setMobile(!mobile)} aria-label="Buka menu"><Menu /></button>
          <div className="crumb">Ruang Kerja <ChevronRight /><b>{active}</b></div>
          <div className="top-actions"><div className="system-status"><i /> Sistem aktif</div><button className="top-icon" aria-label="Notifikasi"><Bell /><i /></button><div className="top-avatar">AD</div></div>
        </header>

        {active === "Dashboard" ? (
          <div className="page-content">
            <div className="page-heading"><div><div className="date-label"><CalendarDays /> RUANG KERJA FARMASI</div><WordReveal as="h1" className="page-title" text="Selamat datang, Administrator ??" /><p>Ringkasan pengelolaan persediaan farmasi UPTD Puskesmas Senayang.</p></div><button className="primary-action" onClick={() => navigate("Stok Opname")}><ClipboardCheck /> Mulai Stock Opname</button></div>
            <div className="welcome-banner"><div className="banner-copy"><div className="banner-label">SMART INVENTORY WORKSPACE</div><WordReveal as="h2" className="banner-title" text="Semua persediaan, dalam kendali." /><p>Catat setiap pergerakan stok dengan rapi. Pantau batch dan tanggal kedaluwarsa agar pelayanan tetap optimal.</p><button onClick={() => navigate("Data Obat & BMHP")}>Kelola persediaan <ChevronRight /></button></div><div className="banner-visual"><div className="orb orb-a" /><div className="orb orb-b" /><div className="box-illustration"><PackagePlus /><span>INVENTORY</span></div><div className="float-chip chip-a"><ShieldCheck /> Data terlindungi</div><div className="float-chip chip-b"><Activity /> FEFO ready</div></div></div>
            <div className="section-head"><div><WordReveal as="h3" className="section-title" text="Ringkasan Persediaan" /><p>Data akan tampil setelah master item dan stok awal diinput.</p></div><button className="filter-button"><SlidersHorizontal /> Periode: Bulan ini <ChevronDown /></button></div>
            <div className="stat-grid">{cards.map((card, i) => <motion.div className="stat-card" key={card.label} initial={{ opacity: 0, y: 28, scale: .97 }} whileInView={{ opacity: 1, y: 0, scale: 1 }} viewport={{ once: true, amount: .2 }} whileHover={{ y: -7, scale: 1.015 }} transition={{ duration: .48, delay: i * .08, ease: "easeOut" }}><div className={"stat-icon " + card.color}><card.icon /></div><div className="stat-label">{card.label}</div><div className="stat-value">0</div><div className="stat-hint">Menunggu data awal</div></motion.div>)}</div>
            <div className="content-grid">
              <motion.section className="panel" initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .15 }} transition={{ duration: .55 }} whileHover={{ y: -3 }}><div className="panel-head"><div><WordReveal as="h3" className="panel-title" text="Aktivitas Persediaan" /><p>Riwayat transaksi terbaru</p></div><button className="link-button" onClick={() => navigate("Kartu Stok")}>Lihat semua <ChevronRight /></button></div><div className="empty-state"><div className="empty-icon"><FileText /></div><b>Belum ada aktivitas</b><p>Transaksi penerimaan dan pengeluaran akan muncul di sini.</p><button onClick={() => navigate("Penerimaan")}>Catat penerimaan pertama <ArrowDownToLine /></button></div></motion.section>
              <motion.section className="panel" initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .15 }} transition={{ duration: .55, delay: .12 }} whileHover={{ y: -3 }}><div className="panel-head"><div><WordReveal as="h3" className="panel-title" text="Akses Cepat" /><p>Mulai aktivitas utama</p></div></div><div className="quick-list">{[["Stock Opname Awal", "Input stok fisik pertama", ClipboardCheck, "mint", "Stok Opname"], ["Tambah Item", "Daftarkan obat atau BMHP", Package, "blue", "Data Obat & BMHP"], ["Penerimaan Barang", "Catat barang masuk", ArrowDownToLine, "violet", "Penerimaan"], ["Lihat Laporan", "Rekap dan kartu stok", FileText, "amber", "Laporan"]].map(([title, sub, Icon, color, target]: any) => <button key={title} onClick={() => navigate(target)}><span className={"quick-icon " + color}><Icon /></span><span><b>{title}</b><small>{sub}</small></span><ChevronRight /></button>)}</div></motion.section>
            </div>
            <motion.div className="bottom-note" initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: .45 }}><ShieldCheck /> Setiap transaksi tercatat dalam audit trail. Saldo stok dihitung otomatis dari ledger transaksi.</motion.div>
          </div>
        ) : (
          <div className="page-content">
            <div className="page-heading module-heading">
              <div><div className="date-label"><CalendarDays /> RUANG KERJA FARMASI / MODUL</div><WordReveal as="h1" className="page-title" text={active} /><p>{info?.description || "Pusat bantuan dan informasi aplikasi."}</p></div>
              <button className="secondary-action" onClick={() => setActive("Dashboard")}><Home /> Kembali ke Dashboard</button>
            </div>
            <section className="module-intro panel">
              <div className="module-icon">{ModuleIcon ? <ModuleIcon /> : <Construction />}</div>
              <div><span className="module-kicker">MODUL SENAPHARM</span><WordReveal as="h2" className="module-title" text={active} /><p>{info?.purpose || "Hubungi administrator sistem untuk mendapatkan bantuan penggunaan aplikasi."}</p></div>
            </section>
            {active === "Pengguna & Akses" ? <UsersAccessPanel /> : (
            <section className="panel module-panel">
              <div className="panel-head"><div><h3>Alur kerja modul</h3><p>Panduan tahapan sebelum modul digunakan untuk operasional.</p></div><span className="module-status">Perlu implementasi</span></div>
              <div className="module-steps">{(info?.steps || ["Hubungi administrator sistem", "Verifikasi hak akses", "Ikuti panduan penggunaan"]).map((step, index) => <div className="module-step" key={step}><span>{index + 1}</span><b>{step}</b></div>)}</div>
              <div className="module-notice"><Construction /><div><b>Halaman ini sudah dipisahkan dari Dashboard.</b><p>Fungsi transaksi dan pengelolaan untuk modul ini belum diaktifkan. Tidak ada data yang dibuat atau diubah pada tahap ini. Modul akan dihubungkan ke database setelah alur dan validasinya selesai diuji.</p></div></div>
            </section>
            )}
            <div className="module-shortcuts"><button onClick={() => navigate("Data Obat & BMHP")}><Package /> Buka Master Obat & BMHP <ChevronRight /></button><button onClick={() => navigate("Lokasi Penyimpanan")}><Warehouse /> Lihat Lokasi Penyimpanan <ChevronRight /></button><button onClick={() => navigate("Pengguna & Akses")}><LockKeyhole /> Periksa Pengguna & Akses <ChevronRight /></button></div>
          </div>
        )}
      </main>
    </div>
  );
}


