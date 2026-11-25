"use client";
import LoadingDots from "../LoadingDots";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity, AlertTriangle, Boxes, CalendarClock, Package, RefreshCw,
  ArrowDownToLine, ArrowUpFromLine, ClipboardList,
  ShieldCheck, Clock3
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import { createClient } from "@/lib/supabase/client";

type Props = { userId: string };
type Balance = { item_id: string; batch_id: string | null; location_id: string | null; current_quantity: number | string | null; unit: string | null; last_transaction_at: string | null };
type Item = { id: string; item_name: string; item_code: string | null; item_type: string; base_unit: string; is_active: boolean };
type Batch = { id: string; item_id: string; batch_number: string; expiry_date: string | null };
type Transaction = {
  id: string; transaction_type: string; quantity_delta: number | string; unit: string; transaction_date: string; notes: string | null;
  inventory_items: { item_name: string } | { item_name: string }[] | null;
  stock_locations: { name: string } | { name: string }[] | null;
};
const number = (v: number | string | null | undefined) => Number(v ?? 0);
const dateLabel = (v: string) => new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(v));
const itemName = (v: Transaction["inventory_items"]) => Array.isArray(v) ? v[0]?.item_name ?? "Item" : v?.item_name ?? "Item";
const locationName = (v: Transaction["stock_locations"]) => Array.isArray(v) ? v[0]?.name ?? "Lokasi" : v?.name ?? "Lokasi";

export default function DashboardLiveData({ userId }: Props) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const supabase = createClient();
      const { data: profile, error: profileError } = await supabase.from("profiles").select("facility_id, active").eq("id", userId).single();
      if (profileError) throw profileError;
      if (!profile?.active || !profile.facility_id) throw new Error("Profil pengguna tidak aktif atau belum terhubung ke fasilitas.");
      const facilityId = profile.facility_id;
      const today = new Date();
      const todayIso = today.toISOString().slice(0, 10);
      const until = new Date(today); until.setDate(until.getDate() + 90);
      const untilIso = until.toISOString().slice(0, 10);
      const monthStart = new Date(today.getFullYear(), today.getMonth() - 5, 1).toISOString();
      const [itemRes, balanceRes, batchRes, transactionRes] = await Promise.all([
        supabase.from("inventory_items").select("id,item_name,item_code,item_type,base_unit,is_active").eq("facility_id", facilityId).eq("is_active", true).order("item_name"),
        supabase.from("v_stock_balances").select("item_id,batch_id,location_id,current_quantity,unit,last_transaction_at").eq("facility_id", facilityId),
        supabase.from("inventory_batches").select("id,item_id,batch_number,expiry_date").eq("facility_id", facilityId).not("expiry_date", "is", null).gte("expiry_date", todayIso).lte("expiry_date", untilIso).order("expiry_date").limit(100),
        supabase.from("inventory_transactions").select("id,transaction_type,quantity_delta,unit,transaction_date,notes,inventory_items(item_name),stock_locations(name)").eq("facility_id", facilityId).gte("transaction_date", monthStart).order("transaction_date", { ascending: false }).limit(1000)
      ]);
      const failed = [itemRes, balanceRes, batchRes, transactionRes].find(result => result.error);
      if (failed?.error) throw failed.error;
      setItems((itemRes.data ?? []) as Item[]);
      setBalances((balanceRes.data ?? []) as Balance[]);
      setBatches((batchRes.data ?? []) as Batch[]);
      setTransactions((transactionRes.data ?? []) as Transaction[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Data dashboard gagal dimuat.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, [userId]);

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  const stockByItem = useMemo(() => {
    const map = new Map<string, number>();
    balances.forEach(row => map.set(row.item_id, (map.get(row.item_id) ?? 0) + number(row.current_quantity)));
    return map;
  }, [balances]);
  const allCriticalItems = useMemo(() => items.map(item => ({ ...item, quantity: stockByItem.get(item.id) ?? 0 }))
    .filter(item => item.quantity <= 0)
    .sort((a, b) => a.quantity - b.quantity || a.item_name.localeCompare(b.item_name)), [items, stockByItem]);
  const stockedItemCount = useMemo(() => items.filter(item => (stockByItem.get(item.id) ?? 0) > 0).length, [items, stockByItem]);
  const monthlyTransactions = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }, (_, index) => {
      const month = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
      const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
      const rows = transactions.filter(tx => { const d = new Date(tx.transaction_date); return d >= month && d < next; });
      return { month: new Intl.DateTimeFormat("id-ID", { month: "short" }).format(month), masuk: rows.filter(tx => number(tx.quantity_delta) > 0).length, keluar: rows.filter(tx => number(tx.quantity_delta) < 0).length };
    });
  }, [transactions]);
  const thisMonthCount = useMemo(() => {
    const now = new Date();
    return transactions.filter(tx => { const d = new Date(tx.transaction_date); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); }).length;
  }, [transactions]);
  const incomingCount = useMemo(() => transactions.filter(tx => number(tx.quantity_delta) > 0).length, [transactions]);
  const outgoingCount = useMemo(() => transactions.filter(tx => number(tx.quantity_delta) < 0).length, [transactions]);
  const stats = [
    { label: "ITEM TERDAFTAR", value: items.length, detail: "Master obat & BMHP aktif", icon: Package, tone: "mint", meta: "MASTER" },
    { label: "ITEM TERSEDIA", value: stockedItemCount, detail: "Memiliki saldo positif", icon: Boxes, tone: "blue", meta: "TERSEDIA" },
    { label: "STOK KOSONG / NEGATIF", value: allCriticalItems.length, detail: "Perlu tindak lanjut", icon: AlertTriangle, tone: "red", meta: "PRIORITAS" },
    { label: "BATCH ≤ 90 HARI", value: batches.length, detail: "Pantau FEFO dan kedaluwarsa", icon: CalendarClock, tone: "amber", meta: "KEDALUWARSA" }
  ];
  const expiryRows = batches.slice(0, 5).map(batch => {
    const item = items.find(entry => entry.id === batch.item_id);
    const days = Math.ceil((new Date((batch.expiry_date ?? "") + "T00:00:00").getTime() - new Date().setHours(0,0,0,0)) / 86400000);
    return { ...batch, name: item?.item_name ?? "Item tidak ditemukan", days };
  });

  if (loading) return <div className="dashboard-feedback"><LoadingDots label="Menyiapkan Command Center SENAPHARM..." /></div>;

  return (
    <section className="command-center">
      <motion.section className="cc-hero" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .5 }}>
        <div className="cc-hero-copy">
          <span className="cc-hero-kicker"><span /> SENAPHARM INTELLIGENCE WORKSPACE</span>
          <h2>Persediaan terkendali.<br /><em>Pelayanan lebih pasti.</em></h2>
          <p>Pusat kendali persediaan obat dan BMHP UPTD Puskesmas Senayang — ringkas, terukur, dan mudah dipantau.</p>
          <div className="cc-hero-meta"><span><ShieldCheck /> Data fasilitas terlindungi</span><i /> <span><Activity /> Monitoring persediaan</span></div>
        </div>
        <div className="cc-hero-visual" aria-hidden="true">
          <div className="cc-orbit cc-orbit-one" /><div className="cc-orbit cc-orbit-two" /><div className="cc-orbit cc-orbit-three" />
          <div className="cc-hero-core"><Package /></div>
          <div className="cc-float-tag cc-float-top"><ShieldCheck /><span><b>SECURE</b><small>Facility data</small></span></div>
          <div className="cc-float-tag cc-float-bottom"><Activity /><span><b>INVENTORY</b><small>Live overview</small></span></div>
          <span className="cc-orbit-node node-a" /><span className="cc-orbit-node node-b" />
        </div>
        <div className="cc-hero-index">01 <span>/</span> COMMAND CENTER</div>
      </motion.section>
      <div className="cc-overview">
        <div className="cc-overview-title">
          <div><span className="cc-eyebrow"><span className="cc-live-dot" /> LIVE INVENTORY OVERVIEW</span><h2>Ringkasan operasional</h2><p>Pantau kondisi persediaan dan pergerakan farmasi dalam satu tampilan.</p></div>
          <button className="cc-refresh" onClick={() => void load(true)} disabled={refreshing}><RefreshCw className={refreshing ? "spin" : ""} /> {refreshing ? "Memuat data" : "Sinkronkan data"}</button>
        </div>
        {error && <div className="dashboard-error"><AlertTriangle /><span>{error}</span><button onClick={() => void load()}>Coba lagi</button></div>}
        <div className="cc-kpi-grid">
          {stats.map((card, index) => <motion.article className={"cc-kpi cc-" + card.tone} key={card.label} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .38, delay: index * .07 }}>
            <div className="cc-kpi-top"><span className="cc-kpi-icon"><card.icon /></span><span className="cc-kpi-meta">{card.meta}</span></div>
            <div className="cc-kpi-label">{card.label}</div><div className="cc-kpi-value">{card.value.toLocaleString("id-ID")}</div><div className="cc-kpi-detail">{card.detail}</div>
          </motion.article>)}
        </div>
      </div>

      <div className="cc-primary-grid">
        <motion.section className="cc-panel cc-chart-panel" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .42, delay: .12 }}>
          <div className="cc-panel-head"><div><span className="cc-eyebrow">ANALISIS PERGERAKAN</span><h3>Arus persediaan</h3><p>Jumlah transaksi masuk dan keluar · 6 bulan terakhir</p></div><span className="cc-panel-icon"><Activity /></span></div>
          <div className="cc-chart-summary"><div><span className="cc-legend-dot incoming" /> Masuk <b>{incomingCount}</b></div><div><span className="cc-legend-dot outgoing" /> Keluar <b>{outgoingCount}</b></div><span className="cc-chart-period">6 BULAN</span></div>
          {transactions.length ? <div className="cc-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthlyTransactions} barGap={8}>
            <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="#edf2ef" />
            <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#81918d", fontSize: 11 }} />
            <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#9aa9a3", fontSize: 10 }} width={28} />
            <Tooltip contentStyle={{ border: "1px solid #e6eee9", borderRadius: 12, boxShadow: "0 8px 24px #163d2a12", fontSize: 12 }} />
            <Bar dataKey="masuk" name="Masuk" fill="#0b987a" radius={[5,5,0,0]} maxBarSize={22} />
            <Bar dataKey="keluar" name="Keluar" fill="#e6a34e" radius={[5,5,0,0]} maxBarSize={22} />
          </BarChart></ResponsiveContainer></div> : <div className="cc-empty"><Activity /><b>Belum ada pergerakan</b><span>Grafik akan terbentuk setelah transaksi pertama dicatat.</span></div>}
        </motion.section>

        <motion.section className="cc-panel cc-alert-panel" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .42, delay: .2 }}>
          <div className="cc-panel-head"><div><span className="cc-eyebrow">PERLU PERHATIAN</span><h3>Stok kritis</h3><p>Item dengan saldo nol atau negatif</p></div><span className="cc-alert-count">{allCriticalItems.length}</span></div>
          {allCriticalItems.length ? <div className="cc-list">{allCriticalItems.slice(0, 5).map(item => <div className="cc-list-row" key={item.id}><span className="cc-row-symbol red"><AlertTriangle /></span><span className="cc-row-copy"><b>{item.item_name}</b><small>{item.item_code || item.item_type.toUpperCase()}</small></span><span className="cc-row-value danger">{item.quantity.toLocaleString("id-ID")} <small>{item.base_unit}</small></span></div>)}</div> : <div className="cc-empty"><ShieldCheck /><b>{items.length === 0 ? "Master item belum tersedia" : "Tidak ada stok kritis"}</b><span>{items.length === 0 ? "Tambahkan item pada Master Obat & BMHP untuk memulai pemantauan." : "Seluruh item memiliki saldo positif."}</span></div>}
          {allCriticalItems.length > 5 && <div className="cc-panel-foot">Menampilkan 5 dari {allCriticalItems.length} item prioritas</div>}
        </motion.section>
      </div>

      <div className="cc-secondary-grid">
        <motion.section className="cc-panel" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .42, delay: .26 }}>
          <div className="cc-panel-head"><div><span className="cc-eyebrow">PENGAWASAN FEFO</span><h3>Pantauan kedaluwarsa</h3><p>Batch yang mendekati tanggal kedaluwarsa</p></div><span className="cc-panel-icon amber"><CalendarClock /></span></div>
          {expiryRows.length ? <div className="cc-list">{expiryRows.map(batch => <div className="cc-list-row" key={batch.id}><span className="cc-row-symbol amber"><Clock3 /></span><span className="cc-row-copy"><b>{batch.name}</b><small>Batch {batch.batch_number}</small></span><span className="cc-row-date"><b>{dateLabel(batch.expiry_date!)}</b><small>{batch.days === 0 ? "Hari ini" : batch.days + " hari lagi"}</small></span></div>)}</div> : <div className="cc-empty compact"><CalendarClock /><b>Tidak ada batch dalam 90 hari</b><span>Belum ditemukan batch yang mendekati kedaluwarsa.</span></div>}
        </motion.section>
        <motion.section className="cc-panel" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .42, delay: .32 }}>
          <div className="cc-panel-head"><div><span className="cc-eyebrow">LOG AKTIVITAS</span><h3>Transaksi terbaru</h3><p>{thisMonthCount.toLocaleString("id-ID")} transaksi pada bulan berjalan</p></div><span className="cc-panel-icon"><ClipboardList /></span></div>
          {transactions.length ? <div className="cc-list">{transactions.slice(0, 5).map(tx => { const incoming = number(tx.quantity_delta) > 0; return <div className="cc-list-row" key={tx.id}><span className={"cc-row-symbol " + (incoming ? "green" : "amber")}>{incoming ? <ArrowDownToLine /> : <ArrowUpFromLine />}</span><span className="cc-row-copy"><b>{itemName(tx.inventory_items)}</b><small>{locationName(tx.stock_locations)} · {dateLabel(tx.transaction_date)}</small></span><span className={"cc-row-value " + (incoming ? "positive" : "negative")}>{incoming ? "+" : ""}{number(tx.quantity_delta).toLocaleString("id-ID")} <small>{tx.unit}</small></span></div>; })}</div> : <div className="cc-empty compact"><ClipboardList /><b>Belum ada transaksi</b><span>Aktivitas penerimaan dan pengeluaran akan muncul di sini.</span></div>}
        </motion.section>
      </div>
      <div className="cc-footer-note"><ShieldCheck /><span>Data ditampilkan sesuai fasilitas aktif dan dilindungi Row Level Security Supabase.</span><span className="cc-footer-status"><i /> Sinkronisasi siap</span></div>
    </section>
  );
}
