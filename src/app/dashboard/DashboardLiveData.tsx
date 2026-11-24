"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity, AlertTriangle, Boxes, CalendarClock, Package, RefreshCw,
  TrendingDown, ArrowDownToLine, ArrowUpFromLine, ClipboardList
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import { createClient } from "@/lib/supabase/client";

type Props = { userId: string };
type Balance = {
  item_id: string; batch_id: string | null; location_id: string | null;
  current_quantity: number | string | null; unit: string | null;
  last_transaction_at: string | null;
};
type Item = {
  id: string; item_name: string; item_code: string | null;
  item_type: string; base_unit: string; is_active: boolean;
};
type Batch = {
  id: string; item_id: string; batch_number: string; expiry_date: string | null;
};
type Transaction = {
  id: string; transaction_type: string; quantity_delta: number | string;
  unit: string; transaction_date: string; notes: string | null;
  inventory_items: { item_name: string } | { item_name: string }[] | null;
  stock_locations: { name: string } | { name: string }[] | null;
};

const number = (value: number | string | null | undefined) => Number(value ?? 0);
const dateLabel = (value: string) => new Intl.DateTimeFormat("id-ID", {
  day: "2-digit", month: "short", year: "numeric"
}).format(new Date(value));
const itemName = (value: Transaction["inventory_items"]) =>
  Array.isArray(value) ? value[0]?.item_name ?? "Item" : value?.item_name ?? "Item";
const locationName = (value: Transaction["stock_locations"]) =>
  Array.isArray(value) ? value[0]?.name ?? "Lokasi" : value?.name ?? "Lokasi";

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
      const { data: profile, error: profileError } = await supabase
        .from("profiles").select("facility_id, active").eq("id", userId).single();
      if (profileError) throw profileError;
      if (!profile?.active || !profile.facility_id) throw new Error("Profil pengguna tidak aktif atau belum terhubung ke fasilitas.");

      const facilityId = profile.facility_id;
      const today = new Date();
      const todayIso = today.toISOString().slice(0, 10);
      const until = new Date(today);
      until.setDate(until.getDate() + 90);
      const untilIso = until.toISOString().slice(0, 10);
      const monthStart = new Date(today.getFullYear(), today.getMonth() - 5, 1).toISOString();

      const [itemRes, balanceRes, batchRes, transactionRes] = await Promise.all([
        supabase.from("inventory_items")
          .select("id,item_name,item_code,item_type,base_unit,is_active")
          .eq("facility_id", facilityId).eq("is_active", true).order("item_name"),
        supabase.from("v_stock_balances")
          .select("item_id,batch_id,location_id,current_quantity,unit,last_transaction_at")
          .eq("facility_id", facilityId),
        supabase.from("inventory_batches")
          .select("id,item_id,batch_number,expiry_date")
          .eq("facility_id", facilityId).not("expiry_date", "is", null)
          .gte("expiry_date", todayIso).lte("expiry_date", untilIso)
          .order("expiry_date").limit(100),
        supabase.from("inventory_transactions")
          .select("id,transaction_type,quantity_delta,unit,transaction_date,notes,inventory_items(item_name),stock_locations(name)")
          .eq("facility_id", facilityId).gte("transaction_date", monthStart).order("transaction_date", { ascending: false }).limit(1000)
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
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId]);

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  const stockByItem = useMemo(() => {
    const map = new Map<string, number>();
    balances.forEach(row => map.set(row.item_id, (map.get(row.item_id) ?? 0) + number(row.current_quantity)));
    return map;
  }, [balances]);


  const allCriticalItems = useMemo(() => items
    .map(item => ({ ...item, quantity: stockByItem.get(item.id) ?? 0 }))
    .filter(item => item.quantity <= 0)
    .sort((a, b) => a.quantity - b.quantity || a.item_name.localeCompare(b.item_name)), [items, stockByItem]);
  const criticalItems = allCriticalItems.slice(0, 6);
  const stockedItemCount = useMemo(() => items.filter(item => (stockByItem.get(item.id) ?? 0) > 0).length, [items, stockByItem]);

  const monthlyTransactions = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }, (_, index) => {
      const month = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
      const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
      const monthRows = transactions.filter(tx => {
        const date = new Date(tx.transaction_date);
        return date >= month && date < next;
      });
      return {
        month: new Intl.DateTimeFormat("id-ID", { month: "short" }).format(month),
        masuk: monthRows.filter(tx => number(tx.quantity_delta) > 0).length,
        keluar: monthRows.filter(tx => number(tx.quantity_delta) < 0).length
      };
    });
  }, [transactions]);

  const thisMonthCount = useMemo(() => {
    const now = new Date();
    return transactions.filter(tx => {
      const date = new Date(tx.transaction_date);
      return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
    }).length;
  }, [transactions]);

  const stats = [
    { label: "Total Item Terdaftar", value: items.length.toLocaleString("id-ID"), hint: "Master item aktif", icon: Package, color: "mint" },
    { label: "Item Memiliki Stok", value: stockedItemCount.toLocaleString("id-ID"), hint: "Item dengan saldo positif", icon: Boxes, color: "blue" },
    { label: "Mendekati Kedaluwarsa", value: batches.length.toLocaleString("id-ID"), hint: "Batch dalam 90 hari ke depan", icon: AlertTriangle, color: "amber" },
    { label: "Transaksi Bulan Ini", value: thisMonthCount.toLocaleString("id-ID"), hint: "Transaksi tercatat bulan berjalan", icon: Activity, color: "violet" }
  ];

  if (loading) return <div className="dashboard-feedback"><span className="loader" /> Mengambil data persediaan dari databaseâ€¦</div>;

  return (
    <section className="live-dashboard">
      {error && <div className="dashboard-error"><AlertTriangle /> <span>{error}</span><button onClick={() => void load()}>Coba lagi</button></div>}
      <div className="section-head live-section-head">
        <div><h3 className="section-title">Ringkasan Persediaan</h3><p>Data langsung dari fasilitas Anda di Supabase.</p></div>
        <button className="filter-button" onClick={() => void load(true)} disabled={refreshing}>
          <RefreshCw className={refreshing ? "spin" : ""} /> {refreshing ? "Memuatâ€¦" : "Perbarui data"}
        </button>
      </div>
      <div className="stat-grid">
        {stats.map((card, index) => <motion.div className="stat-card" key={card.label}
          initial={{ opacity: 0, y: 22 }} whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: .2 }} whileHover={{ y: -5 }}
          transition={{ duration: .4, delay: index * .06 }}>
          <div className={"stat-icon " + card.color}><card.icon /></div>
          <div className="stat-label">{card.label}</div><div className="stat-value">{card.value}</div>
          <div className="stat-hint">{card.hint}</div>
        </motion.div>)}
      </div>

      <div className="dashboard-data-grid">
        <motion.section className="panel data-panel" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
          <div className="panel-head"><div><h3 className="panel-title">Pergerakan Transaksi</h3><p>Enam bulan terakhir Â· jumlah transaksi masuk dan keluar</p></div><TrendingDown /></div>
          {transactions.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyTransactions} barGap={7}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8efec" />
              <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#81918d", fontSize: 12 }} />
              <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#81918d", fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="masuk" name="Masuk" fill="#0c9b7d" radius={[5,5,0,0]} />
              <Bar dataKey="keluar" name="Keluar" fill="#e3a04f" radius={[5,5,0,0]} />
            </BarChart>
          </ResponsiveContainer></div> : <div className="data-empty"><Activity /><b>Belum ada data pergerakan</b><span>Grafik akan terisi setelah transaksi pertama dicatat.</span></div>}
        </motion.section>

        <motion.section className="panel data-panel" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
          <div className="panel-head"><div><h3 className="panel-title">Stok Kritis</h3><p>Item dengan saldo nol atau negatif</p></div><span className="count-pill danger">{allCriticalItems.length}</span></div>
          {allCriticalItems.length ? <div className="data-list">{criticalItems.map(item => <div className="data-row" key={item.id}>
            <span className="row-icon danger"><AlertTriangle /></span><span className="row-main"><b>{item.item_name}</b><small>{item.item_code || item.item_type.toUpperCase()}</small></span>
            <strong className="quantity-danger">{item.quantity.toLocaleString("id-ID")} {item.base_unit}</strong>
          </div>)}</div> : <div className="data-empty compact"><Boxes /><b>{items.length === 0 ? "Master item belum tersedia" : "Tidak ada stok kritis"}</b><span>{items.length === 0 ? "Tambahkan item pada Master Obat & BMHP untuk mulai memantau saldo." : "Seluruh item memiliki saldo di atas nol."}</span></div>}
        </motion.section>
      </div>

      <div className="dashboard-data-grid">
        <motion.section className="panel data-panel" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
          <div className="panel-head"><div><h3 className="panel-title">Pantauan Kedaluwarsa</h3><p>Batch dengan tanggal kedaluwarsa maksimal 90 hari</p></div><CalendarClock /></div>
          {batches.length ? <div className="data-list">{batches.slice(0, 6).map(batch => {
            const item = items.find(entry => entry.id === batch.item_id);
            const days = Math.ceil((new Date(batch.expiry_date + "T00:00:00").getTime() - new Date().setHours(0,0,0,0)) / 86400000);
            return <div className="data-row" key={batch.id}><span className="row-icon warning"><CalendarClock /></span><span className="row-main"><b>{item?.item_name ?? "Item tidak ditemukan"}</b><small>Batch {batch.batch_number}</small></span><span className="expiry-date"><b>{dateLabel(batch.expiry_date!)}</b><small>{days === 0 ? "Hari ini" : days + " hari lagi"}</small></span></div>;
          })}</div> : <div className="data-empty compact"><CalendarClock /><b>Tidak ada batch mendekati kedaluwarsa</b><span>Belum ada data batch dengan tanggal kedaluwarsa dalam 90 hari.</span></div>}
        </motion.section>

        <motion.section className="panel data-panel" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
          <div className="panel-head"><div><h3 className="panel-title">Aktivitas Terbaru</h3><p>Transaksi terakhir yang tercatat</p></div><ClipboardList /></div>
          {transactions.length ? <div className="data-list">{transactions.slice(0, 6).map(tx => {
            const incoming = number(tx.quantity_delta) > 0;
            return <div className="data-row" key={tx.id}><span className={"row-icon " + (incoming ? "success" : "warning")}>{incoming ? <ArrowDownToLine /> : <ArrowUpFromLine />}</span><span className="row-main"><b>{itemName(tx.inventory_items)}</b><small>{locationName(tx.stock_locations)} Â· {dateLabel(tx.transaction_date)}</small></span><strong className={incoming ? "quantity-positive" : "quantity-negative"}>{incoming ? "+" : ""}{number(tx.quantity_delta).toLocaleString("id-ID")} {tx.unit}</strong></div>;
          })}</div> : <div className="data-empty compact"><ClipboardList /><b>Belum ada aktivitas</b><span>Riwayat penerimaan dan pengeluaran akan tampil di sini.</span></div>}
        </motion.section>
      </div>
      <div className="bottom-note"><Activity /> Ringkasan dihitung dari ledger transaksi dan dibatasi oleh Row Level Security fasilitas.</div>
    </section>
  );
}
