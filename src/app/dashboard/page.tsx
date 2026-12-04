"use client";
import LoadingDots from "../LoadingDots";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import type { LucideIcon } from "lucide-react";
import {
  ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine,
  Bell, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck,
  FileText, Home, LogOut, Menu, Package, Settings, ShieldCheck,
  TrendingUp, Warehouse, Users, X, LockKeyhole,
  Construction, PanelLeftClose, PanelLeftOpen
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import UsersAccessPanel from "./UsersAccessPanel";
import DashboardLiveData from "./DashboardLiveData";
import WordReveal from "@/components/WordReveal";
import ThemeToggle from "@/components/ThemeToggle";

const groups = [
  { title: "MENU UTAMA", items: [["Dashboard", Home], ["Data Obat & BMHP", Package], ["Stok Opname", ClipboardCheck], ["Penerimaan", ArrowDownToLine], ["Pengeluaran", ArrowUpFromLine]] },
  { title: "MANAJEMEN", items: [["Kartu Stok", FileText], ["Mutasi Stok", ArrowLeftRight], ["Lokasi Penyimpanan", Warehouse], ["Laporan", TrendingUp]] },
  { title: "PENGATURAN", items: [["Pengguna & Akses", ShieldCheck], ["Pengaturan", Settings]] }
] as const;

const moduleInfo: Record<string, { description: string; purpose: string; icon: LucideIcon; steps: string[] }> = {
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
  const [user, setUser] = useState<User | null>(null);
  const [active, setActive] = useState("Dashboard");
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [sidebarPreferenceReady, setSidebarPreferenceReady] = useState(false);
  const [facilityOpen, setFacilityOpen] = useState(false);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      try { setCollapsed(window.localStorage.getItem("senapharm-sidebar-collapsed") === "1"); } catch {}
      setSidebarPreferenceReady(true);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!sidebarPreferenceReady) return;
    try { window.localStorage.setItem("senapharm-sidebar-collapsed", collapsed ? "1" : "0"); } catch {}
  }, [collapsed, sidebarPreferenceReady]);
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
    if (label === "Penerimaan") { router.push("/receipts"); return; }
    if (label === "Pengeluaran") { router.push("/issues"); return; }
    if (label === "Kartu Stok") { router.push("/stock-card"); return; }
    if (label === "Stok Opname") { router.push("/stock-opname"); return; }
    setActive(label);
    setMobile(false);
  }

  if (busy) return <div className="loading-screen"><LoadingDots label="Menyiapkan ruang kerja..." /></div>;

  const info = moduleInfo[active];
  const ModuleIcon = info?.icon;

  return (
    <div className={collapsed ? "app-shell sidebar-collapsed" : "app-shell"}>
      <aside className={mobile ? "sidebar mobile-open" : "sidebar"}>
        <div className="sidebar-brand">
          <div className="brand-mark"><Package /></div>
          <div><b>SMART PHARMACY</b><small>INVENTORY SYSTEM</small></div>
          <button className="collapse-toggle" onClick={() => setCollapsed(v => !v)} aria-label={collapsed ? "Tampilkan navigasi" : "Sembunyikan navigasi"} title={collapsed ? "Tampilkan navigasi" : "Sembunyikan navigasi"}>{collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}</button><button className="close-menu" onClick={() => setMobile(false)} aria-label="Tutup menu"><X /></button>
        </div>
        <button className="facility-switch" onClick={() => setFacilityOpen(v => !v)} aria-expanded={facilityOpen}><div className="facility-icon">PS</div><div><b>UPTD Puskesmas</b><small>Senayang - Lingga</small></div><motion.span animate={{ rotate: facilityOpen ? 180 : 0 }} transition={{ duration: .22 }}><ChevronDown /></motion.span></button>{facilityOpen && <motion.div className="facility-popover" initial={{ opacity: 0, y: -6, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }}><b>UPTD Puskesmas Senayang</b><span>Kabupaten Lingga, Kepulauan Riau</span><small>Kode fasilitas: PKM-SENAYANG</small></motion.div>}
        <nav onWheel={(event) => { event.stopPropagation(); const el = event.currentTarget; const atTop = el.scrollTop <= 0; const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1; if (el.scrollHeight <= el.clientHeight || (event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) event.preventDefault(); }}>
          {groups.map(group => <div className="nav-group" key={group.title}>
            <div className="nav-caption">{group.title}</div>
            {group.items.map(([label, Icon]) => <motion.button
              key={label}
              whileHover={{ x: 4, scale: 1.015 }}
              whileTap={{ scale: 0.975 }}
              transition={{ type: "spring", stiffness: 420, damping: 27 }}
              onClick={() => navigate(label)}
              className={active === label ? "nav-item active" : "nav-item"}
            >
              {active === label && <motion.span layoutId="senapharm-nav-active" className="nav-active-indicator" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <motion.span className="nav-icon-wrap" animate={active === label ? { scale: 1.08 } : { scale: 1 }}><Icon /></motion.span>
              <span className="nav-label">{label}</span>
              {label === "Stok Opname" && <small className="nav-new">PENTING</small>}
            </motion.button>)}
          </div>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><ShieldCheck /><b>Butuh bantuan?</b><p>Hubungi administrator sistem untuk bantuan akses.</p><button onClick={() => navigate("Pengaturan")}>Pusat Bantuan <ChevronRight /></button></div>
          <div className="profile-row"><div className="avatar">AD</div><div className="profile-info"><b>{user?.email?.split("@")[0] || "Administrator"}</b><small>Administrator</small></div><button onClick={logout} title="Keluar"><LogOut /></button></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="menu-toggle" onClick={() => { if (window.matchMedia("(max-width: 760px)").matches) setMobile(v => !v); else setCollapsed(v => !v); }} aria-label="Tampilkan atau sembunyikan navigasi" title="Tampilkan / sembunyikan navigasi"><Menu /></button>
          <div className="crumb">Ruang Kerja <ChevronRight /><b>{active}</b></div>
          <div className="top-actions"><ThemeToggle /><div className="system-status"><i /> Sistem aktif</div><button className="top-icon" aria-label="Notifikasi"><Bell /><i /></button><div className="top-avatar">AD</div></div>
        </header>

        {active === "Dashboard" ? (
          <div className="page-content">
            <div className="cc-page-heading">
              <div className="cc-page-title"><span className="cc-page-kicker"><CalendarDays /> UPTD PUSKESMAS SENAYANG <i /> RUANG KERJA FARMASI</span><WordReveal as="h1" className="page-title" text="Command Center" /><p>Kontrol persediaan obat dan BMHP dalam satu ruang kerja.</p></div>
              <div className="cc-page-actions"><span className="cc-date-chip"><CalendarDays /> {new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "2-digit", month: "long", year: "numeric" }).format(new Date())}</span><button className="primary-action" onClick={() => navigate("Stok Opname")}><ClipboardCheck /> Mulai Stock Opname</button></div>
            </div>
            <DashboardLiveData userId={user?.id ?? ""} />
          </div>
        ) : (
          <div className="page-content">
            <div className="page-heading module-heading">
              <div><div className="date-label"><CalendarDays /> RUANG KERJA FARMASI / MODUL</div><WordReveal as="h1" className="page-title" text={active} /><p>{info?.description || "Pusat bantuan dan informasi aplikasi."}</p></div>
              <button className="secondary-action" onClick={() => setActive("Dashboard")}><Home /> Kembali ke Dashboard</button>
            </div>
            {active === "Laporan" ? (
              <div className="reports-workspace">
                <section className="reports-hero">
                  <div className="reports-hero-copy">
                    <span className="reports-eyebrow"><TrendingUp /> PUSAT ANALISIS PERSEDIAAN</span>
                    <h2>Laporan farmasi, lebih terarah.</h2>
                    <p>Telusuri pergerakan obat dan BMHP berdasarkan transaksi yang sudah diverifikasi. Pilih jenis laporan untuk memulai saat modul pelaporan diaktifkan.</p>
                    <div className="reports-hero-meta"><span><ShieldCheck /> Data berbasis ledger</span><span><CalendarDays /> Periode dapat ditentukan</span></div>
                  </div>
                  <div className="reports-hero-art" aria-hidden="true">
                    <div className="reports-art-ring ring-one" /><div className="reports-art-ring ring-two" />
                    <div className="reports-art-icon"><FileText /></div>
                    <div className="reports-art-pill pill-top"><TrendingUp /> Stock movement</div>
                    <div className="reports-art-pill pill-bottom"><Package /> Inventory insight</div>
                  </div>
                </section>

                <div className="reports-section-heading">
                  <div><span className="reports-section-kicker">KATALOG LAPORAN</span><h3>Pilih kebutuhan laporan</h3><p>Jenis laporan yang direncanakan untuk operasional farmasi.</p></div>
                  <span className="reports-status"><span /> Dalam pengembangan</span>
                </div>

                <section className="reports-catalog">
                  <article className="report-type-card report-card-teal">
                    <div className="report-card-icon"><Package /></div><div className="report-card-body"><span className="report-card-label">PERSEDIAAN</span><h4>Ringkasan Stok</h4><p>Saldo persediaan per item dan lokasi penyimpanan.</p></div><span className="report-card-foot">Direncanakan <ChevronRight /></span>
                  </article>
                  <article className="report-type-card report-card-blue">
                    <div className="report-card-icon"><ArrowLeftRight /></div><div className="report-card-body"><span className="report-card-label">PERGERAKAN</span><h4>Mutasi Stok</h4><p>Riwayat perpindahan stok antar lokasi.</p></div><span className="report-card-foot">Direncanakan <ChevronRight /></span>
                  </article>
                  <article className="report-type-card report-card-green">
                    <div className="report-card-icon"><ArrowDownToLine /></div><div className="report-card-body"><span className="report-card-label">TRANSAKSI MASUK</span><h4>Laporan Penerimaan</h4><p>Rekap penerimaan berdasarkan tanggal dan sumber.</p></div><span className="report-card-foot">Direncanakan <ChevronRight /></span>
                  </article>
                  <article className="report-type-card report-card-amber">
                    <div className="report-card-icon"><ArrowUpFromLine /></div><div className="report-card-body"><span className="report-card-label">TRANSAKSI KELUAR</span><h4>Laporan Pengeluaran</h4><p>Rekap pengeluaran berdasarkan item dan tujuan.</p></div><span className="report-card-foot">Direncanakan <ChevronRight /></span>
                  </article>
                  <article className="report-type-card report-card-violet">
                    <div className="report-card-icon"><FileText /></div><div className="report-card-body"><span className="report-card-label">DOKUMENTASI</span><h4>Kartu Stok</h4><p>Rincian transaksi masuk, keluar, dan saldo berjalan.</p></div><span className="report-card-foot">Direncanakan <ChevronRight /></span>
                  </article>
                  <article className="report-type-card report-card-slate">
                    <div className="report-card-icon"><CalendarDays /></div><div className="report-card-body"><span className="report-card-label">PENGENDALIAN</span><h4>Stok & Kedaluwarsa</h4><p>Daftar batch dan tanggal kedaluwarsa untuk peninjauan.</p></div><span className="report-card-foot">Direncanakan <ChevronRight /></span>
                  </article>
                </section>

                <section className="reports-lower-grid">
                  <div className="reports-process-panel">
                    <div className="reports-panel-heading"><div><span className="reports-section-kicker">ALUR PELAPORAN</span><h3>Dari transaksi ke laporan</h3></div><span className="reports-process-badge">4 tahap</span></div>
                    <div className="reports-process-steps">
                      <div><span>01</span><b>Pilih laporan</b><small>Tentukan jenis informasi yang dibutuhkan.</small></div>
                      <div><span>02</span><b>Atur cakupan</b><small>Tentukan lokasi penyimpanan dan periode.</small></div>
                      <div><span>03</span><b>Verifikasi</b><small>Tinjau rincian dan cocokkan dengan kartu stok.</small></div>
                      <div><span>04</span><b>Ekspor</b><small>Unduh setelah data dan filter tervalidasi.</small></div>
                    </div>
                  </div>
                  <aside className="reports-integrity-panel">
                    <div className="reports-integrity-icon"><ShieldCheck /></div><span className="reports-section-kicker">INTEGRITAS DATA</span><h3>Angka harus dapat ditelusuri.</h3>
                    <p>Ringkasan laporan akan mengambil data dari transaksi yang sudah tercatat. Pemeriksaan detail tetap mengacu pada kartu stok dan riwayat transaksi.</p>
                    <div className="reports-integrity-note"><LockKeyhole /> Tidak mengubah saldo persediaan</div>
                  </aside>
                </section>
                <div className="reports-coming-soon"><Construction /><div><b>Fitur laporan belum diaktifkan.</b><p>Katalog ini merupakan rancangan antarmuka. Filter, pengambilan data, pratinjau, dan ekspor akan dihubungkan setelah query serta validasi laporan selesai diuji.</p></div></div>
              </div>
            ) : (
              <>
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
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
